/**
 * Граф объявлений проекта для сборки под платформу (`core/target/prune.ts`): что объявляет
 * каждый верхний оператор и на что он ссылается. Ссылки берутся из символов TypeScript,
 * поэтому локальные имена, затеняющие верхние, в граф не попадают.
 */
import type { Checker, Program, Symbol as TsSymbol } from "tsrs/sync";
import * as ast from "tsrs/ast";

export interface GraphRef {
  /** Позиция ссылки: ссылки внутри свёрнутого текста не считаются. */
  pos: number;
  /** Объявление: файл и имя. `local` — имя в этом же файле, иначе имя экспорта. */
  file?: string;
  name?: string;
  local?: boolean;
  /** Имя привязки импорта, через которую идёт ссылка. */
  binding?: string;
  /** Класс CSS-модуля; `null` — имя неизвестно, нужен весь модуль. */
  css?: string;
  className?: string | null;
  /** Импорт из API Kiln, под исходным именем. */
  kiln?: string;
}

export interface GraphUnit {
  start: number;
  end: number;
  /** Оператор целиком: у нескольких объявлений и экспортов он общий. */
  statement: { start: number; end: number };
  names: string[];
  exports: string[];
  type?: boolean;
  /** Инициализатор что-то делает при загрузке модуля. */
  effect?: boolean;
  refs: GraphRef[];
}

export interface GraphImport {
  start: number;
  end: number;
  specifier: string;
  target: string | null;
  names: { local: string; imported: string; typeOnly: boolean }[];
  css?: string;
}

export interface GraphFile { units: GraphUnit[]; imports: GraphImport[] }
export type ProjectGraph = Record<string, GraphFile>;

/** Вызовы API, создающие только своё значение. */
const pureCalls = new Set(["createSignal", "createMemo", "createFileRoute", "int"]);
const pureConstructors = new Set(["Map", "Set", "AbortController", "Error"]);

type Binding = { kind: "local"; name: string } | { kind: "import"; file: string | null; imported: string; local: string }
  | { kind: "css"; module: string } | { kind: "kiln"; name: string };

export function buildGraph(
  program: Program, checker: Checker, files: ReadonlyMap<string, ast.SourceFile>,
  fileName: (path: string) => string,
  /** Те же правила, что у разбора: один путь на файл и `*.module.css` через `paths` (KILN-31). */
  resolveImport: (specifier: ast.StringLiteral, from: string) => string | undefined,
  resolveCss: (specifier: string, from: string) => string | undefined,
): ProjectGraph {
  const graph: ProjectGraph = {};
  for (const [absolute, source] of files) {
    const file = fileName(absolute);
    const bindings = new Map<number, Binding>();
    const texts = new Set<string>();
    const imports: GraphImport[] = [];
    const units: GraphUnit[] = [];
    const span = (node: ast.Node) => ({ start: node.getStart(source), end: node.getEnd() });
    const resolved = (specifier: ast.StringLiteral) => {
      const target = resolveImport(specifier, absolute);
      return target && files.has(target) ? fileName(target) : null;
    };
    const bind = (name: ast.Node, binding: Binding) => {
      const symbol = checker.getSymbolAtLocation(name);
      if (!symbol) return;
      bindings.set(symbol.id, binding);
      texts.add(name.getText(source));
    };
    const bindingNames = (name: ast.BindingName, out: ast.Identifier[] = []): ast.Identifier[] => {
      if (ast.isIdentifier(name)) out.push(name);
      else name.forEachChild(element => {
        if (ast.isBindingElement(element) && element.name) bindingNames(element.name, out);
      });
      return out;
    };
    const modified = (node: ast.Node, kind: ast.SyntaxKind) =>
      Boolean((node as ast.FunctionDeclaration).modifiers?.some(item => item.kind === kind));

    // Первый проход: все имена верхнего уровня, чтобы ссылки вперёд разрешались.
    for (const statement of source.statements) {
      if (ast.isImportDeclaration(statement) && ast.isStringLiteral(statement.moduleSpecifier)) {
        const specifier = statement.moduleSpecifier.text;
        const clause = statement.importClause;
        const sheet = resolveCss(specifier, absolute);
        const css = sheet === undefined ? undefined : fileName(sheet);
        const kiln = specifier === "@plasma-media/kiln";
        const entry: GraphImport = { ...span(statement), specifier, names: [], ...(css ? { css } : {}),
          target: css || kiln ? null : resolved(statement.moduleSpecifier) };
        const typeOnly = clause?.phaseModifier === ast.SyntaxKind.TypeKeyword;
        const add = (name: ast.Node, imported: string, type: boolean) => {
          const local = name.getText(source);
          if (css) return bind(name, { kind: "css", module: css });
          if (kiln) return bind(name, { kind: "kiln", name: imported });
          entry.names.push({ local, imported, typeOnly: type });
          bind(name, { kind: "import", file: entry.target, imported, local });
        };
        if (clause?.name) add(clause.name, "default", typeOnly);
        if (clause?.namedBindings && ast.isNamedImports(clause.namedBindings)) {
          for (const item of clause.namedBindings.elements) {
            add(item.name, (item.propertyName ?? item.name).text, typeOnly || item.isTypeOnly);
          }
        }
        imports.push(entry);
      } else if (ast.isFunctionDeclaration(statement) && statement.name) {
        bind(statement.name, { kind: "local", name: statement.name.text });
      } else if (ast.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          for (const name of bindingNames(declaration.name)) bind(name, { kind: "local", name: name.text });
        }
      } else if (ast.isTypeAliasDeclaration(statement) || ast.isInterfaceDeclaration(statement)) {
        bind(statement.name, { kind: "local", name: statement.name.text });
      }
    }

    const refOf = (binding: Binding, node: ast.Node): GraphRef => {
      const pos = node.getStart(source);
      if (binding.kind === "local") return { pos, file, name: binding.name, local: true };
      if (binding.kind === "kiln") return { pos, kiln: binding.name };
      if (binding.kind === "import") return { pos, binding: binding.local, ...(binding.file ? { file: binding.file, name: binding.imported } : {}) };
      const parent = node.parent;
      return { pos, css: binding.module,
        className: ast.isPropertyAccessExpression(parent) && parent.expression === node ? parent.name.text : null };
    };

    const refs = (root: ast.Node): GraphRef[] => {
      const out: GraphRef[] = [];
      const walk = (node: ast.Node): void => {
        if (ast.isIdentifier(node) && texts.has(node.text)) {
          const parent = node.parent;
          const symbol: TsSymbol | undefined = ast.isShorthandPropertyAssignment(parent) && parent.name === node
            ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
          const binding = symbol && bindings.get(symbol.id);
          if (binding) out.push(refOf(binding, node));
        }
        node.forEachChild(walk);
      };
      walk(root);
      return out;
    };

    const effectful = (root: ast.Node): boolean => {
      let found = false;
      const walk = (node: ast.Node): void => {
        if (found || ast.isArrowFunction(node) || ast.isFunctionExpression(node)) return;
        if (ast.isCallExpression(node)) {
          const symbol = ast.isIdentifier(node.expression) ? checker.getSymbolAtLocation(node.expression) : undefined;
          const binding = symbol && bindings.get(symbol.id);
          found ||= !(binding?.kind === "kiln" && pureCalls.has(binding.name));
        } else if (ast.isNewExpression(node)) {
          found ||= !(ast.isIdentifier(node.expression) && pureConstructors.has(node.expression.text));
        } else if (ast.isAwaitExpression(node) || ast.isPostfixUnaryExpression(node) ||
            ast.isBinaryExpression(node) && node.operatorToken.kind >= ast.SyntaxKind.FirstAssignment &&
              node.operatorToken.kind <= ast.SyntaxKind.LastAssignment) {
          found = true;
        }
        node.forEachChild(walk);
      };
      walk(root);
      return found;
    };

    for (const statement of source.statements) {
      const whole = span(statement);
      const exported = modified(statement, ast.SyntaxKind.ExportKeyword);
      const byDefault = modified(statement, ast.SyntaxKind.DefaultKeyword);
      const add = (unit: Omit<GraphUnit, "statement">) => units.push({ ...unit, statement: whole });
      if (ast.isFunctionDeclaration(statement)) {
        if (!statement.body) continue;
        const name = statement.name?.text ?? "default";
        add({ ...whole, names: [name], exports: byDefault ? ["default"] : exported ? [name] : [], refs: refs(statement) });
      } else if (ast.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          const names = bindingNames(declaration.name).map(name => name.text);
          add({ ...span(declaration), names, exports: exported ? names : [], refs: refs(declaration),
            ...(declaration.initializer && effectful(declaration.initializer) ? { effect: true } : {}) });
        }
      } else if (ast.isTypeAliasDeclaration(statement) || ast.isInterfaceDeclaration(statement)) {
        const name = statement.name.text;
        add({ ...whole, names: [name], exports: exported ? [name] : [], type: true, refs: refs(statement) });
      } else if (ast.isExportAssignment(statement)) {
        add({ ...whole, names: [], exports: ["default"], refs: refs(statement.expression) });
      } else if (ast.isExportDeclaration(statement) && statement.exportClause && ast.isNamedExports(statement.exportClause)) {
        const from = statement.moduleSpecifier && ast.isStringLiteral(statement.moduleSpecifier)
          ? resolved(statement.moduleSpecifier) : undefined;
        for (const item of statement.exportClause.elements) {
          const name = (item.propertyName ?? item.name).text;
          let ref: GraphRef | undefined;
          if (from !== undefined) ref = from === null ? undefined : { pos: item.getStart(source), file: from, name };
          else {
            const symbol = checker.getExportSpecifierLocalTargetSymbol(item);
            const binding = symbol && bindings.get(symbol.id);
            if (binding) ref = refOf(binding, item);
          }
          add({ ...span(item), names: [], exports: [item.name.text], refs: ref ? [ref] : [] });
        }
      }
    }
    graph[file] = { units, imports };
  }
  return graph;
}
