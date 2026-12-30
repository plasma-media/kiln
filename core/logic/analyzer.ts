import {
  SymbolFlags,
  TypeFlags,
  type Checker,
  type Program,
  type Symbol as TsSymbol,
  type Type as TsType,
  type TupleTypeReference,
  type TypeReference,
  type UnionType,
} from "tsrs/sync";
import { createNarrowing } from "./narrowing.ts";
import * as ast from "tsrs/ast";
import { destinations, valueExpected } from "./destinations.ts";
import { compareText, type Span } from "../ir/index.ts";
import { hasLoneSurrogate, literalText } from "../parse/literal-text.ts";
import { recordFields, shapeName, substituteType,
  logicIrVersion,
  type AssignOp,
  type BinaryOp,
  type CallEffects,
  type LogicDiagnostic,
  type LogicDiagnosticCode,
  type LogicExpr,
  type LogicFunctionDecl,
  type LogicImportDecl,
  type LogicExportDecl,
  type LogicModule,
  type LogicParam,
  type LogicProjectIr,
  type LogicRecordDecl,
  type LogicScope,
  type LogicStmt,
  type LogicSymbol,
  type LogicTopVarDecl,
  type LogicType,
  type LogicUnionDecl,
  cloneKey,
  type CloneShapes,
  type ObjectPart,
  type RecordField,
  type TypeParam,
} from "./ir.ts";
import { JS_CATALOG, OWNER_NORMALIZATION, hintFor, type JsBuiltinId, type JsBuiltinSpec } from "./js-catalog.ts";
import { isPackageFile } from "../parse/project-files.ts";
import { blockDeclaration, forwardUse, names as namesSymbol } from "./forward.ts";

const ALLOWED_KILN_IMPORTS = new Set([
  "@plasma-media/kiln",
]);

const DEPRECATED_KILN_IMPORTS = new Set([
  "@kiln/logic",
  "@plasma-media/kiln-primitives",
  "@plasma-media/kiln-primitives/prelude",
  "@plasma-media/kiln-runtime-web",
  "@plasma-media/kiln-runtime-web/logic",
]);

const KILN_QUERY_RECORDS = new Set([
  "KilnQueryContext", "KilnPageContext", "KilnQueryOptions", "KilnInfiniteOptions",
  "KilnInfiniteData", "KilnQueryFilter", "KilnMutationOptions", "KilnUiQueryOptions", "KilnUiInfiniteQueryOptions",
]);

const KILN_REACTIVE = new Set([
  "createSignal", "createMemo", "createEffect", "onCleanup", "untrack", "flush", "createContext", "useContext",
  "useQueryClient", "useQuery", "useInfiniteQuery", "useTranslation", "useNavigate", "useGoBack", "useBackHandler", "useKeyHandler",
  "useRouteParams", "useSearch", "useRouteContext", "usePlatform", "useTvMode", "useWindowClass",
]);

const KILN_QUERY_METHODS = new Set([
  "fetchQuery", "prefetchQuery", "fetchInfiniteQuery", "prefetchInfiniteQuery", "fetchNextPage",
  "invalidateQueries", "getQueryData", "setQueryData", "executeMutation", "close",
]);

/**
 * Kiln calls which are not lowered here: hooks are checked by `findHooks` (KLOG0026) and lowered by the parser of the
 * interface, `setTvMode` has its own message.
 */
const KILN_ELSEWHERE = new Set([...[...KILN_REACTIVE].filter(name => name !== "untrack" && name !== "flush"), "setTvMode"]);

const kilnCallError = (name: string): string =>
  name === "omit" || name === "merge"
    ? `Construct ${name}() outside the setup of a component is not supported. Hint: build the object with a spread, as in ` +
      "{ ...defaults, ...value }, and name the fields to keep one by one."
    : `Construct ${name}() is not supported in this place. Hint: call it in a component.`;

const KILN_BUILTINS: Record<
  string,
  {
    builtin: NonNullable<Extract<LogicExpr, { kind: "call" }>["builtin"]>;
    async?: boolean;
    canThrow?: boolean;
    cancellable?: boolean;
  }
> = {
  untrack: { builtin: "untrack" },
  flush: { builtin: "flush" },
  logFrame: { builtin: "logFrame" },
  int: { builtin: "int", canThrow: true },
  intAdd: { builtin: "intAdd", canThrow: true },
  intSub: { builtin: "intSub", canThrow: true },
  intMul: { builtin: "intMul", canThrow: true },
  intDiv: { builtin: "intDiv", canThrow: true },
  intMod: { builtin: "intMod", canThrow: true },
  intNeg: { builtin: "intNeg", canThrow: true },
  intToNumber: { builtin: "intToNumber" },
  now: { builtin: "now" },
  monotonicNow: { builtin: "monotonicNow" },
  delay: { builtin: "delay", async: true, canThrow: true, cancellable: true },
  withAbort: { builtin: "withAbort", async: true, canThrow: true, cancellable: true },
  withScopeAbort: { builtin: "withScopeAbort", async: true, canThrow: true, cancellable: true },
  errorMessage: { builtin: "errorMessage" },
  jsonDecode: { builtin: "jsonDecode", canThrow: false },
  jsonEncode: { builtin: "jsonEncode", canThrow: false },
  invoke: { builtin: "invoke", async: true, canThrow: true, cancellable: true },
  queryOptions: { builtin: "queryOptions" },
  infiniteQueryOptions: { builtin: "infiniteQueryOptions" },
  mutationOptions: { builtin: "mutationOptions" },
  fetch: { builtin: "fetch", async: true, canThrow: true, cancellable: true },
};

export interface LogicSourceInput {
  file: string; // relative path (POSIX)
  absoluteFile: string;
  source: ast.SourceFile;
  /** KILN-33: на файл ссылаются только за типами — понижаются объявления типов, код не берётся. */
  typesOnly?: true;
}

export interface LogicAnalysisResult {
  ir: LogicProjectIr;
  diagnostics: LogicDiagnostic[];
}

const TOP_LEVEL_HINT = "Move it into a function or a component.";

/** `?.` на самом обращении или выше по той же цепочке: `a?.b.c()` коротко замыкается целиком. */
const isOptionalAccess = (node: ast.PropertyAccessExpression | ast.ElementAccessExpression): boolean =>
  Boolean(node.flags & ast.NodeFlags.OptionalChain);

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 13 /* \r */) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 10 /* \n */) i++;
      starts.push(i + 1);
    } else if (ch === 10 /* \n */) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function isBooleanType(t: LogicType): boolean {
  return t.kind === "boolean" || (t.kind === "literal" && typeof t.value === "boolean") || (t.kind === "literalUnion" && t.base === "boolean");
}

function isNumberType(t: LogicType): boolean {
  return t.kind === "number" || (t.kind === "literal" && typeof t.value === "number") || (t.kind === "literalUnion" && t.base === "number");
}

function isIntType(t: LogicType): boolean {
  return t.kind === "int";
}

/** A number or `Int`, literal types included: every member of the type is a number. */
export function isNumericType(t: LogicType): boolean {
  return isNumberType(t) || isIntType(t);
}

function isStringType(t: LogicType): boolean {
  return t.kind === "string" || (t.kind === "literal" && typeof t.value === "string") || (t.kind === "literalUnion" && t.base === "string");
}

function unwrapNullable(t: LogicType): LogicType {
  return t.kind === "nullable" ? t.inner : t;
}

/**
 * KLOG0029: `__kiln` начинаются имена, которые Kiln пишет в вывод обеих целей: импорты рантайма,
 * сигнал отмены, таймеры. Имя автора с таким началом перекрыло бы их.
 */
export function reservedNames(source: ast.SourceFile, file: string): LogicDiagnostic[] {
  const found: LogicDiagnostic[] = [];
  const walk = (node: ast.Node): void => {
    // Имя объявления: переменная, параметр, функция, часть деструктуризации, импорт, экспорт.
    const name = ast.isVariableDeclaration(node) || ast.isParameterDeclaration(node) || ast.isFunctionDeclaration(node) ||
      ast.isFunctionExpression(node) || ast.isBindingElement(node) || ast.isImportSpecifier(node) || ast.isImportClause(node) ||
      ast.isNamespaceImport(node) || ast.isExportSpecifier(node) || ast.isClassDeclaration(node) ? node.name : undefined;
    if (name && ast.isIdentifier(name) && name.text.startsWith("__kiln")) {
      const start = name.getStart(source);
      const { line, character } = source.getLineAndCharacterOfPosition(start);
      found.push({ code: "KLOG0029", level: "error", file, line: line + 1, column: character + 1,
        message: `${name.text}: __kiln names belong to Kiln.`,
        span: { file, start, end: name.getEnd() } });
    }
    node.forEachChild(walk);
  };
  walk(source);
  return found;
}

/**
 * KILN-19a/R3: `let v: T | undefined;` в `.tsx` на другой цели — `null`, а веб печатает исходник, где это
 * `undefined`. В модуле с таким `let` пишем `= null`, сравнения с `undefined` становятся
 * нестрогими (`== null`), прочие значения `undefined` — `null`, как в `.ts`.
 */
/** Правки исходника .tsx, который веб берёт как есть: часы Kiln вместо `Date.now()` и `let` без значения. */
export function sourceRewrites(source: ast.SourceFile): { start: number; end: number; text: string }[] {
  const clock: { start: number; end: number; text: string }[] = [];
  const findClock = (node: ast.Node): void => {
    if (ast.isCallExpression(node) && node.arguments.length === 0 && ast.isPropertyAccessExpression(node.expression) &&
        ast.isIdentifier(node.expression.expression) && node.expression.expression.text === "Date" && node.expression.name.text === "now") {
      clock.push({ start: node.getStart(source), end: node.getEnd(), text: "__kiln_now()" });
    }
    node.forEachChild(findClock);
  };
  findClock(source);
  if (clock.length) clock.unshift({ start: 0, end: 0, text: 'import { now as __kiln_now } from "@plasma-media/kiln-runtime-web";\n' });
  return [...clock, ...undefinedEdits(source)];
}

function undefinedEdits(source: ast.SourceFile): { start: number; end: number; text: string }[] {
  const bare = source.statements.flatMap(stmt => ast.isVariableStatement(stmt)
    ? stmt.declarationList.declarations.filter(d => !d.initializer && ast.isIdentifier(d.name))
    : []);
  const edits = bare.map(d => {
    const end = (d.type ?? d.name).getEnd();
    return { start: end, end, text: " = null" };
  });
  if (edits.length === 0) return edits;
  const replace = (node: ast.Node, text: string) => edits.push({ start: node.getStart(source), end: node.getEnd(), text });
  const isUndefined = (node: ast.Node): boolean => ast.isIdentifier(node) && node.text === "undefined";
  const walk = (node: ast.Node): void => {
    if (ast.isBinaryExpression(node) && (isUndefined(node.left) || isUndefined(node.right))) {
      const kind = node.operatorToken.kind;
      if (kind === ast.SyntaxKind.EqualsEqualsEqualsToken) replace(node.operatorToken, "==");
      if (kind === ast.SyntaxKind.ExclamationEqualsEqualsToken) replace(node.operatorToken, "!=");
    }
    if (isUndefined(node)) replace(node, "null");
    node.forEachChild(walk);
  };
  walk(source);
  return edits;
}

export function analyzeLogicProject(
  program: Program,
  checker: Checker,
  inputs: readonly LogicSourceInput[],
  fileNameForPath: (absPath: string) => string,
  /** Модули с хуками и значениями уровня модуля уже понижены разбором интерфейса. */
  lowered?: ReadonlyMap<string, LogicModule>,
  /** Типы Kiln, которые знает разбор интерфейса (`Setter`, результат запроса): они бывают и в обычном модуле. */
  overrideType?: KilnTypeOverride,
  /** Предикат хуков проекта для реэкспортов из модулей, которые сами не содержат хуков. */
  isHook?: (node: ast.Node) => boolean,
): LogicAnalysisResult {
  const diagnostics: LogicDiagnostic[] = [];
  const modules: LogicModule[] = [];

  for (const input of [...inputs].sort((a, b) => compareText(a.file, b.file))) {
    const mod = lowered?.get(input.file) ?? analyzeSingleModule(program, checker, input, fileNameForPath, diagnostics,
      overrideType || isHook ? { ...(overrideType ? { overrideType } : {}), ...(isHook ? { isHook } : {}) } : undefined);
    modules.push(mod);
  }

  // Detect cyclic value imports/re-exports across modules
  const modByFile = new Map(modules.map(m => [m.file, m]));
  const adj = new Map<string, { target: string; span: Span; line: number; column: number }[]>();
  for (const mod of modules) {
    const edges: { target: string; span: Span; line: number; column: number }[] = [];
    const pushEdge = (target: string | null, span: Span) => {
      if (!target || !modByFile.has(target)) return;
      const loc = (() => {
        let low = 0;
        let high = mod.lineStarts.length - 1;
        while (low < high) {
          const mid = (low + high + 1) >> 1;
          if (mod.lineStarts[mid] <= span.start) low = mid;
          else high = mid - 1;
        }
        return { line: low + 1, column: span.start - mod.lineStarts[low] + 1 };
      })();
      edges.push({ target, span, line: loc.line, column: loc.column });
    };
    for (const imp of mod.imports) {
      if (imp.kind === "local" && imp.names.some(n => !n.isTypeOnly)) {
        pushEdge(imp.resolvedFile, imp.span);
      }
    }
    for (const exp of mod.exports) {
      if (exp.specifier && exp.names.some(n => !n.isTypeOnly)) {
        pushEdge(exp.resolvedFile, exp.span);
      }
    }
    adj.set(mod.file, edges);
  }
  const color = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const stack: string[] = [];
  const dfsCycle = (u: string): void => {
    color.set(u, 1);
    stack.push(u);
    for (const edge of adj.get(u) ?? []) {
      const c = color.get(edge.target) ?? 0;
      if (c === 1) {
        const idx = stack.indexOf(edge.target);
        const cycle = [...stack.slice(idx), edge.target].join(" -> ");
        diagnostics.push({
          code: "KLOG0014",
          level: "error",
          file: u,
          line: edge.line,
          column: edge.column,
          message: `Construct cyclic module import (${cycle}) is not supported in the Kiln logic profile.`,
          span: edge.span,
        });
      } else if (c === 0) {
        dfsCycle(edge.target);
      }
    }
    stack.pop();
    color.set(u, 2);
  };
  for (const mod of modules) {
    if ((color.get(mod.file) ?? 0) === 0) dfsCycle(mod.file);
  }

  // Deduplicate and sort diagnostics deterministically
  const unique = [...new Map(diagnostics.map(d => [JSON.stringify(d), d])).values()].sort(
    (a, b) =>
      compareText(a.file, b.file) ||
      a.line - b.line ||
      a.column - b.column ||
      compareText(a.code, b.code) ||
      compareText(a.message, b.message),
  );

  return {
    ir: { version: logicIrVersion, modules },
    diagnostics: unique,
  };
}

/** Как понижать свои хуки (KILN-32): их знает разбор интерфейса. */
export interface LogicHooks {
  is(node: ast.Node): boolean;
  enter(node: ast.Node): void;
  leave(node: ast.Node): { timers: boolean; cleanup: boolean; window: boolean };
  /** Операторы установки с особым разбором (`useTranslation`, `useNavigate`, `omit`); иначе `undefined`. */
  statement(node: ast.Statement, context: LogicLowering): LogicStmt[] | undefined;
  /** Всё тело хука, когда оно понижено. */
  finish(statements: LogicStmt[]): LogicStmt[];
}

export type KilnTypeOverride = (type: TsType, checker: Checker, resolve: (inner: TsType) => LogicType) => LogicType | undefined;

export interface LogicLowering {
  expression(node: ast.Expression): LogicExpr;
  statement(node: ast.Statement): LogicStmt | null;
  type(node: ast.Node): LogicType;
  typeFor(type: TsType, node: ast.Node): LogicType;
  parameters(nodes: readonly ast.ParameterDeclaration[]): { params: LogicParam[]; preamble: LogicStmt[] };
  scope<T>(run: () => T): T;
  /** KILN-19a/5: true при понижении функции верхнего уровня .tsx (не тела компонента). */
  inTopLevelFunction?: () => boolean;
  /** KILN-96: a name which is called above its declaration, as recursion does. */
  forward?: (symbolId: number) => boolean;
}

export function lowerLogicFragments(
  program: Program,
  checker: Checker,
  input: LogicSourceInput,
  fileNameForPath: (absPath: string) => string,
  diagnostics: LogicDiagnostic[],
  lower: ((context: LogicLowering) => void) | undefined,
  overrideExpression?: (node: ast.Expression, context: LogicLowering) => LogicExpr | undefined,
  overrideType?: KilnTypeOverride,
  skipSymbols?: Set<number>,
  isKilnFile?: (path: string) => boolean,
  hooks?: LogicHooks,
): LogicModule {
  return analyzeSingleModule(program, checker, input, fileNameForPath, diagnostics, { lower, overrideExpression, overrideType, skipSymbols, isKilnFile, hooks });
}

function analyzeSingleModule(
  program: Program,
  checker: Checker,
  input: LogicSourceInput,
  fileNameForPath: (absPath: string) => string,
  diagnostics: LogicDiagnostic[],
  fragments?: {
    /** Без `lower` это обычный модуль логики: свои хуки и значения уровня модуля идут через `hooks`. */
    lower?: (context: LogicLowering) => void;
    hooks?: LogicHooks;
    isHook?: (node: ast.Node) => boolean;
    overrideExpression?: (node: ast.Expression, context: LogicLowering) => LogicExpr | undefined;
    overrideType?: KilnTypeOverride;
    skipSymbols?: Set<number>;
    isKilnFile?: (path: string) => boolean;
  },
): LogicModule {
  const { file, absoluteFile, source } = input;
  const fullText = source.getFullText();
  const lineStarts = computeLineStarts(fullText);

  const flows = destinations(program, checker);
  const scopes: LogicScope[] = [];
  const symbols: LogicSymbol[] = [];
  const forwardSymbols: number[] = [];
  const hoistedSymbols: number[] = [];
  const pendingIdents: [LogicExpr & { kind: "ident" }, number][] = [];
  const records: LogicRecordDecl[] = [];
  const unions: LogicUnionDecl[] = [];
  const imports: LogicImportDecl[] = [];
  const exports: LogicExportDecl[] = [];
  const vars: LogicTopVarDecl[] = [];
  const functions: LogicFunctionDecl[] = [];

  const recordById = new Map<string, LogicRecordDecl>();
  const unionById = new Map<string, LogicUnionDecl>();
  const unionByComposition = new Map<string, { name: string; tsType: TsType }>();
  interface KnownUnion {
    name: string;
    tsType: TsType;
    memberIds: Set<number>;
  }
  let projectUnionsCache: { byComposition: Map<string, KnownUnion>; all: KnownUnion[] } | null = null;
  function getProjectUnions(): { byComposition: Map<string, KnownUnion>; all: KnownUnion[] } {
    if (projectUnionsCache) return projectUnionsCache;
    const byComposition = new Map<string, KnownUnion>();
    const all: KnownUnion[] = [];
    const registerAlias = (stmt: ast.TypeAliasDeclaration) => {
      const sym = checker.getSymbolAtLocation(stmt.name);
      if (!sym) return;
      const declared = checker.getDeclaredTypeOfSymbol(sym);
      if (!declared.isUnionType()) return;
      const members = declared.getTypes().filter(m => !(m.flags & (TypeFlags.Null | TypeFlags.Undefined)));
      if (members.length < 2 || !members.every(isObjectLikeTsType)) return;
      const composition = members.map(m => m.id).sort((a, b) => a - b).join();
      if (byComposition.has(composition)) return;
      const aliasSym = declared.getAliasSymbol();
      const entry: KnownUnion = {
        name: aliasSym?.name ?? stmt.name.text,
        tsType: declared,
        memberIds: new Set(members.map(m => m.id)),
      };
      byComposition.set(composition, entry);
      all.push(entry);
    };
    const consider = (sf: ast.SourceFile) => {
      const sfPath = sf.fileName;
      if (/\.d(?:\.[\w-]+)?\.[cm]?ts$/.test(sfPath) || sfPath.includes("/node_modules/")) return;
      for (const stmt of sf.statements) {
        if (ast.isTypeAliasDeclaration(stmt)) registerAlias(stmt);
      }
    };
    // 1. Current file first.
    consider(source);
    // 2. Directly imported type aliases next (so `import type { Beta } from "./b"` wins over an unrelated `Alpha` in `./a`).
    const importedFiles = new Set<string>();
    for (const stmt of source.statements) {
      if (!ast.isImportDeclaration(stmt) || !ast.isStringLiteral(stmt.moduleSpecifier)) continue;
      const resolved = program.getResolvedModuleFromModuleSpecifier(stmt.moduleSpecifier, absoluteFile);
      const resolvedSf = resolved ? program.getSourceFile(resolved.resolvedFileName) : undefined;
      if (!resolvedSf) continue;
      importedFiles.add(resolvedSf.fileName);
      const nb = stmt.importClause?.namedBindings;
      if (nb && ast.isNamedImports(nb)) {
        for (const el of nb.elements) {
          const importedName = (el.propertyName ?? el.name).text;
          for (const s of resolvedSf.statements) {
            if (ast.isTypeAliasDeclaration(s) && s.name.text === importedName) registerAlias(s);
          }
        }
      }
    }
    for (const file of [...importedFiles].sort(compareText)) {
      if (file === absoluteFile) continue;
      const sf = program.getSourceFile(file);
      if (sf) consider(sf);
    }
    // 3. Remaining project files in deterministic order.
    for (const file of [...program.getSourceFileNames()].sort(compareText)) {
      if (file === absoluteFile || importedFiles.has(file)) continue;
      const sf = program.getSourceFile(file);
      if (sf) consider(sf);
    }
    projectUnionsCache = { byComposition, all };
    return projectUnionsCache;
  }

  /** Recognizes `GenericUnion<A, B> | null` where instantiated branch IDs differ from the uninstantiated alias. */
  function matchGenericUnionAlias(nonNull: TsType[], node: ast.Node): { name: string; tsType: TsType; typeArgs: TsType[] } | undefined {
    let aliasDecl: ast.TypeAliasDeclaration | undefined;
    for (const branch of nonNull) {
      let cur: ast.Node | undefined = branch.getSymbol()?.declarations[0]?.resolve();
      if (!cur) return undefined;
      while (cur.parent && (ast.isUnionTypeNode(cur.parent) || ast.isParenthesizedTypeNode(cur.parent))) cur = cur.parent;
      if (!cur.parent || !ast.isTypeAliasDeclaration(cur.parent)) return undefined;
      if (!aliasDecl) aliasDecl = cur.parent;
      else if (aliasDecl !== cur.parent) return undefined;
    }
    if (!aliasDecl || !aliasDecl.typeParameters?.length) return undefined;
    const sym = checker.getSymbolAtLocation(aliasDecl.name);
    if (!sym) return undefined;
    const declared = checker.getDeclaredTypeOfSymbol(sym);
    if (!declared.isUnionType()) return undefined;
    const declMembers = declared.getTypes().filter(m => !(m.flags & (TypeFlags.Null | TypeFlags.Undefined)));
    if (declMembers.length !== nonNull.length) return undefined;
    const tpById = new Map<number, number>();
    aliasDecl.typeParameters.forEach((tp, idx) => {
      const tpSym = checker.getSymbolAtLocation(tp.name);
      if (tpSym) tpById.set(checker.getDeclaredTypeOfSymbol(tpSym).id, idx);
    });
    const resolvedArgs: (TsType | undefined)[] = Array(aliasDecl.typeParameters.length).fill(undefined);
    const matchType = (template: TsType, actual: TsType, depth = 0): void => {
      if (depth > 8) return;
      const idx = tpById.get(template.id);
      if (idx !== undefined) {
        if (!resolvedArgs[idx]) resolvedArgs[idx] = actual;
        return;
      }
      if (template.isTypeReference() && actual.isTypeReference()) {
        const ta = checker.getTypeArguments(template as TypeReference);
        const aa = checker.getTypeArguments(actual as TypeReference);
        if (ta.length === aa.length) ta.forEach((t, i) => matchType(t, aa[i], depth + 1));
      } else if (template.isUnionType() && actual.isUnionType()) {
        const tm = template.getTypes().filter(m => !(m.flags & (TypeFlags.Null | TypeFlags.Undefined)));
        const am = actual.getTypes().filter(m => !(m.flags & (TypeFlags.Null | TypeFlags.Undefined)));
        if (tm.length === 1 && am.length === 1) matchType(tm[0], am[0], depth + 1);
      } else if (isObjectLikeTsType(template) && isObjectLikeTsType(actual)) {
        for (const p of checker.getPropertiesOfType(template)) {
          const ap = actual.getProperty(p.name);
          if (ap) matchType(checker.getTypeOfSymbolAtLocation(p, aliasDecl!), checker.getTypeOfSymbolAtLocation(ap, node), depth + 1);
        }
      }
    };
    for (let i = 0; i < declMembers.length; i++) {
      const dm = declMembers[i];
      const am = nonNull.find(m => m.getSymbol()?.id === dm.getSymbol()?.id) ?? nonNull[i];
      matchType(dm, am);
    }
    if (resolvedArgs.some(a => a === undefined)) return undefined;
    return { name: aliasDecl.name.text, tsType: declared, typeArgs: resolvedArgs as TsType[] };
  }

  // Map tsrs Symbol.id -> our LogicSymbol.id
  const tsSymbolToLogicSymbol = new Map<number, number>();
  // Track kiln imported local names -> builtin key
  const platformNames = new Set(["usePlatform", "useTvMode", "useWindowClass", "setTvMode"]);
  const kilnImportedNames = new Map<number, string>();
  // Track currently active type narrowing from `switch (x.tag)` or `if (x.tag === "...")`
  const narrowedSymbols = new Map<number, { recordId: string; recordName: string }>();

  let currentScopeId = -1;
  let inFinallyDepth = 0;
  let abortScopeDepth = 0;
  let tempCounter = 0;
  // KILN-19a/5: глубина понижения функций верхнего уровня .tsx-модуля (не компонент).
  // При >0 в вызовах запрещены хуки Kiln и реактивные примитивы вне компонента.
  let topLevelFnDepth = 0;
  /** KILN-32: понижается тело своего хука — платформа и окно читаются при установке компонента. */
  let insideHook = false;
  // KILN-19a: узлы, уже получившие KLOG0023 — для подавления каскада (одна причина, одна ошибка).
  const builtinMissNodes = new Set<ast.Node>();
  const restErrors = new Map<ast.ParameterDeclaration, LogicDiagnostic>();
  const excusedRest = new Set<ast.ParameterDeclaration>();
  const constraintErrors = new Set<string>();

  /** KILN-34: values which TypeScript accepts by shape and a native target keeps as two classes. */
  function reportMismatches(): void {
    for (const { node, from, to } of flows.mismatches) {
      if (node.getSourceFile().fileName !== source.fileName) continue;
      report("KLOG0014", node, `Construct ${from} used as ${to} is not supported: on Android they are two classes. Hint: build ${to} field by field, e.g. { id: value.id }${to.startsWith("{") || from.startsWith("{") || from.includes("without a name") ? ", or declare one type and use it on both sides" : ""}.`);
    }
  }

  function freshTemp(prefix: string): string {
    return `__kiln_${prefix}_${++tempCounter}`;
  }

  function spanOf(node: ast.Node): Span {
    return { file, start: node.getStart(source), end: node.getEnd() };
  }

  function report(code: LogicDiagnosticCode, node: ast.Node, message: string): void {
    if (code === "KLOG0023") builtinMissNodes.add(node);
    const sp = spanOf(node);
    const { line, character } = source.getLineAndCharacterOfPosition(sp.start);
    diagnostics.push({
      code,
      level: "error",
      file,
      line: line + 1,
      column: character + 1,
      message,
      span: sp,
    });
  }

  function pushScope(kind: LogicScope["kind"]): number {
    const id = scopes.length;
    scopes.push({ id, parentId: currentScopeId >= 0 ? currentScopeId : null, kind, symbols: [], captures: [] });
    currentScopeId = id;
    return id;
  }

  function popScope(): void {
    currentScopeId = scopes[currentScopeId].parentId ?? -1;
  }

  function declareSymbol(
    name: string,
    kind: LogicSymbol["kind"],
    mutable: boolean,
    type: LogicType,
    node: ast.Node,
    tsSym?: TsSymbol,
  ): number {
    const id = symbols.length;
    symbols.push({ id, name, kind, mutable, type, scopeId: currentScopeId, span: spanOf(node) });
    scopes[currentScopeId].symbols.push(id);
    if (tsSym) {
      tsSymbolToLogicSymbol.set(tsSym.id, id);
      const early = forwardUse(checker, node, tsSym);
      if (early.forward) forwardSymbols.push(id);
      if (early.hoisted) hoistedSymbols.push(id);
    }
    return id;
  }

  function recordCapture(symId: number): void {
    const sym = symbols[symId];
    if (!sym) return;
    // Walk up from currentScopeId until we reach sym.scopeId; mark any enclosing function scope as capturing symId
    let sid: number | null = currentScopeId;
    while (sid !== null && sid !== sym.scopeId) {
      const sc: LogicScope = scopes[sid];
      if (sc.kind === "function" && !sc.captures.includes(symId)) {
        sc.captures.push(symId);
      }
      sid = sc.parentId;
    }
  }

  /** A function of a `.tsx` file with JSX in its body. */
  function isComponentDeclaration(node: ast.Node): boolean {
    const value = ast.isVariableDeclaration(node) ? node.initializer : node;
    if (!value || !(ast.isFunctionDeclaration(value) || ast.isArrowFunction(value) || ast.isFunctionExpression(value))) return false;
    const hasJsx = (item: ast.Node): boolean => ast.isJsxElement(item) || ast.isJsxSelfClosingElement(item) ||
      ast.isJsxFragment(item) || Boolean(item.forEachChild(child => hasJsx(child) || undefined));
    return Boolean(value.body) && node.getSourceFile().fileName.endsWith(".tsx") && hasJsx(value.body!);
  }

  function unalias(sym: TsSymbol): TsSymbol {
    return sym.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  }

  function isGlobalSymbol(sym: TsSymbol | undefined, expectedName: string): boolean {
    if (!sym) return false;
    const resolved = unalias(sym);
    if (resolved.name !== expectedName) return false;
    const decl = resolved.declarations[0]?.resolve();
    if (!decl) return true;
    const sf = decl.getSourceFile();
    return program.isSourceFileDefaultLibrary(sf);
  }

  // KILN-19a: граница встроенных функций JS — каталог (js-catalog.ts) или KLOG0023.
  function isDefaultLibSymbol(sym: TsSymbol | undefined): boolean {
    if (!sym) return false;
    const resolved = unalias(sym);
    return (resolved.declarations ?? []).some(d => {
      const decl = d.resolve();
      return decl ? program.isSourceFileDefaultLibrary(decl.getSourceFile()) : false;
    });
  }

  function catalogId(key: string): JsBuiltinId | null {
    return Object.hasOwn(JS_CATALOG, key) ? (key as JsBuiltinId) : null;
  }

  function normalizeOwner(name: string): string {
    return OWNER_NORMALIZATION[name] ?? name;
  }

  /** Владелец члена — имя интерфейса/класса, где член объявлен в стандартной библиотеке. */
  function builtinOwnerOfMember(memberSym: TsSymbol): string | null {
    const resolved = unalias(memberSym);
    for (const handle of resolved.declarations ?? []) {
      const decl = handle.resolve();
      if (!decl) continue;
      const parent = decl.parent;
      if (parent && (ast.isInterfaceDeclaration(parent) || ast.isClassDeclaration(parent))) {
        const name = parent.name?.text;
        return name ? normalizeOwner(name) : null;
      }
    }
    return null;
  }

  function primitiveOwnerOf(t: LogicType): string | null {
    switch (t.kind) {
      case "number": case "int": return "Number";
      case "string": return "String";
      case "boolean": return "Boolean";
      case "literal":
        return typeof t.value === "string" ? "String" : typeof t.value === "number" ? "Number" : typeof t.value === "boolean" ? "Boolean" : null;
      case "literalUnion":
        return t.base === "string" ? "String" : t.base === "number" ? "Number" : t.base === "boolean" ? "Boolean" : null;
      case "function": return "Function";
      default: return null;
    }
  }

  /** Владелец-приёмник для проверок на месте: только встроенные типы, без пользовательских рекордов. */
  function builtinReceiverOwner(t: LogicType): string | null {
    switch (t.kind) {
      case "array": return "Array";
      case "map": return "Map";
      case "set": return "Set";
      case "abortController": return "AbortController";
      case "abortSignal": return "AbortSignal";
      case "error": return "Error";
      default:
        if (isStringType(t)) return "String";
        return primitiveOwnerOf(t);
    }
  }

  function reportBuiltinMiss(displayName: string, node: ast.Node, suffix?: string): void {
    const short = displayName.startsWith("global.") ? displayName.slice(7) : displayName.split(".").pop() ?? displayName;
    const hint = hintFor([displayName, short]);
    let msg = `Built-in ${displayName} is not supported by the Kiln profile.`;
    if (suffix) msg += ` ${suffix}`;
    if (hint) msg += ` Hint: ${hint}.`;
    report("KLOG0023", node, msg);
  }

  function checkBuiltinArity(id: JsBuiltinId, displayName: string, argCount: number, node: ast.Node): boolean {
    const spec = JS_CATALOG[id];
    if (argCount < spec.minArgs || argCount > spec.maxArgs) {
      const range = spec.maxArgs === Infinity ? `${spec.minArgs}+` : `${spec.minArgs}–${spec.maxArgs}`;
      report("KLOG0023", node, `Built-in ${displayName}() accepts ${range} arguments; got ${argCount}.`);
      return true;
    }
    return false;
  }

  /**
   * KILN-19a: форма колбэка — из выражения любого вида (стрелка, ссылка, поле, скобки,
   * условное выражение), а не только из литерала или идентификатора.
   */
  function callbackShape(node: ast.Node): { params: number; rest: boolean; async: boolean; returns: TsType[] } {
    if (ast.isParenthesizedExpression(node) || ast.isNonNullExpression(node) || ast.isAsExpression(node)) {
      return callbackShape(node.expression);
    }
    if (ast.isConditionalExpression(node)) {
      const a = callbackShape(node.whenTrue);
      const b = callbackShape(node.whenFalse);
      return { params: Math.max(a.params, b.params), rest: a.rest || b.rest, async: a.async || b.async, returns: [...a.returns, ...b.returns] };
    }
    const sigs = checker.getSignaturesOfType(checker.getTypeAtLocation(node), 0);
    const returns = sigs.map(sig => checker.getReturnTypeOfSignature(sig)).filter((t): t is TsType => t !== undefined);
    if (ast.isArrowFunction(node) || ast.isFunctionExpression(node)) {
      return {
        params: node.parameters.length,
        rest: node.parameters.filter(p => p.dotDotDotToken !== undefined).map(p => excusedRest.add(p)).length > 0,
        async: Boolean(node.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword)),
        returns,
      };
    }
    let rest = false;
    for (const sig of sigs) {
      const decl = sig.declaration?.resolve() as { parameters?: readonly ast.ParameterDeclaration[] } | undefined;
      for (const p of decl?.parameters ?? []) if (p.dotDotDotToken !== undefined) { rest = true; excusedRest.add(p); }
    }
    return {
      params: Math.max(0, ...sigs.map(sig => sig.parameters.length)),
      rest,
      async: returns.some(t => resolveType(t, node).kind === "promise"),
      returns,
    };
  }

  /** Первый параметр колбэка `Array.from({ length }, …)` — всегда `undefined`; читать его нельзя. */
  function readsFirstParameter(node: ast.Node): boolean {
    while (ast.isParenthesizedExpression(node)) node = node.expression;
    if (ast.isConditionalExpression(node)) return readsFirstParameter(node.whenTrue) || readsFirstParameter(node.whenFalse);
    if (!ast.isArrowFunction(node) && !ast.isFunctionExpression(node)) return false;
    const first = node.parameters[0];
    if (!first) return false;
    if (!ast.isIdentifier(first.name)) return true;
    const symbol = checker.getSymbolAtLocation(first.name);
    let found = false;
    const walk = (n: ast.Node): void => {
      if (found) return;
      if (ast.isIdentifier(n)) {
        const used = ast.isShorthandPropertyAssignment(n.parent) ? checker.getShorthandAssignmentValueSymbol(n.parent) : checker.getSymbolAtLocation(n);
        if (used && used.id === symbol?.id) found = true;
      }
      n.forEachChild(walk);
    };
    walk(node.body);
    return found;
  }

  const PREDICATE_METHODS = new Set<JsBuiltinId>([
    "Array.filter", "Array.find", "Array.findLast", "Array.findIndex", "Array.findLastIndex", "Array.some", "Array.every",
  ]);

  function checkBuiltinCallback(id: JsBuiltinId, displayName: string, firstArg: ast.Node | undefined, node: ast.Node): boolean {
    const spec: JsBuiltinSpec = JS_CATALOG[id];
    if (spec.callbackParams === undefined || !firstArg) return false;
    const shape = callbackShape(firstArg);
    const fail = (message: string): boolean => {
      report("KLOG0023", node, `Built-in ${displayName}() callback ${message}`);
      return true;
    };
    if (shape.rest) return fail("with rest parameters is not supported; declare each parameter.");
    if (shape.params > spec.callbackParams) return fail(`accepts at most ${spec.callbackParams} parameters; got ${shape.params}.`);
    if (shape.async && id !== "Array.map" && id !== "Array.flatMap") return fail("cannot be async; use a for…of loop with await.");
    if (PREDICATE_METHODS.has(id) && shape.returns.some(t => !["boolean", "literal", "literalUnion"].includes(resolveType(t, firstArg).kind))) {
      return fail("must return boolean; add an explicit comparison.");
    }
    return false;
  }

  /** Граница для вызова метода встроенного приёмника; true — ошибка сообщена. */
  function checkMethodBuiltin(owner: string, method: string, expr: ast.CallExpression, argCount: number, firstArg: ast.Node | undefined): boolean {
    const id = catalogId(`${owner}.${method}`);
    const display = `${owner}.${method}`;
    if (!id) {
      reportBuiltinMiss(display, expr);
      return true;
    }
    const spec: JsBuiltinSpec = JS_CATALOG[id];
    if (spec.kind === "method") {
      if (checkBuiltinArity(id, display, argCount, expr)) return true;
      return checkBuiltinCallback(id, display, firstArg, expr);
    }
    if (spec.kind === "property") {
      reportBuiltinMiss(display, expr, `Reference without call is not supported; use ${display}(x).`);
      return true;
    }
    reportBuiltinMiss(display, expr);
    return true;
  }

  /** `console.log`/`console.error`: только строка, число, boolean и null. */
  function lowerConsoleCall(expr: ast.CallExpression, method: string): LogicExpr {
    const failed: LogicExpr = { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    if (method !== "log" && method !== "error") {
      reportBuiltinMiss(`console.${method}`, expr);
      return failed;
    }
    const name = `console.${method}` as const;
    const scalar = (t: LogicType): boolean => t.kind === "nullable" ? scalar(t.inner)
      : ["string", "number", "int", "boolean", "null", "literal", "literalUnion"].includes(t.kind);
    let rejected = false;
    const args = expr.arguments.map(a => {
      if (ast.isSpreadElement(a)) {
        report("KLOG0023", a, `Built-in ${name}() does not support spread arguments. Hint: ${name}(items.join(" ")).`);
        rejected = true;
        return failed;
      }
      const tsType = checker.getTypeAtLocation(a);
      const members = tsType.isUnionType() ? tsType.getTypes() : [tsType];
      if (members.some(m => m.flags & (TypeFlags.Undefined | TypeFlags.Void))) {
        report("KLOG0023", a, `Built-in ${name}() does not accept undefined. Hint: ${name}(x ?? null).`);
        rejected = true;
        return failed;
      }
      const before = diagnostics.length;
      const lowered = lowerExpr(a);
      if (!scalar(lowered.type)) {
        // Литерал под параметром `any[]` ещё и жалуется на `any`: это та же ошибка, второй раз.
        const noted = diagnostics.splice(before).filter(d => d.code !== "KLOG0006");
        diagnostics.push(...noted);
        const tsKind = checker.isArrayType(tsType) || checker.isTupleType(tsType) ? "array" : "object";
        const got = lowered.type.kind === "unknown" ? tsKind : lowered.type.kind;
        report("KLOG0023", a, `Built-in ${name}() accepts string, number, boolean and null; got ${got}. Hint: JSON.stringify(x).`);
        rejected = true;
      }
      return lowered;
    });
    if (rejected) return failed;
    return {
      kind: "call",
      callee: { kind: "ident", name, type: { kind: "unknown" }, span: spanOf(expr.expression) },
      typeArgs: [],
      args,
      builtin: name,
      effects: { async: false, canThrow: false, cancellable: false },
      type: { kind: "void" },
      span: spanOf(expr),
    };
  }

  /** Формы записей и объединений для копии по типу; строка — почему тип скопировать нельзя. */
  function cloneShapesOf(root: LogicType): CloneShapes | string {
    const shapes: CloneShapes = { records: {}, unions: {} };
    let refused = "";
    const walk = (t: LogicType): void => {
      if (refused) return;
      switch (t.kind) {
        case "number": case "int": case "string": case "boolean": case "null": case "literal": case "literalUnion":
          return;
        case "nullable": return walk(t.inner);
        case "array": case "set": return walk(t.element);
        case "tuple": return t.elements.forEach(walk);
        case "dict": return walk(t.value);
        case "map": walk(t.key); return walk(t.value);
        case "record": {
          const key = cloneKey(t);
          if (shapes.records[key]) return;
          const decl = recordById.get(t.id);
          if (!decl) { refused = t.name; return; }
          const fields = recordFields(t, decl).map(f => ({ name: f.name, type: f.type }));
          shapes.records[key] = { name: decl.name, fields };
          return fields.forEach(f => walk(f.type));
        }
        case "union": {
          const key = cloneKey(t);
          if (shapes.unions[key]) return;
          const decl = unionById.get(t.id);
          if (!decl) { refused = t.name; return; }
          const variants: LogicType[] = decl.variants.map(v =>
            ({ kind: "record", id: v.recordId, name: v.recordName, typeArgs: t.typeArgs, fields: [] }));
          shapes.unions[key] = { variants };
          return variants.forEach(walk);
        }
        default: refused = t.kind;
      }
    };
    walk(root);
    return refused || shapes;
  }

  function lowerStructuredClone(expr: ast.CallExpression): LogicExpr {
    const failed: LogicExpr = { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    if (checkBuiltinArity("global.structuredClone", "structuredClone", expr.arguments.length, expr)) return failed;
    const value = lowerExpr(expr.arguments[0]);
    const shapes = cloneShapesOf(value.type);
    if (typeof shapes === "string") {
      report("KLOG0023", expr, `Built-in structuredClone() cannot copy a value containing ${shapes}. Hint: copy the data fields only.`);
      return failed;
    }
    return {
      kind: "call",
      callee: { kind: "ident", name: "structuredClone", type: { kind: "unknown" }, span: spanOf(expr.expression) },
      typeArgs: [],
      args: [value],
      builtin: "global.structuredClone",
      cloneShapes: shapes,
      effects: { async: false, canThrow: false, cancellable: false },
      type: value.type,
      span: spanOf(expr),
    };
  }

  /** Общий узел для `{ …a, x }` и `Object.assign({ x }, a)`: `sources` — аргументы после литерала. */
  function lowerObjectParts(literal: ast.ObjectLiteralExpression, sources: ast.Expression[], expr: ast.Expression): LogicExpr {
      for (const prop of literal.properties) {
        if (ast.isGetAccessorDeclaration(prop) || ast.isSetAccessorDeclaration(prop)) {
          report("KLOG0003", prop, "Getters and setters are not supported in the Kiln logic profile.");
        } else if (ast.isMethodDeclaration(prop)) {
          report("KLOG0014", prop, "Construct object method shorthand is not supported in the Kiln logic profile.");
        }
      }

      // Resolve contextual type first (e.g. a named record or discriminated union variant)
      const contextual = flows.of(literal) ?? contextualType(expr);
      const exprType = checker.getTypeAtLocation(expr);
      const spreadNodes = [
        ...literal.properties.filter(ast.isSpreadAssignment).map(p => p.expression),
        ...sources,
      ];
      // `Object.assign` без контекстного типа: пересечение `{} & Record` записью не описать.
      const dictSource = !contextual && sources.length
        ? sources.map(s => unwrapNullable(resolveType(checker.getTypeAtLocation(s), s))).find(t => t.kind === "dict")
        : undefined;
      let resolved = dictSource ?? resolveType(contextual ?? exprType, expr);

      // If contextual type is a union, find the matching variant by discriminant literal
      let recordId = "";
      let recordName = "";
      let typeArgs: LogicType[] = [];

      const nonNullResolved = unwrapNullable(resolved);
      if (nonNullResolved.kind === "union") {
        const unionDecl = unionById.get(nonNullResolved.id);
        if (unionDecl) {
          const discProp = literal.properties.find(
            p => (ast.isPropertyAssignment(p) || ast.isShorthandPropertyAssignment(p)) && p.name.getText(source) === unionDecl.discriminant,
          );
          if (discProp && ast.isPropertyAssignment(discProp)) {
            const initExpr = lowerExpr(discProp.initializer);
            const litVal =
              initExpr.kind === "stringLiteral"
                ? initExpr.value
                : initExpr.kind === "numberLiteral"
                  ? initExpr.value
                  : initExpr.kind === "booleanLiteral"
                    ? initExpr.value
                    : undefined;
            const variant = litVal !== undefined ? unionDecl.variants.find(v => v.tagValue === litVal) : undefined;
            if (variant) {
              recordId = variant.recordId;
              recordName = variant.recordName;
              typeArgs = nonNullResolved.typeArgs;
            }
          }
        }
      } else if (nonNullResolved.kind === "record") {
        recordId = nonNullResolved.id;
        recordName = nonNullResolved.name;
        typeArgs = nonNullResolved.typeArgs;
      } else if (nonNullResolved.kind === "dict") {
        recordId = "__dict__";
        recordName = "__dict__";
      }

      if (!recordId) {
        const rec = registerRecord(exprType, expr);
        recordId = rec.id;
        recordName = rec.name;
        resolved = recordType(rec);
        typeArgs = resolved.kind === "record" ? resolved.typeArgs : [];
      }

      const parts: ObjectPart[] = [];
      const origins: ast.Expression[] = [];
      const addSpread = (source: ast.Expression): void => {
        parts.push({ kind: "spread", value: lowerExpr(source) });
        origins.push(source);
      };
      const addField = (name: string, initializer: ast.Expression): void => {
        if (recordId !== "__dict__" && hasLoneSurrogate(name)) {
          report("KLOG0014", initializer, "Construct unpaired surrogate in a field name is not supported. Hint: use a Record<string, …> dictionary.");
        }
        // Без аннотации у элементов ключа нет общего типа: это `KilnQueryKeyPart`, как у аннотированного.
        let key = initializer;
        while (ast.isParenthesizedExpression(key)) key = key.expression;
        if (name === "queryKey" && recordId.startsWith("KilnUi") && ast.isArrayLiteralExpression(key)) {
          parts.push({ kind: "field", name, value: {
            kind: "arrayLiteral", elements: key.elements.map(item => ast.isSpreadElement(item)
              ? { value: lowerExpr(item.expression), spread: true } : { value: lowerExpr(item), spread: false }),
            type: { kind: "array", element: { kind: "queryKeyPart" } }, span: spanOf(key),
          } });
          return;
        }
        const value = lowerExpr(initializer);
        // `cards: []` alone is `never[]`; the class of the object names the element.
        if (value.kind === "arrayLiteral" && value.elements.length === 0) {
          const whole = contextual ? unwrapNullable(resolveType(contextual, initializer)) : undefined;
          const fields = whole?.kind === "record" && whole.id === recordId ? whole.fields : recordById.get(recordId)?.fields;
          const field = fields?.find(f => f.name === name)?.type;
          if (field && unwrapNullable(field).kind === "array") value.type = unwrapNullable(field);
        }
        const prop = contextual && KILN_QUERY_RECORDS.has(recordId) ? contextual.getProperty(name) : undefined;
        const expected = prop ? resolveType(checker.getTypeOfSymbolAtLocation(prop, initializer), initializer) : undefined;
        parts.push({ kind: "field", name, value: expected ? adaptQueryCallback(value, expected) : value });
      };
      for (const prop of literal.properties) {
        if (ast.isSpreadAssignment(prop)) {
          addSpread(prop.expression);
        } else if (ast.isPropertyAssignment(prop) && (ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name))) {
          addField(literalText(prop.name, source), prop.initializer);
        } else if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
          addField(prop.name.text, prop.name);
        } else if (ast.isPropertyAssignment(prop) && ast.isComputedPropertyName(prop.name)) {
          // A key known only at run time names an entry of a dictionary; a class has no such field.
          const key = lowerExpr(prop.name.expression);
          const type = unwrapNullable(key.type);
          const text = type.kind === "string" || (type.kind === "literal" && typeof type.value === "string") ||
            (type.kind === "literalUnion" && type.base === "string");
          if (recordId !== "__dict__" || !text || key.type.kind === "nullable") {
            report("KLOG0014", prop.name, "Construct computed property key is supported only in a Record<string, …> with a string key. Hint: type the object as a Record, or name the field.");
          }
          parts.push({ kind: "entry", key, value: lowerExpr(prop.initializer) });
        }
      }
      sources.forEach(addSpread);
      if (spreadNodes.length > 1 || (spreadNodes.length === 1 && parts[0].kind !== "spread")) {
        checkSpreadSources(parts, origins, recordId === "__dict__");
      }

      return {
        kind: "objectLiteral",
        recordId,
        recordName,
        typeArgs,
        parts,
        type: resolved,
        span: spanOf(expr),
      };
  }

  /** Несколько источников понижаются по полям, поэтому каждый должен быть записью (или словарём). */
  function checkSpreadSources(parts: ObjectPart[], origins: ast.Expression[], dict: boolean): void {
    const provided = new Set<string>();
    let next = 0;
    for (const part of parts) {
      if (part.kind === "entry") continue;
      if (part.kind === "field") {
        provided.add(part.name);
        continue;
      }
      const origin = origins[next++];
      const source = unwrapNullable(part.value.type);
      if (source.kind !== (dict ? "dict" : "record")) {
        report("KLOG0014", origin, `Construct spread of type ${source.kind} among several ${dict ? "dictionary" : "record"} sources is not supported.`);
        continue;
      }
      if (dict) continue;
      const tsType = checker.getTypeAtLocation(origin);
      const members = tsType.isUnionType() ? tsType.getTypes() : [tsType];
      for (const member of members.filter(m => !(m.flags & (TypeFlags.Null | TypeFlags.Undefined)))) {
        for (const prop of checker.getPropertiesOfType(member)) {
          const propType = checker.getTypeOfSymbolAtLocation(prop, origin);
          const nullable = (propType.isUnionType() ? propType.getTypes() : [propType]).some(t => t.flags & TypeFlags.Null);
          const absent = part.value.type.kind === "nullable" || Boolean(prop.flags & SymbolFlags.Optional);
          if (absent && nullable && provided.has(prop.name)) {
            report("KLOG0014", origin, `Construct spread of an optional nullable field "${prop.name}" over an earlier value is not supported: absence and null are the same. Hint: write the field explicitly.`);
          }
          provided.add(prop.name);
        }
      }
    }
  }

  function lowerObjectAssign(call: ast.CallExpression): LogicExpr {
    const failed: LogicExpr = { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(call) };
    const [target, ...sources] = call.arguments;
    if (!target || !ast.isObjectLiteralExpression(target) || sources.some(ast.isSpreadElement)) {
      report("KLOG0023", call, "Built-in Object.assign() is supported only with an object literal first and plain sources. Hint: { ...state, ...patch }.");
      return failed;
    }
    return lowerObjectParts(target, sources, call);
  }

  /** Проверяет ли окружающий код, что элемента по индексу может не быть. */
  function presenceCheck(read: ast.Expression, type: LogicType): "value" | "condition" | undefined {
    let node: ast.Node = read;
    while (ast.isParenthesizedExpression(node.parent) || ast.isNonNullExpression(node.parent) || ast.isAsExpression(node.parent)) node = node.parent;
    const parent = node.parent;
    const absent = (t: ast.Node): boolean =>
      t.kind === ast.SyntaxKind.NullKeyword || (ast.isIdentifier(t) && t.text === "undefined");
    if (ast.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      const left = parent.left === node;
      if (left && op >= ast.SyntaxKind.FirstAssignment && op <= ast.SyntaxKind.LastAssignment) return undefined;
      if (left && op === ast.SyntaxKind.QuestionQuestionToken) return "value";
      if ([ast.SyntaxKind.EqualsEqualsEqualsToken, ast.SyntaxKind.ExclamationEqualsEqualsToken,
        ast.SyntaxKind.EqualsEqualsToken, ast.SyntaxKind.ExclamationEqualsToken].includes(op) &&
        absent(left ? parent.right : parent.left)) return "value";
    }
    if ((ast.isPropertyAccessExpression(parent) || ast.isElementAccessExpression(parent) || ast.isCallExpression(parent)) &&
        parent.expression === node && parent.questionDotToken) return "value";
    const condition =
      (ast.isIfStatement(parent) && parent.expression === node) ||
      (ast.isWhileStatement(parent) && parent.expression === node) ||
      (ast.isDoStatement(parent) && parent.expression === node) ||
      (ast.isForStatement(parent) && parent.condition === node) ||
      (ast.isConditionalExpression(parent) && parent.condition === node) ||
      (ast.isPrefixUnaryExpression(parent) && parent.operator === ast.SyntaxKind.ExclamationToken) ||
      (ast.isBinaryExpression(parent) && (parent.operatorToken.kind === ast.SyntaxKind.AmpersandAmpersandToken ||
        parent.operatorToken.kind === ast.SyntaxKind.BarBarToken));
    if (condition) return type.kind === "boolean" ? "condition" : "value";
    if (type.kind === "nullable" || type.kind === "null") return "value";
    // Объявленный тип с `undefined`: аннотация переменной или результата функции.
    let declared: ast.TypeNode | undefined;
    if (ast.isVariableDeclaration(parent) && parent.initializer === node) declared = parent.type;
    if (ast.isReturnStatement(parent) || (ast.isArrowFunction(parent) && parent.body === node)) {
      let fn: ast.Node | undefined = parent;
      while (fn && !(ast.isArrowFunction(fn) || ast.isFunctionDeclaration(fn) || ast.isFunctionExpression(fn))) fn = fn.parent;
      declared = (fn as ast.ArrowFunction | undefined)?.type;
    }
    if (!declared) return undefined;
    const maybe = (t: ast.TypeNode): boolean => {
      if (ast.isUnionTypeNode(t)) return t.types.some(maybe);
      if (ast.isTypeReferenceNode(t) && ast.isIdentifier(t.typeName) && t.typeName.text === "Promise") return t.typeArguments?.some(maybe) ?? false;
      return t.kind === ast.SyntaxKind.UndefinedKeyword || (ast.isLiteralTypeNode(t) && t.literal.kind === ast.SyntaxKind.NullKeyword);
    };
    return maybe(declared) ? "value" : undefined;
  }

  const skipWrappers = (node: ast.Node): ast.Node => {
    while (ast.isParenthesizedExpression(node) || ast.isNonNullExpression(node) || ast.isAsExpression(node)) node = node.expression;
    return node;
  };

  const tsTypeHasNull = (t: TsType): boolean =>
    (t.isUnionType() ? t.getTypes() : [t]).some(m => Boolean(m.flags & (TypeFlags.Null | TypeFlags.Undefined)));

  /** Что читается по индексу: у массива элемент может не найтись, у словаря ключ. */
  function indexedContainer(node: ast.Node): "array" | "dict" | undefined {
    const dotted = ast.isPropertyAccessExpression(node);
    if (!dotted && !ast.isElementAccessExpression(node)) return undefined;
    const container = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
    if (checker.isArrayType(container)) return dotted ? undefined : "array";
    // Флаги, а не `resolveType`: тот заодно объявляет записи.
    if (checker.isTupleType(container) || container.flags & TypeFlags.StringLike) return undefined;
    return checker.getIndexInfosOfType(container).length > 0 ? "dict" : undefined;
  }

  function isAssignmentTarget(node: ast.Node): boolean {
    const parent = node.parent;
    if (ast.isPrefixUnaryExpression(parent) || ast.isPostfixUnaryExpression(parent)) {
      return parent.operator === ast.SyntaxKind.PlusPlusToken || parent.operator === ast.SyntaxKind.MinusMinusToken;
    }
    if (ast.isBinaryExpression(parent) && parent.left === node &&
        parent.operatorToken.kind >= ast.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ast.SyntaxKind.LastAssignment) {
      return true;
    }
    // Identifier inside a destructuring assignment LHS: `[a, b] = ...`, `({ x: a, b = 1 } = ...)`.
    let cur: ast.Node = node;
    while (cur.parent) {
      const p = cur.parent;
      if (ast.isBinaryExpression(p) && p.operatorToken.kind === ast.SyntaxKind.EqualsToken && p.left === cur) {
        return ast.isArrayLiteralExpression(cur) || ast.isObjectLiteralExpression(cur);
      }
      if (ast.isArrayLiteralExpression(p) || ast.isObjectLiteralExpression(p) || ast.isParenthesizedExpression(p) ||
          ast.isSpreadElement(p) || ast.isSpreadAssignment(p) ||
          (ast.isPropertyAssignment(p) && p.initializer === cur) ||
          (ast.isShorthandPropertyAssignment(p) && p.name === cur)) {
        cur = p;
        continue;
      }
      return false;
    }
    return false;
  }

  /** Позиция, где отсутствие значения допустимо и на обеих целях значит одно и то же. */
  function acceptsAbsence(node: ast.Expression, type: LogicType): "value" | "condition" | undefined {
    const check = presenceCheck(node, type);
    if (check) return check;
    let top: ast.Node = node;
    while (ast.isParenthesizedExpression(top.parent)) top = top.parent;
    const parent = top.parent;
    if (ast.isBinaryExpression(parent) && (parent.operatorToken.kind === ast.SyntaxKind.EqualsEqualsEqualsToken ||
        parent.operatorToken.kind === ast.SyntaxKind.ExclamationEqualsEqualsToken)) return "value";
    if (ast.isTemplateSpan(parent)) return "value";
    if (ast.isCallExpression(parent) && ast.isIdentifier(parent.expression) && parent.expression.text === "String") return "value";
    const contextual = contextualType(top as ast.Expression);
    if (contextual && (contextual.isUnionType() ? contextual.getTypes() : [contextual]).some(t => t.flags & TypeFlags.Null)) return "value";
    return undefined;
  }

  let maybeCache: Set<number> | undefined;

  /**
   * Переменные, в которых отсутствие значения доживает до проверки: взяты чтением по индексу
   * (или копией такой переменной) и где-то проверяются. Их тип в IR nullable.
   */
  function maybeSymbols(): Set<number> {
    if (maybeCache) return maybeCache;
    maybeCache = new Set();
    const origins = new Map<number, "array" | "dict">();
    const links = new Map<number, number[]>();
    const symbolOf = (node: ast.Node): number | undefined => checker.getSymbolAtLocation(node)?.id;
    const feed = (name: ast.Node, value: ast.Expression): void => {
      const to = symbolOf(name);
      if (to === undefined || tsTypeHasNull(checker.getTypeAtLocation(name))) return;
      const source = skipWrappers(value);
      const container = indexedContainer(source);
      if (container) origins.set(to, container);
      if (!ast.isIdentifier(source)) return;
      const from = symbolOf(source);
      if (from === undefined) return;
      links.set(from, [...links.get(from) ?? [], to]);
      links.set(to, [...links.get(to) ?? [], from]);
    };
    const collect = (node: ast.Node): void => {
      if (ast.isVariableDeclaration(node) && node.initializer) {
        if (ast.isIdentifier(node.name)) feed(node.name, node.initializer);
        else if (ast.isArrayBindingPattern(node.name) && checker.isArrayType(checker.getTypeAtLocation(node.initializer))) {
          for (const el of node.name.elements) {
            if (ast.isOmittedExpression(el) || !el.name || el.dotDotDotToken || el.initializer || !ast.isIdentifier(el.name)) continue;
            const id = symbolOf(el.name);
            if (id !== undefined && !tsTypeHasNull(checker.getTypeAtLocation(el.name))) origins.set(id, "array");
          }
        }
      }
      if (ast.isBinaryExpression(node) && node.operatorToken.kind === ast.SyntaxKind.EqualsToken && ast.isIdentifier(node.left)) {
        feed(node.left, node.right);
      }
      node.forEachChild(collect);
    };
    collect(source);
    if (origins.size === 0) return maybeCache;
    const checked = new Set<number>();
    const uses = (node: ast.Node): void => {
      if (ast.isIdentifier(node) && !isAssignmentTarget(node)) {
        const id = ast.isShorthandPropertyAssignment(node.parent)
          ? checker.getShorthandAssignmentValueSymbol(node.parent)?.id
          : symbolOf(node);
        if (id !== undefined && (origins.has(id) || links.has(id)) && presenceCheck(node, { kind: "unknown" })) checked.add(id);
      }
      node.forEachChild(uses);
    };
    uses(source);
    for (const [start, container] of origins) {
      const group = new Set([start]);
      for (const id of group) for (const next of links.get(id) ?? []) group.add(next);
      // Чтение словаря в ненулевую переменную иначе не компилируется: такая переменная всегда nullable.
      if (container === "dict" || [...group].some(id => checked.has(id))) for (const id of group) maybeCache.add(id);
    }
    return maybeCache;
  }

  const isMaybeName = (name: ast.Node): boolean => {
    const id = checker.getSymbolAtLocation(name)?.id;
    return id !== undefined && maybeSymbols().has(id);
  };

  const nullableOf = (type: LogicType): LogicType =>
    type.kind === "nullable" || type.kind === "null" ? type : { kind: "nullable", inner: type };

  /** Значение, которого здесь ждут без `undefined`: исключение на обеих целях, если его нет. */
  function nonNull(value: LogicExpr, type: LogicType, span: Span): LogicExpr {
    return {
      kind: "call",
      callee: { kind: "ident", name: "kilnNonNull", type: { kind: "unknown" }, span },
      typeArgs: [],
      args: [value],
      builtin: "nonNull",
      effects: { async: false, canThrow: true, cancellable: false },
      type,
      span,
    };
  }

  /** Использование переменной из `maybeSymbols`: проверка видит nullable, остальные — значение. */
  function maybeUse(use: ast.Identifier, ident: LogicExpr, type: LogicType): LogicExpr {
    const plain: LogicExpr = { ...ident, type: nullableOf(type) } as LogicExpr;
    if (isAssignmentTarget(use)) {
      const parent = use.parent;
      if (ast.isBinaryExpression(parent) && parent.operatorToken.kind === ast.SyntaxKind.EqualsToken) return plain;
      report("KLOG0015", use, `Operation compound assignment is not supported for a value that may be absent; write ${use.text} = ${use.text} + 1.`);
      return plain;
    }
    let top: ast.Node = use;
    while (ast.isParenthesizedExpression(top.parent)) top = top.parent;
    const parent = top.parent;
    if (ast.isVariableDeclaration(parent) && parent.initializer === top && isMaybeName(parent.name)) return plain;
    if (ast.isBinaryExpression(parent) && parent.right === top && parent.operatorToken.kind === ast.SyntaxKind.EqualsToken &&
        ast.isIdentifier(parent.left) && isMaybeName(parent.left)) return plain;
    const accepted = acceptsAbsence(use, type);
    if (accepted === "condition") {
      return { kind: "binary", op: "===", left: plain, right: { kind: "booleanLiteral", value: true, type: { kind: "boolean" }, span: ident.span }, isIntOp: false, type: { kind: "boolean" }, span: ident.span } as LogicExpr;
    }
    return accepted ? plain : nonNull(plain, type, ident.span);
  }

  /** `a[i]`: проверяемое чтение не бросает, непроверяемое чтение словаря требует значение. */
  function lowerIndexRead(expr: ast.ElementAccessExpression | ast.PropertyAccessExpression, object: LogicExpr, index: LogicExpr, optional: boolean, type: LogicType): LogicExpr {
    const container = indexedContainer(expr);
    const parent = expr.parent;
    const intoMaybe = (ast.isVariableDeclaration(parent) && parent.initializer === expr && isMaybeName(parent.name)) ||
      (ast.isBinaryExpression(parent) && parent.right === expr && ast.isIdentifier(parent.left) && isMaybeName(parent.left));
    const safe = isAssignmentTarget(expr) ? undefined
      : intoMaybe ? "value"
      : container === "dict" ? acceptsAbsence(expr, type) : presenceCheck(expr, type);
    if (ast.isElementAccessExpression(expr)) narrowedPath(expr);
    const read: LogicExpr = { kind: "index", object, index, optional, ...(safe ? { safe } : {}), type, span: spanOf(expr) };
    const unchecked = container === "dict" && !safe && !optional && !isAssignmentTarget(expr) &&
      type.kind !== "nullable" && type.kind !== "null" && type.kind !== "unknown";
    return unchecked ? nonNull(read, type, spanOf(expr)) : read;
  }

  /** Из чего обе цели строят коллекцию одинаково: пары или Map для Map; список, Set, Map, строка для Set. */
  function checkCollectionSource(target: "Map" | "Set", source: LogicExpr, node: ast.Node): void {
    const type = unwrapNullable(source.type);
    const fits = type.kind === "null" || type.kind === "map" || (target === "Map"
      ? type.kind === "array" && (type.element.kind === "never" || (type.element.kind === "tuple" && type.element.elements.length === 2))
      : type.kind === "array" || type.kind === "set" || isStringType(type));
    if (!fits) {
      report("KLOG0023", node, `Built-in new ${target}() is not supported for a source of type ${type.kind}. Hint: ${target === "Map" ? "pass an array of [key, value] pairs or a Map" : "pass an array, a Set or a string"}.`);
    }
  }

  /** Записи неизменяемы: иначе сигнал не заметит правку поля, а класс на устройстве станет нестабильным. */
  function checkFieldWrite(target: LogicExpr, node: ast.Expression): void {
    const written = skipWrappers(node);
    if (!ast.isPropertyAccessExpression(written) && !ast.isElementAccessExpression(written)) return;
    const holder = unwrapNullable(resolveType(checker.getNonNullableType(checker.getTypeAtLocation(written.expression)), written.expression));
    const field = ast.isPropertyAccessExpression(written) ? written.name.text
      : ast.isStringLiteral(written.argumentExpression) ? written.argumentExpression.text : undefined;
    if (holder.kind === "tuple") {
      report("KLOG0015", node, "Operation write to a tuple element is not supported; build a new tuple: [a, b].");
    } else if (target.kind === "member" && field !== undefined && (holder.kind === "array" || isStringType(holder))) {
      report("KLOG0015", node, `Operation write to ${field} is not supported for type ${holder.kind}; build a new value instead.`);
    } else if (holder.kind === "record" || holder.kind === "union") {
      const owner = snippetOf(written.expression);
      report("KLOG0015", node, `Records are immutable in Kiln: a field cannot be written. Hint: { ...${owner}, ${field ?? "field"}: value }.`);
    }
  }

  /** Путь из `const`, параметров и полей записей: между проверкой и чтением его не переписать. */
  function stablePath(node: ast.Node): boolean {
    node = skipWrappers(node);
    if (ast.isPropertyAccessExpression(node)) return stablePath(node.expression);
    if (!ast.isIdentifier(node)) return false;
    const id = checker.getSymbolAtLocation(node)?.id;
    const symbolId = id === undefined ? undefined : tsSymbolToLogicSymbol.get(id);
    return symbolId !== undefined && !symbols[symbolId].mutable;
  }

  /**
   * TypeScript сузил объединение, до которого добрались по пути: `shape.body.kind === "box"`.
   * Имя переменной сужает вывод сам, а путь `a.b` и `a[i]` — нет.
   */
  function narrowedPath(node: ast.PropertyAccessExpression | ast.ElementAccessExpression): Extract<LogicType, { kind: "record" | "union" }> | undefined {
    if (isAssignmentTarget(node)) return undefined;
    const members = (t: TsType): readonly TsType[] => {
      const present = checker.getNonNullableType(t);
      return present.isUnionType() ? present.getTypes() : [present];
    };
    const holder = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
    let declared: TsType | undefined;
    if (ast.isPropertyAccessExpression(node)) {
      const property = checker.getPropertyOfType(holder, node.name.text);
      declared = property && checker.getTypeOfSymbol(property);
    } else if (checker.isArrayType(holder) || checker.getIndexInfosOfType(holder).length > 0) {
      declared = checker.getIndexInfosOfType(holder)[0]?.valueType;
    }
    if (!declared) return undefined;
    const all = members(declared);
    if (all.length < 2 || !all.every(isObjectLikeTsType)) return undefined;
    const left = members(checker.getTypeAtLocation(node));
    if (left.length >= all.length || !left.every(isObjectLikeTsType)) return undefined;
    // Не `getNonNullableType`: он теряет имя объединения, и `resolveType` объявил бы его заново.
    const whole = unwrapNullable(resolveType(declared, node));
    // Несколько оставшихся вариантов читаются через всё объединение, без приведения.
    if (left.length > 1) return whole.kind === "union" ? whole : undefined;
    const union = whole.kind === "union" ? unionById.get(whole.id) : undefined;
    const discriminant = union && checker.getPropertyOfType(left[0], union.discriminant);
    const literal = discriminant ? extractLiteralValue(checker.getTypeOfSymbol(discriminant)) : undefined;
    const variant = literal === undefined ? undefined : union!.variants.find(v => v.tagValue === literal);
    if (!variant || whole.kind !== "union" || !ast.isPropertyAccessExpression(node) || !stablePath(node)) {
      report("KLOG0015", node, `Operation narrowing is not supported for the path ${snippetOf(node)}; copy it into a const before the check. Hint: const value = ${snippetOf(node)};`);
      return undefined;
    }
    return { kind: "record", id: variant.recordId, name: variant.recordName, typeArgs: whole.typeArgs, fields: recordById.get(variant.recordId)?.fields ?? [] };
  }

  /** Сужение до нескольких вариантов: в выводе значение остаётся всем объединением. */
  function partOfUnion(flow: TsType, declared: LogicType): boolean {
    const union = declared.kind === "union" ? unionById.get(declared.id) : undefined;
    const present = checker.getNonNullableType(flow);
    if (!union || !present.isUnionType()) return false;
    const members = present.getTypes();
    return members.length < union.variants.length && members.every(member => {
      const property = checker.getPropertyOfType(member, union.discriminant);
      const literal = property && extractLiteralValue(checker.getTypeOfSymbol(property));
      return literal !== undefined && union.variants.some(v => v.tagValue === literal);
    });
  }

  function asyncFunctionArg(arg: ast.Expression): boolean {
    if ((ast.isArrowFunction(arg) || ast.isFunctionExpression(arg)) &&
        arg.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword)) return true;
    const sigs = checker.getTypeAtLocation(arg).getCallSignatures();
    if (!sigs.length) return false;
    return resolveType(checker.getReturnTypeOfSignature(sigs[0]), arg).kind === "promise";
  }

  function isGlobalObjectIdent(ident: ast.Identifier): boolean {
    const name = ident.text;
    if (name !== "globalThis" && name !== "window" && name !== "self") return false;
    const tsSym = checker.getSymbolAtLocation(ident);
    if (!tsSym) return name === "globalThis";
    return isGlobalSymbol(tsSym, name);
  }

  function tsTypeAllowsNull(tsType: TsType | undefined): boolean {
    if (!tsType) return false;
    if ((tsType.flags & TypeFlags.Null) !== 0) return true;
    if (tsType.isUnionType()) {
      return tsType.getTypes().some(t => (t.flags & TypeFlags.Null) !== 0);
    }
    return false;
  }

  function snippetOf(node: ast.Node): string {
    const sp = spanOf(node);
    const sf = node.getSourceFile();
    return sf.text.slice(sp.start, sp.end).trim();
  }

  function isIntBrandType(tsType: TsType): boolean {
    const alias = tsType.getAliasSymbol();
    if (alias && alias.name === "Int") return true;
    if (tsType.isIntersectionType()) {
      const parts = tsType.getTypes();
      const hasNumber = parts.some(p => Boolean(p.flags & TypeFlags.Number));
      const hasBrand = parts.some(p => {
        const prop = p.getProperty("__kilnBrand");
        if (!prop) return false;
        const propType = checker.getTypeOfSymbol(prop);
        return propType.isStringLiteralType() && propType.value === "Int";
      });
      if (hasNumber && hasBrand) return true;
    }
    return false;
  }

  function isObjectLikeTsType(t: TsType): boolean {
    return Boolean(t.flags & TypeFlags.Object) && !checker.isArrayType(t);
  }

  function getSymbolName(t: TsType): string | undefined {
    const alias = t.getAliasSymbol();
    if (alias) return alias.name;
    const sym = t.getSymbol();
    if (sym && sym.name !== "__type" && sym.name !== "__object") return sym.name;
    return undefined;
  }

  function extractLiteralValue(t: TsType): string | number | boolean | undefined {
    if (t.isStringLiteralType()) return t.value;
    if (t.isNumberLiteralType()) return t.value;
    if (t.isBooleanLiteralType()) return t.value;
    if (t.flags & TypeFlags.BooleanLiteral) {
      // tsrs represents true/false as BooleanLiteral intrinsic flags
      if (t.id === checker.getTrueType().id) return true;
      if (t.id === checker.getFalseType().id) return false;
    }
    return undefined;
  }

  function isDeclaredInCurrentFile(tsType: TsType): boolean {
    const sym = tsType.getAliasSymbol() ?? tsType.getSymbol();
    if (!sym) return true;
    const decl = sym.declarations[0]?.resolve();
    if (!decl) return true;
    return decl.getSourceFile().fileName === absoluteFile;
  }

  /** A file of the program, not a declaration file of Kiln or of a library. */
  function isProgramFile(path: string): boolean {
    return !/\.d(?:\.[\w-]+)?\.[cm]?ts$/.test(path) && !path.includes("/node_modules/");
  }

  function declaringFile(tsType: TsType): string | undefined {
    return (tsType.getAliasSymbol() ?? tsType.getSymbol())?.declarations[0]?.resolve()?.getSourceFile().fileName;
  }

  /** Whether the type is one of Kiln or of a library: where it is declared decides, not how it is spelled. */
  function declaredByLibrary(tsType: TsType): boolean {
    const declared = declaringFile(tsType);
    return declared !== undefined && !isProgramFile(declared);
  }

  let clashingNames: Set<string> | undefined;
  /** Type names which more than one file of the program declares. */
  function isClashingName(name: string): boolean {
    if (!clashingNames) {
      const files = new Map<string, number>();
      clashingNames = new Set();
      for (const path of program.getSourceFileNames()) {
        if (!isProgramFile(path)) continue;
        const own = new Set<string>();
        for (const stmt of program.getSourceFile(path)?.statements ?? []) {
          if (ast.isTypeAliasDeclaration(stmt) || ast.isInterfaceDeclaration(stmt)) own.add(stmt.name.text);
        }
        for (const item of own) {
          files.set(item, (files.get(item) ?? 0) + 1);
          if (files.get(item)! > 1) clashingNames.add(item);
        }
      }
    }
    return clashingNames.has(name);
  }

  /**
   * The id of a named record or union. It is the name, unless two types of the program share the name,
   * or the name could be taken for an id of Kiln's own types: then the declaring file is added.
   */
  function typeId(name: string, tsType: TsType): string {
    const declared = declaringFile(tsType);
    if (!declared || !isProgramFile(declared) || !(name.startsWith("Kiln") || isClashingName(name))) return name;
    return `${name}~${fileNameForPath(declared)}`;
  }

  /** Где объявлен тип другого файла проекта: цель называет его вместе с пакетом. */
  const typeOrigins = new Map<string, { name: string; file: string }>();
  function noteOrigin(id: string, name: string, tsType: TsType): void {
    const declared = declaringFile(tsType);
    if (!declared || declared === absoluteFile || !isProgramFile(declared)) return;
    typeOrigins.set(id, { name, file: fileNameForPath(declared) });
  }

  /** Ожидаемый тип выражения; в async-функции это `T | PromiseLike<T>`, а значение — `T`. */
  function contextualType(node: ast.Expression): TsType | undefined {
    const contextual = checker.getContextualType(node);
    const expected = contextual && valueExpected(checker, contextual, node);
    if (!expected?.isUnionType()) return expected;
    const like = expected.getTypes().find(member => member.getSymbol()?.name === "PromiseLike" && member.isTypeReference());
    return like ? checker.getTypeArguments(like as TypeReference)[0] : expected;
  }

  /** A type TypeScript took from an empty literal alone: `never[]` or `never[][]`. */
  function saysNothing(type: TsType): boolean {
    if (type.isUnionType()) return type.getTypes().every(saysNothing);
    if (type.flags & TypeFlags.Never) return true;
    return checker.isArrayType(type) && checker.getTypeArguments(type as TypeReference).some(saysNothing);
  }

  /**
   * The type which an empty `[]` shares with what stands beside it: the other
   * side of `??` or `||`, the other branch of `?:`, the list it is an item of, the name it is the
   * default of. TypeScript gives the literal no contextual type there, and a typed target needs one.
   */
  function neighbourType(node: ast.Expression): TsType | undefined {
    let child: ast.Node = node;
    let parent: ast.Node = node.parent;
    while (ast.isParenthesizedExpression(parent)) { child = parent; parent = parent.parent; }
    const known = (type: TsType | undefined): TsType | undefined => {
      if (!type) return undefined;
      const value = checker.getNonNullableType(type);
      const members = value.isUnionType() ? value.getTypes().filter(member => !saysNothing(member)) : [value];
      return members.length === 1 && !saysNothing(members[0]) ? members[0] : undefined;
    };
    if (ast.isBinaryExpression(parent) && (parent.operatorToken.kind === ast.SyntaxKind.QuestionQuestionToken ||
        parent.operatorToken.kind === ast.SyntaxKind.BarBarToken)) {
      const other = child === parent.right ? parent.left : parent.right;
      return known(checker.getTypeAtLocation(other)) ?? neighbourType(parent);
    }
    if (ast.isConditionalExpression(parent) && child !== parent.condition) {
      const other = child === parent.whenTrue ? parent.whenFalse : parent.whenTrue;
      return known(checker.getTypeAtLocation(other)) ?? neighbourType(parent);
    }
    if (ast.isArrayLiteralExpression(parent)) {
      const list = known(contextualType(parent)) ?? neighbourType(parent) ?? known(checker.getTypeAtLocation(parent));
      return list && checker.isArrayType(list) ? known(checker.getTypeArguments(list as TypeReference)[0]) : undefined;
    }
    if (ast.isBindingElement(parent) && parent.initializer === child) return known(checker.getTypeAtLocation(parent.name!));
    return undefined;
  }

  /** A record type as a use names it; the class of a shape takes the types of the fields as arguments. */
  function recordType(rec: LogicRecordDecl, typeArgs: LogicType[] = []): Extract<LogicType, { kind: "record" }> {
    const order = rec.shape && rec.declFieldOrder?.some((name, i) => name !== rec.fields[i].name) ? { order: rec.declFieldOrder } : {};
    return { kind: "record", id: rec.id, name: rec.name, typeArgs: rec.shape ? rec.fields.map(f => f.type) : typeArgs, fields: rec.fields, ...order };
  }

  function registerRecord(
    tsType: TsType,
    node: ast.Node,
    overrideName?: string,
    extra?: { unionId?: string; discriminantField?: string; discriminantValue?: string | number | boolean; exported?: boolean; external?: boolean },
    visiting = new Set<number>(),
  ): LogicRecordDecl {
    const props = checker.getPropertiesOfType(tsType);
    const fields: RecordField[] = [];
    for (const prop of props) {
      const propType = checker.getTypeOfSymbolAtLocation(prop, node);
      fields.push({
        name: prop.name,
        type: resolveType(propType, node, visiting),
        optional: Boolean(prop.flags & SymbolFlags.Optional),
      });
    }
    const declFieldOrder = fields.map(f => f.name);
    fields.sort((a, b) => compareText(a.name, b.name));

    const symName = overrideName ?? getSymbolName(tsType) ;
    if (symName) {
      const id = extra?.unionId ? `${extra.unionId}__${String(extra.discriminantValue)}` : typeId(symName, tsType);
      const existing = recordById.get(id);
      if (existing) return existing;
      const isExternal = extra?.external ?? (!extra?.unionId && !isDeclaredInCurrentFile(tsType));
      const decl: LogicRecordDecl = {
        id,
        name: extra?.unionId ? `${symName}` : symName,
        exported: extra?.exported ?? false,
        typeParams: [],
        fields,
        declFieldOrder,
        ...(extra?.unionId ? { unionId: extra.unionId, discriminantField: extra.discriminantField, discriminantValue: extra.discriminantValue } : {}),
        span: spanOf(node),
      };
      recordById.set(id, decl);
      if (!isExternal) records.push(decl);
      else if (!extra?.unionId) noteOrigin(id, decl.name, tsType);
      return decl;
    }

    // No declared name: the class is the shape, shared by the whole project (KILN-34). What is
    // returned describes this use; what is stored is the generic class.
    const id = shapeName(fields.map(f => f.name));
    if (!recordById.has(id)) {
      const params = fields.map((_, i) => `T${i}`);
      recordById.set(id, {
        id, name: id, shape: true, exported: true, typeParams: params.map(name => ({ name })),
        fields: fields.map((f, i) => ({ name: f.name, type: { kind: "typeParam", name: params[i] }, optional: false })),
        declFieldOrder: fields.map(f => f.name), span: spanOf(node),
      });
    }
    const used = fields.map(f => f.optional && f.type.kind !== "nullable" && f.type.kind !== "null"
      ? { ...f, type: { kind: "nullable" as const, inner: f.type } } : f);
    return { id, name: id, shape: true, exported: false, typeParams: [], fields: used, declFieldOrder, span: spanOf(node) };
  }

  /**
   * `T extends { id: string }` is a nominal bound on a native target, and a class with the same fields is not its
   * subtype. Only the constraint type itself may be the argument; anything else is an error here
   * instead of one of the native compiler. Making such classes implement an interface of the
   * constraint would change every record declaration, across modules.
   */
  function checkConstraints(params: readonly ast.TypeParameterDeclaration[] | undefined, args: readonly LogicType[], node: ast.Node): void {
    params?.forEach((param, i) => {
      const file = param.getSourceFile().fileName;
      if (!param.constraint || !args[i] || file.endsWith(".d.ts") || file.includes("/node_modules/")) return;
      const bound = unwrapNullable(resolveType(checker.getTypeFromTypeNode(param.constraint), param.constraint));
      const arg = unwrapNullable(args[i]);
      if (bound.kind !== "record" || arg.kind === "typeParam" || arg.kind === "never" || arg.kind === "unknown") return;
      if (arg.kind === "record" && arg.id === bound.id) return;
      const given = arg.kind === "record" || arg.kind === "union" ? arg.name : arg.kind;
      // One type is resolved more than once: the same place says it once.
      const place = `${node.getSourceFile().fileName}:${node.pos}:${i}:${given}`;
      if (constraintErrors.has(place)) return;
      constraintErrors.add(place);
      report("KLOG0014", node, `Construct ${given} as ${param.name.text} of a type parameter with an object constraint is not supported: on Android a class is not a subtype by its fields. Hint: drop the constraint and pass what you read as a function, (item: ${param.name.text}) => string, or use the constraint type itself for the values.`);
    });
  }

  /** An `interface` or an alias of an object with type parameters, and the arguments of this use. */
  function genericOf(tsType: TsType) {
    if (!(tsType.flags & TypeFlags.Object)) return;
    const symbol = tsType.getAliasSymbol() ?? tsType.getSymbol();
    const decl = symbol?.declarations[0]?.resolve();
    if (!symbol || !decl || !(ast.isInterfaceDeclaration(decl) || ast.isTypeAliasDeclaration(decl)) || !decl.typeParameters?.length) return;
    if (decl.getSourceFile().fileName.endsWith(".d.ts") || decl.getSourceFile().fileName.includes("/node_modules/")) return;
    const args = () => tsType.getAliasSymbol() ? tsType.getAliasTypeArguments()
      : tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
    return { symbol, decl, args };
  }

  /**
   * A use of a generic record (`Page<Movie>`). The record is registered once from its declaration,
   * with the parameters; the use names it with arguments, as a nominal generic class requires.
   */
  function genericRecord(tsType: TsType, node: ast.Node, visiting: Set<number>): LogicType | undefined {
    const generic = genericOf(tsType);
    if (!generic) return;
    const declared = checker.getDeclaredTypeOfSymbol(generic.symbol);
    if (!declared) return;
    const added = !visiting.has(declared.id);
    visiting.add(declared.id);
    const rec = registerRecord(declared, node, undefined, undefined, visiting);
    if (added && declared.id !== tsType.id) visiting.delete(declared.id);
    if (!rec.typeParams.length) rec.typeParams = lowerTypeParams(generic.decl.typeParameters);
    const typeArgs = generic.args().map(a => resolveType(a, node, visiting));
    if (declared.id !== tsType.id) checkConstraints(generic.decl.typeParameters, typeArgs, node);
    const use: LogicType = { kind: "record", id: rec.id, name: rec.name, typeArgs, fields: [] };
    return { ...use, fields: recordFields(use, rec) };
  }

  function resolveType(tsType: TsType, node: ast.Node, visiting = new Set<number>()): LogicType {
    // What an object literal becomes (KILN-34): `map(id => ({ id }))` handed to `Row[]` is `Row[]`.
    const destination = flows.of(tsType);
    if (destination) {
      const resolved = resolveType(destination, node, visiting);
      const absent = tsType.isUnionType() && tsType.getTypes().some(t => t.flags & (TypeFlags.Null | TypeFlags.Undefined));
      return absent && resolved.kind !== "nullable" ? { kind: "nullable", inner: resolved } : resolved;
    }
    const overridden = fragments?.overrideType?.(tsType, checker, inner => resolveType(inner, node, visiting));
    if (overridden) return overridden;
    if (tsType.getAliasSymbol()?.name === "KilnQueryKeyPart" && declaredByLibrary(tsType)) {
      return { kind: "queryKeyPart" };
    }
    if (tsType.isErrorType()) return { kind: "unknown" };

    if (tsType.flags & TypeFlags.Any) {
      report("KLOG0006", node, "The any type is not supported in the Kiln logic profile.");
      return { kind: "unknown" };
    }
    if (isIntBrandType(tsType)) return { kind: "int" };
    if (tsType.flags & TypeFlags.Number) return { kind: "number" };
    if (tsType.flags & TypeFlags.String) return { kind: "string" };
    if (tsType.flags & TypeFlags.Boolean) return { kind: "boolean" };
    if (tsType.flags & TypeFlags.Void) return { kind: "void" };
    if (tsType.flags & TypeFlags.Never) return { kind: "never" };
    if (tsType.flags & (TypeFlags.Null | TypeFlags.Undefined)) return { kind: "null" };
    if (tsType.flags & TypeFlags.Unknown) return { kind: "unknown" };
    if (tsType.flags & (TypeFlags.ESSymbol | TypeFlags.UniqueESSymbol)) {
      report("KLOG0018", node, "Type symbol is not supported in the Kiln logic profile: unsupported primitive.");
      return { kind: "unknown" };
    }
    if (tsType.flags & (TypeFlags.BigInt | TypeFlags.BigIntLiteral)) {
      report("KLOG0018", node, "Type bigint is not supported in the Kiln logic profile: use string for large IDs.");
      return { kind: "unknown" };
    }
    if (tsType.isTypeParameter()) {
      const sym = tsType.getSymbol();
      return { kind: "typeParam", name: sym?.name ?? "T" };
    }

    const lit = extractLiteralValue(tsType);
    if (lit !== undefined) {
      return { kind: "literal", value: lit };
    }

    if (visiting.has(tsType.id) || visiting.size > 32) {
      const symName = getSymbolName(tsType) ?? "Recursive";
      const args = genericOf(tsType)?.args().map(a => resolveType(a, node, visiting));
      return { kind: "record", id: typeId(symName, tsType), name: symName, typeArgs: args ?? [], fields: [] };
    }
    visiting.add(tsType.id);
    try {
      if (tsType.isUnionType()) {
        return resolveUnionType(tsType, node, visiting);
      }

      if (tsType.isIntersectionType()) {
        // Intersection of records or Int brand (already handled above)
        const parts = tsType.getTypes();
        if (parts.every(isObjectLikeTsType)) {
          const rec = registerRecord(tsType, node, undefined, undefined, visiting);
          return recordType(rec);
        }
        report("KLOG0018", node, "Type intersection is not supported in the Kiln logic profile.");
        return { kind: "unknown" };
      }

      if (tsType.flags & TypeFlags.Object) {
        const sym = tsType.getSymbol();
        const name = sym?.name;

        if (name === "Date" || name === "DateConstructor") {
          report("KLOG0013", node, "Date and Date.parse are not supported; use the Kiln time API.");
          return { kind: "unknown" };
        }
        if (name === "Proxy" || name === "ProxyConstructor") {
          report("KLOG0008", node, "Proxy is not supported in the Kiln logic profile.");
          return { kind: "unknown" };
        }
        if (name === "FunctionConstructor") {
          report("KLOG0009", node, "Dynamic code evaluation (Function) is not supported.");
          return { kind: "unknown" };
        }
        if (name === "RegExp" || name === "RegExpConstructor") {
          report("KLOG0014", node, "Construct RegExp is not supported in the Kiln logic profile.");
          return { kind: "unknown" };
        }
        if (name === "Window" || name === "typeof globalThis") {
          report("KLOG0014", node, "Construct globalThis is not supported in the Kiln logic profile.");
          return { kind: "unknown" };
        }
        if (name === "AbortSignal") return { kind: "abortSignal" };
        if (name === "AbortController") return { kind: "abortController" };
        if (name === "Error" && (!sym || isDefaultLibSymbol(sym))) return { kind: "error" };
        if (name === "QueryClient" && declaredByLibrary(tsType)) {
          return { kind: "record", id: "KilnQueryClient", name: "KilnQueryClient", typeArgs: [], fields: [] };
        }
        if (name && KILN_QUERY_RECORDS.has(name) && declaredByLibrary(tsType)) {
          const args = tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
          return { kind: "record", id: name, name, typeArgs: args.map(a => resolveType(a, node, visiting)), fields: [] };
        }
        if ((name === "KilnKeyEvent" || name === "KilnFetchResponse" || name === "KilnFetchHeaders") && declaredByLibrary(tsType)) {
          return { kind: "record", id: name, name, typeArgs: [], fields: [] };
        }
        if ((name === "Response" || name === "Headers") && sym && isGlobalSymbol(sym, name)) {
          const portable = name === "Response" ? "KilnFetchResponse" : "KilnFetchHeaders";
          return { kind: "record", id: portable, name: portable, typeArgs: [], fields: [] };
        }

        // `Readonly<X>` of an object is the class of `X`: there is no class of its own on a native target.
        const readonlyOf = tsType.getAliasSymbol();
        if (readonlyOf?.name === "Readonly" && isDefaultLibSymbol(readonlyOf)) {
          const [given] = tsType.getAliasTypeArguments();
          if (given && given.flags & (TypeFlags.Object | TypeFlags.Intersection)) return resolveType(given, node, visiting);
        }

        if (checker.isTupleType(tsType)) {
          const args = tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
          const elements = args.map(a => resolveType(a, node, visiting));
          // Element flags: 1 required, 2 optional, 4 rest, 8 variadic.
          const flags = tsType.isTypeReference() ? (tsType as TupleTypeReference).getTarget().elementFlags : [];
          if ((elements.length === 2 || elements.length === 3) && flags.every(f => f === 1)) {
            return { kind: "tuple", elements };
          }
          if (elements.length === 0) return { kind: "array", element: { kind: "unknown" } };
          // Any other shape behaves as a plain array only when one element type covers every slot;
          // literal slots of `as const` count as their base type.
          const widened = args.map(a => resolveType(checker.getBaseTypeOfLiteralType(a), node, visiting));
          const first = JSON.stringify(widened[0]);
          if (flags.some(f => (f & 10) !== 0) || widened.some(e => JSON.stringify(e) !== first)) {
            report("KLOG0014", node, "Construct tuple with mixed element types, optional or variadic elements is not supported (only 2 or 3 required elements may differ). Hint: use a record { … } or an array of one type.");
          }
          return { kind: "array", element: widened[0] };
        }
        if (
          checker.isArrayType(tsType) ||
          name === "Array" ||
          name === "ReadonlyArray" ||
          name === "MapIterator" ||
          name === "SetIterator" ||
          name === "ArrayIterator" ||
          name === "IterableIterator"
        ) {
          const args = tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
          const elem = args[0] ? resolveType(args[0], node, visiting) : { kind: "unknown" as const };
          return { kind: "array", element: elem };
        }
        if ((name === "Map" || name === "ReadonlyMap") && (!sym || isDefaultLibSymbol(sym))) {
          const args = tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
          const key = args[0] ? resolveType(args[0], node, visiting) : { kind: "string" as const };
          const value = args[1] ? resolveType(args[1], node, visiting) : { kind: "unknown" as const };
          return { kind: "map", key, value };
        }
        if ((name === "Set" || name === "ReadonlySet") && (!sym || isDefaultLibSymbol(sym))) {
          const args = tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
          const elem = args[0] ? resolveType(args[0], node, visiting) : { kind: "string" as const };
          return { kind: "set", element: elem };
        }
        if (name === "Promise" || name === "PromiseLike") {
          const args = tsType.isTypeReference() ? checker.getTypeArguments(tsType as TypeReference) : [];
          const val = args[0] ? resolveType(args[0], node, visiting) : { kind: "void" as const };
          return { kind: "promise", value: val };
        }

        const callSigs = tsType.getCallSignatures();
        if (callSigs.length > 0 && checker.getPropertiesOfType(tsType).length === 0) {
          const sig = callSigs[0];
          const retTs = checker.getReturnTypeOfSignature(sig);
          const ret = resolveType(retTs, node, visiting);
          const isAsync = ret.kind === "promise";
          const params = sig.getParameters().map(p => {
            const declared = p.declarations[0]?.resolve();
            // `(n = 5) => …` and `(n?: number) => …` are called without `n`: a native target passes null.
            const optional = Boolean(p.flags & SymbolFlags.Optional) || Boolean(declared &&
              ast.isParameterDeclaration(declared) && (declared.questionToken || declared.initializer));
            const type = resolveType(checker.getTypeOfSymbolAtLocation(p, node), node, visiting);
            return {
              name: p.name,
              type: optional && type.kind !== "nullable" ? { kind: "nullable" as const, inner: type } : type,
              optional,
            };
          });
          return {
            kind: "function",
            typeParams: [],
            params,
            returnType: isAsync ? ret.value : ret,
            async: isAsync,
          };
        }

        // String-indexed dictionary: Record<string, V> or { [key: string]: V }
        const indexInfos = checker.getIndexInfosOfType(tsType);
        const stringIdx = indexInfos.find(info => Boolean(info.keyType.flags & TypeFlags.String));
        if (stringIdx && checker.getPropertiesOfType(tsType).length === 0) {
          const valType = resolveType(stringIdx.valueType, node, visiting);
          return { kind: "dict", value: valType };
        }

        // Host objects in DOM declarations are opaque to the portable profile.
        const hostFile = sym?.declarations[0]?.resolve()?.getSourceFile();
        if (hostFile && program.isSourceFileDefaultLibrary(hostFile) &&
            /(?:^|[\\/])lib\.dom(?:\.[\w.]+)?\.d\.ts$/.test(hostFile.fileName)) {
          return { kind: "unknown" };
        }

        const generic = genericRecord(tsType, node, visiting);
        if (generic) return generic;

        // Record / DTO
        const rec = registerRecord(tsType, node, undefined, undefined, visiting);
        const aliasArgs = tsType.getAliasTypeArguments().map(a => resolveType(a, node, visiting));
        return recordType(rec, aliasArgs);
      }

      return { kind: "unknown" };
    } finally {
      visiting.delete(tsType.id);
    }
  }

  function isJsonType(type: LogicType, visited = new Set<string>()): boolean {
    switch (type.kind) {
      case "null": case "string": case "number": case "int": case "boolean":
      case "literal": case "literalUnion": return true;
      case "nullable": return isJsonType(type.inner, visited);
      case "dict": return isJsonType(type.value, visited);
      case "array": return isJsonType(type.element, visited);
      case "record":
      case "union": {
        if (visited.has(type.id)) return false;
        const next = new Set(visited).add(type.id);
        if (type.kind === "record") {
          return type.fields.length > 0 && type.fields.every(field => isJsonType(field.type, next));
        }
        return type.variants.every(id => {
          const record = recordById.get(id);
          return record && record.fields.every(field => isJsonType(field.type, next));
        });
      }
      default: return false;
    }
  }

  function resolveUnionType(unionTs: UnionType, node: ast.Node, visiting: Set<number>): LogicType {
    const members = unionTs.getTypes();
    let isNullable = false;
    const nonNull: TsType[] = [];
    for (const m of members) {
      if (m.flags & (TypeFlags.Null | TypeFlags.Undefined)) {
        isNullable = true;
      } else {
        nonNull.push(m);
      }
    }

    if (nonNull.length === 0) return { kind: "null" };

    // Built-in PromiseSettledResult<T> from Promise.allSettled (reason is typed `any` in TS lib)
    if (getSymbolName(unionTs) === "PromiseSettledResult" && declaredByLibrary(unionTs)) {
      const aliasArgs = unionTs.getAliasTypeArguments();
      const valType = aliasArgs[0] ? resolveType(aliasArgs[0], node, visiting) : { kind: "unknown" as const };
      const settledId = "KilnSettledResult";
      if (!unionById.has(settledId)) {
        const fulRec: LogicRecordDecl = {
          id: "KilnSettledFulfilled",
          name: "KilnSettledFulfilled",
          exported: false,
          typeParams: [],
          fields: [
            { name: "status", type: { kind: "literal", value: "fulfilled" }, optional: false },
            { name: "value", type: valType, optional: false },
          ],
          unionId: settledId,
          discriminantField: "status",
          discriminantValue: "fulfilled",
          span: spanOf(node),
        };
        const rejRec: LogicRecordDecl = {
          id: "KilnSettledRejected",
          name: "KilnSettledRejected",
          exported: false,
          typeParams: [],
          fields: [
            { name: "status", type: { kind: "literal", value: "rejected" }, optional: false },
            { name: "reason", type: { kind: "unknown" }, optional: false },
          ],
          unionId: settledId,
          discriminantField: "status",
          discriminantValue: "rejected",
          span: spanOf(node),
        };
        recordById.set(fulRec.id, fulRec);
        recordById.set(rejRec.id, rejRec);
        unionById.set(settledId, {
          id: settledId,
          name: settledId,
          exported: false,
          typeParams: [],
          discriminant: "status",
          variants: [
            { tagValue: "fulfilled", recordId: fulRec.id, recordName: fulRec.name },
            { tagValue: "rejected", recordId: rejRec.id, recordName: rejRec.name },
          ],
          span: spanOf(node),
        });
      }
      const resType: LogicType = { kind: "settledResult", value: valType };
      return isNullable ? { kind: "nullable", inner: resType } : resType;
    }

    // Built-in JsonResult<T> from jsonDecode<T>
    if (getSymbolName(unionTs) === "JsonResult" && declaredByLibrary(unionTs)) {
      const aliasArgs = unionTs.getAliasTypeArguments();
      const valType = aliasArgs[0] ? resolveType(aliasArgs[0], node, visiting) : { kind: "unknown" as const };
      const jsonResId = "KilnJsonResult";
      if (!unionById.has(jsonResId)) {
        const okRec: LogicRecordDecl = {
          id: "KilnJsonOk",
          name: "KilnJsonOk",
          exported: false,
          typeParams: [],
          fields: [
            { name: "ok", type: { kind: "literal", value: true }, optional: false },
            { name: "value", type: valType, optional: false },
          ],
          unionId: jsonResId,
          discriminantField: "ok",
          discriminantValue: true,
          span: spanOf(node),
        };
        const errRec: LogicRecordDecl = {
          id: "KilnJsonErr",
          name: "KilnJsonErr",
          exported: false,
          typeParams: [],
          fields: [
            { name: "ok", type: { kind: "literal", value: false }, optional: false },
            { name: "error", type: { kind: "string" }, optional: false },
          ],
          unionId: jsonResId,
          discriminantField: "ok",
          discriminantValue: false,
          span: spanOf(node),
        };
        recordById.set(okRec.id, okRec);
        recordById.set(errRec.id, errRec);
        unionById.set(jsonResId, {
          id: jsonResId,
          name: jsonResId,
          exported: false,
          typeParams: [],
          discriminant: "ok",
          variants: [
            { tagValue: true, recordId: okRec.id, recordName: okRec.name },
            { tagValue: false, recordId: errRec.id, recordName: errRec.name },
          ],
          span: spanOf(node),
        });
      }
      const resType: LogicType = { kind: "jsonResult", value: valType };
      return isNullable ? { kind: "nullable", inner: resType } : resType;
    }

    // Collapse `true | false` to `boolean`
    const allBoolLit = nonNull.every(m => Boolean(m.flags & TypeFlags.BooleanLiteral));
    if (allBoolLit) {
      const base: LogicType = { kind: "boolean" };
      return isNullable ? { kind: "nullable", inner: base } : base;
    }

    if (nonNull.length === 1) {
      const inner = resolveType(nonNull[0], node, visiting);
      return isNullable ? { kind: "nullable", inner } : inner;
    }

    // Check literal unions (string | string, number | number)
    const lits = nonNull.map(extractLiteralValue);
    if (lits.every((v): v is string => typeof v === "string")) {
      const base: LogicType = { kind: "literalUnion", base: "string", values: lits };
      return isNullable ? { kind: "nullable", inner: base } : base;
    }
    if (lits.every((v): v is number => typeof v === "number")) {
      const base: LogicType = { kind: "literalUnion", base: "number", values: lits };
      return isNullable ? { kind: "nullable", inner: base } : base;
    }

    // Check discriminated union of object types
    if (nonNull.every(isObjectLikeTsType)) {
      const candidateFields = checker.getPropertiesOfType(nonNull[0]).map(p => p.name);
      // Prefer "kind", "type", "tag" first if multiple candidates exist
      candidateFields.sort((a, b) => {
        const rank = (s: string) => (s === "kind" ? 0 : s === "type" ? 1 : s === "tag" ? 2 : 3);
        return rank(a) - rank(b) || compareText(a, b);
      });

      for (const fieldName of candidateFields) {
        const tagValues: (string | number | boolean)[] = [];
        const seen = new Set<string>();
        let valid = true;
        for (const branch of nonNull) {
          const prop = branch.getProperty(fieldName);
          if (!prop || (prop.flags & SymbolFlags.Optional)) {
            valid = false;
            break;
          }
          const propType = checker.getTypeOfSymbolAtLocation(prop, node);
          const litVal = extractLiteralValue(propType);
          if (litVal === undefined) {
            valid = false;
            break;
          }
          const key = `${typeof litVal}:${String(litVal)}`;
          if (seen.has(key)) {
            valid = false;
            break;
          }
          seen.add(key);
          tagValues.push(litVal);
        }
        if (valid) {
          // `Shape | null` имени не несёт: узнаём объединение по составу (включая импортированные и дженерики),
          // а не объявляем анонимного двойника `Union_1`.
          const composition = nonNull.map(m => m.id).sort((a, b) => a - b).join();
          const projectUnions = getProjectUnions();
          const ownName = getSymbolName(unionTs);
          const known = ownName ? undefined : (unionByComposition.get(composition) ?? projectUnions.byComposition.get(composition));
          const genericMatch = !ownName && !known ? matchGenericUnionAlias(nonNull, node) : undefined;
          const unionName = ownName ?? known?.name ?? genericMatch?.name ?? `Union_${unions.length + 1}`;
          const originTs = known?.tsType ?? genericMatch?.tsType ?? unionTs;
          if (!unionByComposition.has(composition) && !genericMatch) {
            unionByComposition.set(composition, { name: unionName, tsType: originTs });
          }
          const unionId = typeId(unionName, originTs);
          const isExternalUnion = !isDeclaredInCurrentFile(originTs);
          let decl = unionById.get(unionId);
          if (!decl) {
            const variants: LogicUnionDecl["variants"] = [];
            for (let i = 0; i < nonNull.length; i++) {
              const tagVal = tagValues[i];
              const suffix = String(tagVal).replace(/[^A-Za-z0-9_]/g, "_");
              const variantName = `${unionName}_${suffix}`;
              const rec = registerRecord(
                nonNull[i],
                node,
                variantName,
                { unionId, discriminantField: fieldName, discriminantValue: tagVal, external: isExternalUnion },
                visiting,
              );
              variants.push({ tagValue: tagVal, recordId: rec.id, recordName: rec.name });
            }
            decl = {
              id: unionId,
              name: unionName,
              exported: false,
              typeParams: [],
              discriminant: fieldName,
              variants,
              span: spanOf(node),
            };
            unionById.set(unionId, decl);
            if (!isExternalUnion) unions.push(decl);
            else {
              noteOrigin(unionId, unionName, originTs);
              for (const v of variants) noteOrigin(v.recordId, v.recordName, originTs);
            }
          }
          const rawAliasArgs = genericMatch ? genericMatch.typeArgs : originTs.getAliasTypeArguments();
          const aliasArgs = rawAliasArgs.map(a => resolveType(a, node, visiting));
          const uType: LogicType = {
            kind: "union",
            id: decl.id,
            name: decl.name,
            typeArgs: aliasArgs,
            discriminant: decl.discriminant,
            variants: decl.variants.map(v => v.recordId),
          };
          return isNullable ? { kind: "nullable", inner: uType } : uType;
        }
      }
    }

    report("KLOG0012", node, "Union without a discriminant is not supported: no common literal tag field.");
    return { kind: "unknown" };
  }

  function checkTypeNode(typeNode: ast.TypeNode | undefined): void {
    if (!typeNode) return;
    if (typeNode.kind === ast.SyntaxKind.AnyKeyword) {
      report("KLOG0006", typeNode, "The any type is not supported in the Kiln logic profile.");
      return;
    }
    if (ast.isTypeReferenceNode(typeNode)) {
      const nameText = typeNode.typeName.getText(source);
      if (nameText === "Date") {
        report("KLOG0013", typeNode, "Date and Date.parse are not supported; use the Kiln time API.");
      } else if (nameText === "Proxy") {
        report("KLOG0008", typeNode, "Proxy is not supported in the Kiln logic profile.");
      }
    }
    // `typeof f` of a generic function is a generic function type.
    if (typeNode.kind === ast.SyntaxKind.TypeQuery) {
      const name = (typeNode as ast.TypeQueryNode).exprName;
      if (genericFunction(checker.getSymbolAtLocation(name))) reportGenericType(typeNode);
    }
    if (ast.isFunctionTypeNode(typeNode)) {
      typeNode.parameters.forEach(checkRest);
      if (typeNode.typeParameters?.length) reportGenericType(typeNode);
    }
    typeNode.forEachChild(child => {
      if (child.kind === ast.SyntaxKind.MethodSignature && (child as ast.MethodSignatureDeclaration).typeParameters?.length) {
        reportGenericType(child);
      }
      if (ast.isTypeNode(child)) checkTypeNode(child);
      // A field of an object type and a parameter of a function type hold types of their own.
      else if (ast.isPropertySignatureDeclaration(child) || ast.isParameterDeclaration(child)) checkTypeNode(child.type);
    });
  }

  function reportGenericType(node: ast.Node): void {
    report("KLOG0014", node, "Construct generic function type is not supported: on Android a function value has no type parameters. Hint: name the concrete type, e.g. (x: string) => string, or call a declared function.");
  }

  /** `<T>(a: T) => …`: a lambda of a native target has no type parameters. */
  function genericArrow(node: ast.Expression | undefined): ast.ArrowFunction | ast.FunctionExpression | undefined {
    let value = node;
    while (value && ast.isParenthesizedExpression(value)) value = value.expression;
    return value && (ast.isArrowFunction(value) || ast.isFunctionExpression(value)) && value.typeParameters?.length
      ? value : undefined;
  }

  /** The declaration which becomes a generic `fun` of the native target: written with `function` or as `const f = <T>…`. */
  function genericFunction(tsSym: TsSymbol | undefined):
      { typeParams: readonly ast.TypeParameterDeclaration[]; local: boolean; arrow: boolean } | undefined {
    for (const handle of tsSym ? unalias(tsSym).declarations : []) {
      const decl = handle.resolve();
      if (!decl || decl.getSourceFile().fileName.endsWith(".d.ts") || decl.getSourceFile().fileName.includes("/node_modules/")) continue;
      if (ast.isFunctionDeclaration(decl) && decl.typeParameters?.length) {
        return { typeParams: [...decl.typeParameters], local: !ast.isSourceFile(decl.parent), arrow: false };
      }
      if (ast.isVariableDeclaration(decl) && ast.isVariableDeclarationList(decl.parent) && decl.parent.flags & ast.NodeFlags.Const) {
        const arrow = genericArrow(decl.initializer);
        if (arrow) return { typeParams: [...arrow.typeParameters!], local: !ast.isSourceFile(decl.parent.parent.parent), arrow: true };
      }
    }
  }

  /**
   * A generic function passed around is `::f` on a native target, which needs one concrete function type at this
   * place. Returns that type; without it the value has no native form.
   */
  function genericValueType(node: ast.Identifier, typeParams: readonly ast.TypeParameterDeclaration[]): LogicType | undefined {
    let place: ast.Expression = node;
    while (ast.isParenthesizedExpression(place.parent) || ast.isNonNullExpression(place.parent)) place = place.parent;
    const contextual = checker.getContextualType(place);
    const expected = contextual && checker.getNonNullableType(contextual);
    const signatures = expected?.getCallSignatures() ?? [];
    const declared = signatures.length === 1 ? signatures[0].declaration?.resolve() : undefined;
    const open = (declared as { typeParameters?: readonly ast.TypeParameterDeclaration[] } | undefined)?.typeParameters?.length &&
      !declared!.getSourceFile().fileName.endsWith(".d.ts");
    const args = signatures.length === 1 && !open ? signatures[0].getParameters().map(p => checker.getTypeOfSymbolAtLocation(p, place)) : undefined;
    // A native target does not infer `T` of `::f` when the slot drops the result.
    const dropped = args &&
      checker.getReturnTypeOfSignature(signatures[0]).flags & TypeFlags.Void;
    if (!args || dropped || args.some(type => type.flags & (TypeFlags.Unknown | TypeFlags.Any))) {
      report("KLOG0014", node, `Construct generic function ${node.text} used as a value is not supported: on Android a function value has no type parameters. Hint: pass x => ${node.text}(x) where the parameter type is known, or remove the type parameter.`);
      return;
    }
    // A class is not a subtype of the constraint by its fields: the same rule as for a call.
    if (typeParams.some(param => param.constraint)) {
      const signature = checker.getSignaturesOfType(checker.getTypeAtLocation(node), 0)[0];
      const own = signature?.getParameters().map(p => p.declarations[0]?.resolve()) ?? [];
      const bound: (LogicType | undefined)[] = typeParams.map(param => {
        for (let i = 0; i < own.length && i < args.length; i++) {
          let written = (own[i] as ast.ParameterDeclaration | undefined)?.type;
          let given: TsType | undefined = args[i];
          if (written && ast.isArrayTypeNode(written)) {
            written = written.elementType;
            given = checker.getTypeArguments(given as TypeReference)[0];
          }
          if (given && written && ast.isTypeReferenceNode(written) && written.typeName.getText() === param.name.text) {
            return resolveType(given, node);
          }
        }
      });
      if (typeParams.some((param, i) => param.constraint && !bound[i])) {
        report("KLOG0014", node, `Construct generic function ${node.text} with a constrained type parameter used as a value is not supported here. Hint: pass x => ${node.text}(x).`);
        return;
      }
      checkConstraints(typeParams, bound as LogicType[], node);
    }
    return resolveType(expected!, node);
  }

  /**
   * `pick<A, B>(a: A, b?: B)` called as `pick("a")`: TypeScript settles `B` by itself, a native target asks for it,
   * so the call writes its type arguments.
   */
  function unnamedByArguments(signature: ReturnType<Checker["getResolvedSignature"]>, passed: number): boolean {
    const declaration = signature.declaration?.resolve() as ast.FunctionDeclaration | undefined;
    const file = declaration?.getSourceFile().fileName;
    if (!declaration?.typeParameters?.length || file!.endsWith(".d.ts") || file!.includes("/node_modules/")) return false;
    const mentions = (node: ast.Node, name: string): boolean => ast.isIdentifier(node) ? node.text === name
      : Boolean(node.forEachChild(child => mentions(child, name) || undefined));
    const written = (from: number, to: number, name: string) => declaration.parameters.slice(from, to)
      .some(param => param.type !== undefined && mentions(param.type, name));
    return declaration.typeParameters.some(tp => !written(0, passed, tp.name.text) && written(passed, declaration.parameters.length, tp.name.text));
  }

  /** Only a declared function takes `...rest`: a function value of a native target has a fixed list. */
  function checkRest(p: ast.ParameterDeclaration): void {
    if (p.dotDotDotToken) {
      report("KLOG0014", p, "Construct rest parameter of a function value is not supported. Hint: take an array parameter, or declare a function at the top of the file.");
      restErrors.set(p, diagnostics[diagnostics.length - 1]);
    }
  }

  /** A callback of a built-in with `...rest` has its own error (KLOG0023): one mistake, one message. */
  function dropExcusedRestErrors(): void {
    for (const [param, diagnostic] of restErrors) {
      if (excusedRest.has(param)) diagnostics.splice(diagnostics.indexOf(diagnostic), 1);
    }
  }

  function lowerTypeParams(params?: readonly ast.TypeParameterDeclaration[]): TypeParam[] {
    if (!params) return [];
    return params.map(tp => {
      checkTypeNode(tp.constraint);
      return {
        name: tp.name.text,
        ...(tp.constraint ? { constraint: resolveType(checker.getTypeFromTypeNode(tp.constraint), tp.constraint) } : {}),
      };
    });
  }

  let assignedTsSymbolsCache: Set<number> | null = null;
  function getAssignedTsSymbols(): Set<number> {
    if (assignedTsSymbolsCache) return assignedTsSymbolsCache;
    const out = new Set<number>();
    const walk = (n: ast.Node): void => {
      if (ast.isIdentifier(n) && isAssignmentTarget(n)) {
        const id = checker.getSymbolAtLocation(n)?.id;
        if (id !== undefined) out.add(id);
      }
      n.forEachChild(walk);
    };
    walk(source);
    assignedTsSymbolsCache = out;
    return out;
  }

  function lowerBindingPattern(
    pattern: ast.BindingName,
    srcExpr: LogicExpr,
    mutable: boolean | "ifAssigned",
    out: LogicStmt[],
  ): void {
    if (ast.isIdentifier(pattern)) {
      const tsType = checker.getTypeAtLocation(pattern);
      let type = resolveType(tsType, pattern);
      const tsSym = checker.getSymbolAtLocation(pattern);
      if (tsSym && maybeSymbols().has(tsSym.id)) type = nullableOf(type);
      const mut = mutable === "ifAssigned"
        ? (tsSym !== undefined && getAssignedTsSymbols().has(tsSym.id))
        : mutable;
      const symbolId = declareSymbol(pattern.text, mut ? "let" : "const", mut, type, pattern, tsSym);
      out.push({
        kind: "varDecl",
        name: pattern.text,
        symbolId,
        mutable: mut,
        type,
        init: srcExpr,
        span: spanOf(pattern),
      });
      return;
    }

    // Bind source into a temporary variable if it is not already a simple identifier
    let baseExpr: LogicExpr = srcExpr;
    if (srcExpr.kind !== "ident") {
      const tmpName = freshTemp("destr");
      const tmpSym = declareSymbol(tmpName, "const", false, srcExpr.type, pattern);
      out.push({
        kind: "varDecl",
        name: tmpName,
        symbolId: tmpSym,
        mutable: false,
        type: srcExpr.type,
        init: srcExpr,
        span: spanOf(pattern),
      });
      baseExpr = { kind: "ident", name: tmpName, symbolId: tmpSym, type: srcExpr.type, span: spanOf(pattern) };
    }

    const baseType = unwrapNullable(baseExpr.type);

    if (ast.isObjectBindingPattern(pattern)) {
      const omittedNames = new Set<string>();
      for (const el of pattern.elements) {
        if (!el.name) continue;
        if (el.dotDotDotToken) {
          // Rest in object destructuring: construct a record of remaining fields
          if (baseType.kind === "record") {
            const restType = resolveType(checker.getTypeAtLocation(el.name), el.name);
            const restRec = restType.kind === "record" ? restType : null;
            const remainingFields = baseType.fields
              .filter(f => !omittedNames.has(f.name))
              .map(f => ({
                name: f.name,
                value: {
                  kind: "member" as const,
                  object: baseExpr,
                  property: f.name,
                  optional: false,
                  receiverKind: "record" as const,
                  type: f.type,
                  span: spanOf(el),
                },
              }));
            const restObj: LogicExpr = restRec
              ? {
                  kind: "objectLiteral",
                  recordId: restRec.id,
                  recordName: restRec.name,
                  typeArgs: restRec.typeArgs,
                  parts: remainingFields.map(f => ({ kind: "field" as const, ...f })),
                  type: restType,
                  span: spanOf(el),
                }
              : baseExpr;
            lowerBindingPattern(el.name, restObj, mutable, out);
          } else {
            report("KLOG0014", el, "Construct object rest destructuring on non-record is not supported.");
          }
          continue;
        }
        const propNameNode = el.propertyName ?? el.name;
        const propName = ast.isIdentifier(propNameNode)
          ? propNameNode.text
          : ast.isStringLiteral(propNameNode)
            ? literalText(propNameNode, source)
            : null;
        if (!propName) {
          report("KLOG0014", el, "Construct computed property in destructuring is not supported.");
          continue;
        }
        omittedNames.add(propName);
        // KILN-19a граница: деструктуризация встроенных приёмников — только свойства каталога.
        const destrOwner = builtinReceiverOwner(baseType);
        if (destrOwner !== null) {
          const destrId = catalogId(`${destrOwner}.${propName}`);
          const destrSpec: JsBuiltinSpec | undefined = destrId ? JS_CATALOG[destrId] : undefined;
          if (!destrSpec || destrSpec.kind !== "property") {
            const destrHint = hintFor([`${destrOwner}.${propName}`, propName]);
            let destrMsg = `Built-in ${destrOwner}.${propName} is not supported by the Kiln profile in destructuring.`;
            if (destrSpec) destrMsg += " Reference without call is not supported.";
            if (destrHint) destrMsg += ` Hint: ${destrHint}.`;
            report("KLOG0023", propNameNode, destrMsg);
            continue;
          }
        }
        const fieldInfo = baseType.kind === "record" ? baseType.fields.find(f => f.name === propName) : undefined;
        const rawFieldType: LogicType = fieldInfo
          ? fieldInfo.optional && fieldInfo.type.kind !== "nullable"
            ? { kind: "nullable", inner: fieldInfo.type }
            : fieldInfo.type
          : resolveType(checker.getTypeAtLocation(el.name), el.name);
        let propAccess: LogicExpr = {
          kind: "member",
          object: baseExpr,
          property: propName,
          optional: false,
          receiverKind: baseType.kind === "union" ? "union" : baseType.kind === "dict" ? "dict" : baseType.kind === "array" ? "array" : baseType.kind === "map" ? "map" : baseType.kind === "set" ? "set" : baseType.kind === "error" ? "error" : baseType.kind === "abortSignal" ? "abortSignal" : baseType.kind === "abortController" ? "abortController" : isStringType(baseType) ? "string" : "record",
          type: rawFieldType,
          span: spanOf(el),
        };
        if (el.initializer) {
          const objTsType = checker.getTypeAtLocation(pattern);
          const propSym = objTsType.getProperty(propName);
          const propTsType = propSym
            ? checker.getTypeOfSymbolAtLocation(propSym, el)
            : objTsType.getIndexInfos?.().find(info => Boolean(info.keyType.flags & TypeFlags.String))?.valueType ??
              checker.getTypeAtLocation(el.name);
          if (tsTypeAllowsNull(propTsType)) {
            const defText = snippetOf(el.initializer);
            report(
              "KLOG0019",
              el,
              `Default value for a nullable type is not supported in the Kiln logic profile; use ?? ${defText}.`,
            );
          }
          const defExpr = lowerExpr(el.initializer);
          const resolvedType = resolveType(checker.getTypeAtLocation(el.name), el.name);
          propAccess = {
            kind: "nullish",
            left: propAccess,
            right: defExpr,
            type: resolvedType,
            span: spanOf(el),
          };
        }
        lowerBindingPattern(el.name, propAccess, mutable, out);
      }
      return;
    }

    if (ast.isArrayBindingPattern(pattern)) {
      let idx = 0;
      for (const el of pattern.elements) {
        if (ast.isOmittedExpression(el)) {
          idx++;
          continue;
        }
        if (!el.name) {
          idx++;
          continue;
        }
        if (el.dotDotDotToken) {
          if (baseType.kind !== "array") {
            report("KLOG0014", el, "Construct rest element in tuple destructuring is not supported.");
            continue;
          }
          const sliceExpr: LogicExpr = {
            kind: "methodCall",
            object: baseExpr,
            optional: false,
            method: "slice",
            builtin: "Array.slice",
            receiverKind: "array",
            args: [{ kind: "numberLiteral", value: idx, type: { kind: "number" }, span: spanOf(el) }],
            effects: { async: false, canThrow: false, cancellable: false },
            type: baseType,
            span: spanOf(el),
          };
          lowerBindingPattern(el.name, sliceExpr, mutable, out);
          continue;
        }
        const elemType: LogicType =
          baseType.kind === "tuple"
            ? (baseType.elements[idx] ?? { kind: "unknown" })
            : baseType.kind === "array"
              ? baseType.element
              : { kind: "unknown" };
        const hasDefault = Boolean(el.initializer);
        const maybe = !hasDefault && ast.isIdentifier(el.name) && isMaybeName(el.name);
        let elemAccess: LogicExpr = {
          kind: "index",
          ...(maybe ? { safe: "value" as const } : {}),
          object: baseExpr,
          index: { kind: "numberLiteral", value: idx, type: { kind: "number" }, span: spanOf(el) },
          optional: hasDefault && baseType.kind === "array",
          type: hasDefault && baseType.kind === "array" && elemType.kind !== "nullable"
            ? { kind: "nullable", inner: elemType }
            : elemType,
          span: spanOf(el),
        };
        if (el.initializer) {
          const elemTsType =
            baseType.kind === "array"
              ? undefined
              : checker.getTypeAtLocation(el.name);
          const elemAllowsNull =
            baseType.kind === "array"
              ? elemType.kind === "nullable" || elemType.kind === "null"
              : tsTypeAllowsNull(elemTsType);
          if (elemAllowsNull) {
            const defText = snippetOf(el.initializer);
            report(
              "KLOG0019",
              el,
              `Default value for a nullable type is not supported in the Kiln logic profile; use ?? ${defText}.`,
            );
          }
          const defExpr = lowerExpr(el.initializer);
          const resolvedType = resolveType(checker.getTypeAtLocation(el.name), el.name);
          elemAccess = {
            kind: "nullish",
            left: elemAccess,
            right: defExpr,
            type: resolvedType,
            span: spanOf(el),
          };
        }
        lowerBindingPattern(el.name, elemAccess, mutable, out);
        idx++;
      }
    }
  }

  function lowerDestructuringAssignStmt(
    pattern: ast.ArrayLiteralExpression | ast.ObjectLiteralExpression,
    right: ast.Expression,
    originStmt: ast.Statement,
  ): LogicStmt {
    // JS evaluation order: evaluate the entire RHS first into a temp before any writes.
    const rhs = lowerExpr(right);
    const tmpName = freshTemp("da");
    const tmpSym = declareSymbol(tmpName, "const", false, rhs.type, originStmt);
    const out: LogicStmt[] = [{
      kind: "varDecl",
      name: tmpName,
      symbolId: tmpSym,
      mutable: false,
      type: rhs.type,
      init: rhs,
      span: spanOf(right),
    }];
    const baseExpr: LogicExpr = { kind: "ident", name: tmpName, symbolId: tmpSym, type: rhs.type, span: spanOf(right) };
    lowerAssignPattern(pattern, baseExpr, out);
    return { kind: "block", scopeId: currentScopeId, statements: out, transparent: true, span: spanOf(originStmt) };
  }

  function lowerAssignPattern(pat: ast.Expression, srcExpr: LogicExpr, out: LogicStmt[]): void {
    while (ast.isParenthesizedExpression(pat)) pat = pat.expression;
    if (ast.isBinaryExpression(pat) && pat.operatorToken.kind === ast.SyntaxKind.EqualsToken) {
      const defExpr = lowerExpr(pat.right);
      const resolvedType = resolveType(checker.getTypeAtLocation(pat.left), pat.left);
      const valWithDef: LogicExpr = { kind: "nullish", left: srcExpr, right: defExpr, type: resolvedType, span: spanOf(pat) };
      lowerAssignPattern(pat.left, valWithDef, out);
      return;
    }

    if (ast.isArrayLiteralExpression(pat)) {
      let baseExpr: LogicExpr = srcExpr;
      if (srcExpr.kind !== "ident") {
        const tmpName = freshTemp("da");
        const tmpSym = declareSymbol(tmpName, "const", false, srcExpr.type, pat);
        out.push({ kind: "varDecl", name: tmpName, symbolId: tmpSym, mutable: false, type: srcExpr.type, init: srcExpr, span: spanOf(pat) });
        baseExpr = { kind: "ident", name: tmpName, symbolId: tmpSym, type: srcExpr.type, span: spanOf(pat) };
      }
      const baseType = unwrapNullable(baseExpr.type);
      let idx = 0;
      for (const el of pat.elements) {
        if (ast.isOmittedExpression(el)) { idx++; continue; }
        if (ast.isSpreadElement(el)) {
          if (baseType.kind !== "array") {
            report("KLOG0014", el, "Construct rest element in tuple destructuring assignment is not supported. Hint: assign elements by index.");
            continue;
          }
          const sliceExpr: LogicExpr = {
            kind: "methodCall",
            object: baseExpr,
            optional: false,
            method: "slice",
            builtin: "Array.slice",
            receiverKind: "array",
            args: [{ kind: "numberLiteral", value: idx, type: { kind: "number" }, span: spanOf(el) }],
            effects: { async: false, canThrow: false, cancellable: false },
            type: baseType,
            span: spanOf(el),
          };
          lowerAssignPattern(el.expression, sliceExpr, out);
          continue;
        }
        const hasDefault = ast.isBinaryExpression(el) && el.operatorToken.kind === ast.SyntaxKind.EqualsToken;
        const elemType: LogicType =
          baseType.kind === "tuple" ? (baseType.elements[idx] ?? { kind: "unknown" })
            : baseType.kind === "array" ? baseType.element
              : { kind: "unknown" };
        if (hasDefault) {
          const elemAllowsNull = baseType.kind === "array"
            ? elemType.kind === "nullable" || elemType.kind === "null"
            : tsTypeAllowsNull(checker.getTypeAtLocation(el.left));
          if (elemAllowsNull) {
            report("KLOG0019", el, `Default value for a nullable type is not supported in the Kiln logic profile; use ?? ${snippetOf(el.right)}.`);
          }
        }
        const elemAccess: LogicExpr = {
          kind: "index",
          object: baseExpr,
          index: { kind: "numberLiteral", value: idx, type: { kind: "number" }, span: spanOf(el) },
          optional: hasDefault && baseType.kind === "array",
          type: hasDefault && baseType.kind === "array" && elemType.kind !== "nullable"
            ? { kind: "nullable", inner: elemType }
            : elemType,
          span: spanOf(el),
        };
        lowerAssignPattern(el, elemAccess, out);
        idx++;
      }
      return;
    }

    if (ast.isObjectLiteralExpression(pat)) {
      let baseExpr: LogicExpr = srcExpr;
      if (srcExpr.kind !== "ident") {
        const tmpName = freshTemp("da");
        const tmpSym = declareSymbol(tmpName, "const", false, srcExpr.type, pat);
        out.push({ kind: "varDecl", name: tmpName, symbolId: tmpSym, mutable: false, type: srcExpr.type, init: srcExpr, span: spanOf(pat) });
        baseExpr = { kind: "ident", name: tmpName, symbolId: tmpSym, type: srcExpr.type, span: spanOf(pat) };
      }
      const baseType = unwrapNullable(baseExpr.type);
      const receiverKind = baseType.kind === "union" ? "union" : baseType.kind === "dict" ? "dict"
        : baseType.kind === "array" ? "array" : baseType.kind === "map" ? "map" : baseType.kind === "set" ? "set"
          : baseType.kind === "error" ? "error" : baseType.kind === "abortSignal" ? "abortSignal"
            : baseType.kind === "abortController" ? "abortController" : isStringType(baseType) ? "string" : "record";
      for (const prop of pat.properties) {
        if (ast.isSpreadAssignment(prop)) {
          report("KLOG0014", prop, "Construct object rest in destructuring assignment is not supported. Hint: assign fields explicitly or use a const destructuring declaration.");
          continue;
        }
        if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
          const propName = prop.name.text;
          const fieldInfo = baseType.kind === "record" ? baseType.fields.find(f => f.name === propName) : undefined;
          const rawFieldType: LogicType = fieldInfo
            ? (fieldInfo.optional && fieldInfo.type.kind !== "nullable" ? { kind: "nullable", inner: fieldInfo.type } : fieldInfo.type)
            : resolveType(checker.getTypeAtLocation(prop.name), prop.name);
          let valExpr: LogicExpr = {
            kind: "member", object: baseExpr, property: propName, optional: false,
            receiverKind, type: rawFieldType, span: spanOf(prop),
          };
          if (prop.objectAssignmentInitializer) {
            const defExpr = lowerExpr(prop.objectAssignmentInitializer);
            const resolvedType = resolveType(checker.getTypeAtLocation(prop.name), prop.name);
            valExpr = { kind: "nullish", left: valExpr, right: defExpr, type: resolvedType, span: spanOf(prop) };
          }
          lowerAssignPattern(prop.name, valExpr, out);
          continue;
        }
        if (ast.isPropertyAssignment(prop)) {
          const propName = ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name) ? prop.name.text : undefined;
          if (!propName) {
            report("KLOG0014", prop, "Construct computed property in destructuring assignment is not supported. Hint: read the property with an explicit index.");
            continue;
          }
          const fieldInfo = baseType.kind === "record" ? baseType.fields.find(f => f.name === propName) : undefined;
          const rawFieldType: LogicType = fieldInfo
            ? (fieldInfo.optional && fieldInfo.type.kind !== "nullable" ? { kind: "nullable", inner: fieldInfo.type } : fieldInfo.type)
            : resolveType(checker.getTypeAtLocation(prop.initializer), prop.initializer);
          const propAccess: LogicExpr = {
            kind: "member", object: baseExpr, property: propName, optional: false,
            receiverKind, type: rawFieldType, span: spanOf(prop),
          };
          lowerAssignPattern(prop.initializer, propAccess, out);
          continue;
        }
        report("KLOG0014", prop, "Construct property in destructuring assignment is not supported.");
      }
      return;
    }

    // Leaf assignment target: identifier, array/dict element access, or property access.
    const target = lowerExpr(pat);
    checkFieldWrite(target, pat);
    const isInt = isIntType(target.type) && isIntType(srcExpr.type);
    out.push({
      kind: "expr",
      expr: { kind: "assign", op: "=", target, value: srcExpr, isIntOp: isInt, type: target.type, span: spanOf(pat) },
      span: spanOf(pat),
    });
  }

  function lowerParams(params: readonly ast.ParameterDeclaration[]): { params: LogicParam[]; preamble: LogicStmt[] } {
    const outParams: LogicParam[] = [];
    const preamble: LogicStmt[] = [];
    for (const p of params) {
      checkTypeNode(p.type);
      const isRest = Boolean(p.dotDotDotToken);
      if (!(ast.isFunctionDeclaration(p.parent) && ast.isSourceFile(p.parent.parent))) checkRest(p);
      const tsType = checker.getTypeAtLocation(p);
      const type = resolveType(tsType, p.type ?? p);
      if (p.initializer) {
        const declaredTsType = p.type ? checker.getTypeAtLocation(p.type) : tsType;
        if (tsTypeAllowsNull(declaredTsType)) {
          const defText = snippetOf(p.initializer);
          report(
            "KLOG0019",
            p,
            `Default value for a nullable type is not supported in the Kiln logic profile; use ?? ${defText}.`,
          );
        }
      }
      const defaultValue = p.initializer ? lowerExpr(p.initializer) : undefined;
      if (ast.isIdentifier(p.name)) {
        const name = p.name.text;
        const tsSym = checker.getSymbolAtLocation(p.name);
        const symbolId = declareSymbol(name, "param", false, type, p, tsSym);
        outParams.push({
          name,
          symbolId,
          type,
          optional: Boolean(p.questionToken || p.initializer),
          ...(isRest ? { rest: true } : {}),
          ...(defaultValue ? { defaultValue } : {}),
          span: spanOf(p),
        });
      } else {
        // Destructured parameter: bind to synthetic parameter and destructure in preamble
        const synthName = freshTemp("param");
        const symbolId = declareSymbol(synthName, "param", false, type, p);
        outParams.push({
          name: synthName,
          symbolId,
          type,
          optional: Boolean(p.questionToken || p.initializer),
          ...(defaultValue ? { defaultValue } : {}),
          span: spanOf(p),
        });
        const srcExpr: LogicExpr = { kind: "ident", name: synthName, symbolId, type, span: spanOf(p) };
        lowerBindingPattern(p.name, srcExpr, "ifAssigned", preamble);
      }
    }
    return { params: outParams, preamble };
  }

  function lowerBlock(block: ast.Block, kind: LogicScope["kind"] = "block"): { scopeId: number; statements: LogicStmt[] } {
    const scopeId = pushScope(kind);
    const statements: LogicStmt[] = [];
    for (const st of block.statements) {
      const lowered = lowerStmt(st);
      if (lowered) statements.push(lowered);
    }
    popScope();
    return { scopeId, statements };
  }

  // KILN-19a: условие уже получило KLOG0023 (встроенная функция вне каталога) — каскадный
  // KLOG0005 не добавляем: одна причина, одна ошибка. Проверяем узел и его поддерево.
  function hasBuiltinMiss(node: ast.Node): boolean {
    if (builtinMissNodes.has(node)) return true;
    let found = false;
    node.forEachChild(child => { if (!found) found = hasBuiltinMiss(child); });
    return found;
  }

  function checkBooleanCondition(expr: LogicExpr, node: ast.Node, context: string): void {
    if (hasBuiltinMiss(node)) return;
    if (!isBooleanType(expr.type) && expr.type.kind !== "unknown" && expr.type.kind !== "never") {
      report("KLOG0005", node, `Implicit type coercion is not supported: non-boolean condition in ${context}.`);
    }
  }

  function detectDiscriminantIfCheck(cond: ast.Expression): { symId: number; recordId: string; recordName: string; elseRecordId?: string; elseRecordName?: string } | null {
    // Handle `if (res.ok)` / `if (!res.ok)` for JsonResult<T>
    if (ast.isPropertyAccessExpression(cond) && cond.name.text === "ok" && ast.isIdentifier(cond.expression)) {
      const tsSym = checker.getSymbolAtLocation(cond.expression);
      const symId = tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined;
      if (symId !== undefined && unwrapNullable(symbols[symId].type).kind === "jsonResult") {
        return { symId, recordId: "KilnJsonOk", recordName: "KilnJsonOk", elseRecordId: "KilnJsonErr", elseRecordName: "KilnJsonErr" };
      }
    }
    if (ast.isPrefixUnaryExpression(cond) && cond.operator === ast.SyntaxKind.ExclamationToken && ast.isPropertyAccessExpression(cond.operand) && cond.operand.name.text === "ok" && ast.isIdentifier(cond.operand.expression)) {
      const tsSym = checker.getSymbolAtLocation(cond.operand.expression);
      const symId = tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined;
      if (symId !== undefined && unwrapNullable(symbols[symId].type).kind === "jsonResult") {
        return { symId, recordId: "KilnJsonErr", recordName: "KilnJsonErr", elseRecordId: "KilnJsonOk", elseRecordName: "KilnJsonOk" };
      }
    }
    if (!ast.isBinaryExpression(cond) || cond.operatorToken.kind !== ast.SyntaxKind.EqualsEqualsEqualsToken) return null;
    let propAccess: ast.PropertyAccessExpression | null = null;
    let litNode: ast.Expression | null = null;
    if (ast.isPropertyAccessExpression(cond.left)) {
      propAccess = cond.left;
      litNode = cond.right;
    } else if (ast.isPropertyAccessExpression(cond.right)) {
      propAccess = cond.right;
      litNode = cond.left;
    }
    if (!propAccess || !litNode || !ast.isIdentifier(propAccess.expression)) return null;
    const tsSym = checker.getSymbolAtLocation(propAccess.expression);
    if (!tsSym) return null;
    const symId = tsSymbolToLogicSymbol.get(tsSym.id);
    if (symId === undefined) return null;
    const sym = symbols[symId];
    const baseType = unwrapNullable(sym.type);
    const unionId =
      baseType.kind === "union" && baseType.discriminant === propAccess.name.text
        ? baseType.id
        : baseType.kind === "settledResult" && propAccess.name.text === "status"
          ? "KilnSettledResult"
          : baseType.kind === "jsonResult" && propAccess.name.text === "ok"
            ? "KilnJsonResult"
            : null;
    if (!unionId) return null;
    const unionDecl = unionById.get(unionId);
    if (!unionDecl) return null;
    let litVal: string | number | boolean | undefined;
    if (ast.isStringLiteral(litNode) || ast.isNoSubstitutionTemplateLiteral(litNode)) litVal = literalText(litNode, source);
    else if (ast.isNumericLiteral(litNode)) litVal = Number(litNode.text);
    else if (litNode.kind === ast.SyntaxKind.TrueKeyword) litVal = true;
    else if (litNode.kind === ast.SyntaxKind.FalseKeyword) litVal = false;
    if (litVal === undefined) return null;
    const variant = unionDecl.variants.find(v => v.tagValue === litVal);
    if (!variant) return null;
    const other = unionDecl.variants.length === 2 ? unionDecl.variants.find(v => v.recordId !== variant.recordId) : undefined;
    return {
      symId,
      recordId: variant.recordId,
      recordName: variant.recordName,
      ...(other ? { elseRecordId: other.recordId, elseRecordName: other.recordName } : {}),
    };
  }

  /** Every declarator of a list, in order; a list of several is a block which opens no scope. */
  function lowerDeclarations(list: ast.VariableDeclarationList, at: ast.Node): LogicStmt {
    const isConst = Boolean(list.flags & ast.NodeFlags.Const);
    const isLet = Boolean(list.flags & ast.NodeFlags.Let);
    if (!isConst && !isLet) {
      report("KLOG0014", list, "Construct var is not supported in the Kiln logic profile.");
    }
    const decls: LogicStmt[] = [];
    for (const d of list.declarations) {
      checkTypeNode(d.type);
      if (!d.initializer) {
        report("KLOG0014", d, "Construct uninitialized variable is not supported in the Kiln logic profile.");
        continue;
      }
      const generic = isConst && ast.isIdentifier(d.name) && !d.type ? genericArrow(d.initializer) : undefined;
      if (generic) {
        decls.push(localFunction(d.name as ast.Identifier, generic, d));
        continue;
      }
      const init = lowerExpr(d.initializer);
      if (!ast.isIdentifier(d.name)) {
        lowerBindingPattern(d.name, init, !isConst, decls);
        continue;
      }
      const tsType = d.type ? checker.getTypeFromTypeNode(d.type) : checker.getTypeAtLocation(d.name);
      let type = resolveType(tsType, d.type ?? d);
      if (!d.type && init.type.kind === "array" && type.kind === "tuple") {
        type = init.type;
      }
      if (!d.type && init.kind === "member" && init.narrowedRecordName) type = init.type;
      const tsSym = checker.getSymbolAtLocation(d.name);
      if (tsSym && maybeSymbols().has(tsSym.id)) type = nullableOf(type);
      const symbolId = declareSymbol(d.name.text, isConst ? "const" : "let", !isConst, type, d, tsSym);
      decls.push({
        kind: "varDecl",
        name: d.name.text,
        symbolId,
        mutable: !isConst,
        type,
        init,
        span: spanOf(d),
      });
    }
    if (decls.length === 1) return decls[0];
    return { kind: "block", scopeId: currentScopeId, statements: decls, transparent: true, span: spanOf(at) };
  }

  /** The parts of `a, b, c`: only the header of a `for` takes a list of expressions. */
  function commaParts(expr: ast.Expression): ast.Expression[] {
    let inner = expr;
    while (ast.isParenthesizedExpression(inner)) inner = inner.expression;
    return ast.isBinaryExpression(inner) && inner.operatorToken.kind === ast.SyntaxKind.CommaToken
      ? [...commaParts(inner.left), ...commaParts(inner.right)] : [expr];
  }

  /**
   * A function written in the initializer or the update keeps the variable of its own iteration in JavaScript;
   * a native loop has one variable there, and the function would see its later values.
   */
  function checkLoopHeader(list: ast.VariableDeclarationList, incrementor: ast.Expression | undefined): void {
    if (!(list.flags & ast.NodeFlags.Let)) return;
    const own = new Set<number>();
    const names = new Set<string>();
    const collect = (name: ast.Node): void => {
      if (ast.isIdentifier(name)) {
        const symbol = checker.getSymbolAtLocation(name);
        if (symbol) { own.add(symbol.id); names.add(name.text); }
      } else name.forEachChild(collect);
    };
    for (const d of list.declarations) collect(d.name);
    const reads = (node: ast.Node): boolean => {
      if (ast.isIdentifier(node)) return names.has(node.text) && own.has(checker.getSymbolAtLocation(node)?.id ?? -1);
      let found = false;
      node.forEachChild(child => { if (!found) found = reads(child); });
      return found;
    };
    const walk = (node: ast.Node): void => {
      if ((ast.isArrowFunction(node) || ast.isFunctionExpression(node)) && reads(node)) {
        report("KLOG0014", node, "Construct function in the header of a for which reads its let variable is not supported. " +
          "Hint: create it in the body of the loop.");
        return;
      }
      node.forEachChild(walk);
    };
    for (const d of list.declarations) if (d.initializer) walk(d.initializer);
    if (incrementor) walk(incrementor);
  }

  function lowerStmt(stmt: ast.Statement): LogicStmt | null {
    if (ast.isBlock(stmt)) {
      const { scopeId, statements } = lowerBlock(stmt, "block");
      return { kind: "block", scopeId, statements, span: spanOf(stmt) };
    }

    if (ast.isVariableStatement(stmt)) return lowerDeclarations(stmt.declarationList, stmt);

    if (ast.isExpressionStatement(stmt)) {
      let unwrapped: ast.Expression = stmt.expression;
      while (ast.isParenthesizedExpression(unwrapped)) unwrapped = unwrapped.expression;
      if (ast.isBinaryExpression(unwrapped) && unwrapped.operatorToken.kind === ast.SyntaxKind.EqualsToken &&
          (ast.isArrayLiteralExpression(unwrapped.left) || ast.isObjectLiteralExpression(unwrapped.left))) {
        return lowerDestructuringAssignStmt(unwrapped.left, unwrapped.right, stmt);
      }
      const lowered = lowerExpr(stmt.expression);
      return { kind: "expr", expr: lowered, span: spanOf(stmt) };
    }

    if (ast.isReturnStatement(stmt)) {
      if (inFinallyDepth > 0) {
        report("KLOG0017", stmt, "Return inside finally is not supported.");
      }
      let value = stmt.expression ? lowerExpr(stmt.expression) : undefined;
      // JS возвращает из async-функции значение промиса, а не сам промис.
      if (value?.type.kind === "promise" && returnsFromAsync(stmt)) {
        if (value.kind !== "await" && insideTry(stmt)) {
          report("KLOG0017", stmt, "Returning a promise inside try is not supported; write return await.");
        }
        value = settled(value);
      }
      return { kind: "return", ...(value ? { value } : {}), span: spanOf(stmt) };
    }

    if (ast.isIfStatement(stmt)) {
      const condition = lowerExpr(stmt.expression);
      checkBooleanCondition(condition, stmt.expression, "if");
      const narrowed = detectDiscriminantIfCheck(stmt.expression);
      let thenBranch: LogicStmt;
      if (narrowed) {
        const prev = narrowedSymbols.get(narrowed.symId);
        narrowedSymbols.set(narrowed.symId, { recordId: narrowed.recordId, recordName: narrowed.recordName });
        thenBranch = lowerStmt(stmt.thenStatement) ?? { kind: "block", scopeId: currentScopeId, statements: [], span: spanOf(stmt.thenStatement) };
        if (prev) narrowedSymbols.set(narrowed.symId, prev);
        else narrowedSymbols.delete(narrowed.symId);
      } else {
        thenBranch = lowerStmt(stmt.thenStatement) ?? { kind: "block", scopeId: currentScopeId, statements: [], span: spanOf(stmt.thenStatement) };
      }
      let elseBranch: LogicStmt | undefined;
      if (stmt.elseStatement) {
        if (narrowed?.elseRecordId && narrowed.elseRecordName) {
          const prev = narrowedSymbols.get(narrowed.symId);
          narrowedSymbols.set(narrowed.symId, { recordId: narrowed.elseRecordId, recordName: narrowed.elseRecordName });
          elseBranch = lowerStmt(stmt.elseStatement) ?? undefined;
          if (prev) narrowedSymbols.set(narrowed.symId, prev);
          else narrowedSymbols.delete(narrowed.symId);
        } else {
          elseBranch = lowerStmt(stmt.elseStatement) ?? undefined;
        }
      }
      return { kind: "if", condition, thenBranch, ...(elseBranch ? { elseBranch } : {}), span: spanOf(stmt) };
    }

    if (ast.isSwitchStatement(stmt)) {
      const discExpr = lowerExpr(stmt.expression);
      let unionSwitch: Extract<LogicStmt, { kind: "switch" }>["unionSwitch"];
      let switchTargetSymId: number | undefined;

      if (ast.isPropertyAccessExpression(stmt.expression)) {
        const objExpr = lowerExpr(stmt.expression.expression);
        const baseObjType = unwrapNullable(objExpr.type);
        if (baseObjType.kind === "union" && baseObjType.discriminant === stmt.expression.name.text) {
          unionSwitch = {
            targetExpr: objExpr,
            unionId: baseObjType.id,
            unionName: baseObjType.name,
            discriminantField: baseObjType.discriminant,
          };
          if (ast.isIdentifier(stmt.expression.expression)) {
            const tsSym = checker.getSymbolAtLocation(stmt.expression.expression);
            if (tsSym) switchTargetSymId = tsSymbolToLogicSymbol.get(tsSym.id);
          }
        } else if (baseObjType.kind === "settledResult" && stmt.expression.name.text === "status") {
          unionSwitch = {
            targetExpr: objExpr,
            unionId: "KilnSettledResult",
            unionName: "KilnSettledResult",
            discriminantField: "status",
          };
          if (ast.isIdentifier(stmt.expression.expression)) {
            const tsSym = checker.getSymbolAtLocation(stmt.expression.expression);
            if (tsSym) switchTargetSymId = tsSymbolToLogicSymbol.get(tsSym.id);
          }
        } else if (baseObjType.kind === "jsonResult" && stmt.expression.name.text === "ok") {
          unionSwitch = {
            targetExpr: objExpr,
            unionId: "KilnJsonResult",
            unionName: "KilnJsonResult",
            discriminantField: "ok",
          };
          if (ast.isIdentifier(stmt.expression.expression)) {
            const tsSym = checker.getSymbolAtLocation(stmt.expression.expression);
            if (tsSym) switchTargetSymId = tsSymbolToLogicSymbol.get(tsSym.id);
          }
        }
      }

      const unionDecl = unionSwitch ? unionById.get(unionSwitch.unionId) : undefined;
      const discBaseType = unwrapNullable(discExpr.type);
      const literalUnion = !unionDecl && discBaseType.kind === "literalUnion" ? discBaseType : undefined;
      const coveredVariants = new Set<string>();
      const coveredLiterals = new Set<string>();
      let hasDefault = false;
      const cases: Extract<LogicStmt, { kind: "switch" }>["cases"] = [];

      const clauses = stmt.caseBlock.clauses;
      for (let ci = 0; ci < clauses.length; ci++) {
        const clause = clauses[ci];
        if (ast.isDefaultClause(clause)) {
          hasDefault = true;
          const stmts = clause.statements.map(s => lowerStmt(s)).filter((s): s is LogicStmt => s !== null);
          cases.push({ test: null, statements: stmts, span: spanOf(clause) });
        } else {
          const testExpr = lowerExpr(clause.expression);
          let variantRecordId: string | undefined;
          let variantRecordName: string | undefined;
          const litVal =
            testExpr.kind === "stringLiteral"
              ? testExpr.value
              : testExpr.kind === "numberLiteral"
                ? testExpr.value
                : testExpr.kind === "booleanLiteral"
                  ? testExpr.value
                  : undefined;
          if (unionDecl && litVal !== undefined) {
            const variant = unionDecl.variants.find(v => v.tagValue === litVal);
            if (variant) {
              variantRecordId = variant.recordId;
              variantRecordName = variant.recordName;
              coveredVariants.add(variant.recordId);
            }
          }
          if (literalUnion && litVal !== undefined) {
            coveredLiterals.add(`${typeof litVal}:${String(litVal)}`);
          }
          const prev = switchTargetSymId !== undefined ? narrowedSymbols.get(switchTargetSymId) : undefined;
          // A body shared with another `case` or with `default` is not of one variant.
          let first = ci;
          while (first > 0 && clauses[first - 1].statements.length === 0) first--;
          const shared = first < ci || clause.statements.length === 0 && ci < clauses.length - 1;
          if (switchTargetSymId !== undefined && variantRecordId && variantRecordName && !shared) {
            narrowedSymbols.set(switchTargetSymId, { recordId: variantRecordId, recordName: variantRecordName });
          }
          const stmts = clause.statements.map(s => lowerStmt(s)).filter((s): s is LogicStmt => s !== null);
          if (switchTargetSymId !== undefined) {
            if (prev) narrowedSymbols.set(switchTargetSymId, prev);
            else narrowedSymbols.delete(switchTargetSymId);
          }
          // Reject non-empty fallthrough (except on last clause)
          if (stmts.length > 0 && ci < clauses.length - 1) {
            const blockTerminates = (list: readonly LogicStmt[]): boolean => list.some(stmtTerminates);
            const stmtTerminates = (s: LogicStmt): boolean => {
              if (s.kind === "break" || s.kind === "return" || s.kind === "throw" || s.kind === "continue") return true;
              if (s.kind === "block") return blockTerminates(s.statements);
              if (s.kind === "if" && s.elseBranch) return stmtTerminates(s.thenBranch) && stmtTerminates(s.elseBranch);
              if (s.kind === "try") {
                if (s.finallyBlock && blockTerminates(s.finallyBlock)) return true;
                if (s.catchClause) return blockTerminates(s.tryBlock) && blockTerminates(s.catchClause.body);
                return blockTerminates(s.tryBlock);
              }
              return false;
            };
            if (!blockTerminates(stmts)) {
              report("KLOG0014", clause, "Construct switch case fallthrough is not supported in the Kiln logic profile.");
            }
          }
          cases.push({
            test: testExpr,
            ...(variantRecordId ? { variantRecordId, variantRecordName } : {}),
            statements: stmts,
            span: spanOf(clause),
          });
        }
      }

      const exhaustive = unionDecl
        ? hasDefault || unionDecl.variants.every(v => coveredVariants.has(v.recordId))
        : literalUnion
          ? hasDefault || literalUnion.values.every(v => coveredLiterals.has(`${typeof v}:${String(v)}`))
          : hasDefault;
      if (unionDecl && !exhaustive) {
        report("KLOG0016", stmt, `Switch over union ${unionDecl.name} is not exhaustive.`);
      } else if (literalUnion && !exhaustive) {
        report("KLOG0016", stmt, `Switch over union ${literalUnion.values.map(v => JSON.stringify(v)).join(" | ")} is not exhaustive.`);
      }

      return {
        kind: "switch",
        discriminant: discExpr,
        ...(unionSwitch ? { unionSwitch } : {}),
        cases,
        exhaustive,
        span: spanOf(stmt),
      };
    }

    if (ast.isWhileStatement(stmt)) {
      const scopeId = pushScope("loop");
      const condition = lowerExpr(stmt.expression);
      checkBooleanCondition(condition, stmt.expression, "while");
      const body = lowerStmt(stmt.statement) ?? { kind: "block", scopeId, statements: [], span: spanOf(stmt.statement) };
      popScope();
      return { kind: "while", condition, body, scopeId, span: spanOf(stmt) };
    }

    if (ast.isForStatement(stmt)) {
      const scopeId = pushScope("loop");
      let init: LogicStmt | undefined;
      if (stmt.initializer) {
        if (ast.isVariableDeclarationList(stmt.initializer)) {
          checkLoopHeader(stmt.initializer, stmt.incrementor);
          init = lowerDeclarations(stmt.initializer, stmt.initializer);
        } else {
          const statements = commaParts(stmt.initializer).map((part): LogicStmt => ({ kind: "expr", expr: lowerExpr(part), span: spanOf(part) }));
          init = statements.length === 1 ? statements[0]
            : { kind: "block", scopeId, statements, transparent: true, span: spanOf(stmt.initializer) };
        }
      }
      const condition = stmt.condition ? lowerExpr(stmt.condition) : undefined;
      if (condition && stmt.condition) checkBooleanCondition(condition, stmt.condition, "for");
      const update = stmt.incrementor ? commaParts(stmt.incrementor).map(lowerExpr) : undefined;
      const body = lowerStmt(stmt.statement) ?? { kind: "block", scopeId, statements: [], span: spanOf(stmt.statement) };
      popScope();
      return {
        kind: "for",
        ...(init ? { init } : {}),
        ...(condition ? { condition } : {}),
        ...(update ? { update } : {}),
        body,
        scopeId,
        span: spanOf(stmt),
      };
    }

    if (ast.isForOfStatement(stmt)) {
      const scopeId = pushScope("loop");
      const iterable = lowerExpr(stmt.expression);
      const iterType = unwrapNullable(iterable.type);
      const iterableKind: "array" | "set" | "map" =
        iterType.kind === "map" ? "map" : iterType.kind === "set" ? "set" : "array";

      let binding: Extract<LogicStmt, { kind: "forOf" }>["binding"];
      const preamble: LogicStmt[] = [];
      if (ast.isVariableDeclarationList(stmt.initializer)) {
        const isConst = Boolean(stmt.initializer.flags & ast.NodeFlags.Const);
        const isLet = Boolean(stmt.initializer.flags & ast.NodeFlags.Let);
        if (!isConst && !isLet) {
          report("KLOG0014", stmt.initializer, "Construct var is not supported in the Kiln logic profile.");
        }
        const d = stmt.initializer.declarations[0];
        const elemType: LogicType =
          iterType.kind === "array"
            ? iterType.element
            : iterType.kind === "set"
              ? iterType.element
              : iterType.kind === "map"
                ? { kind: "tuple", elements: [iterType.key, iterType.value] }
                : { kind: "unknown" as const };
        if (d && ast.isIdentifier(d.name)) {
          const tsSym = checker.getSymbolAtLocation(d.name);
          const symbolId = declareSymbol(d.name.text, isLet ? "let" : "const", isLet, elemType, d, tsSym);
          binding = { kind: "ident", name: d.name.text, symbolId, mutable: isLet, type: elemType };
        } else if (d && ast.isArrayBindingPattern(d.name) && d.name.elements.length === 2 && iterType.kind === "map" &&
          ast.isBindingElement(d.name.elements[0]) && !d.name.elements[0].initializer && d.name.elements[0].name && ast.isIdentifier(d.name.elements[0].name) &&
          ast.isBindingElement(d.name.elements[1]) && !d.name.elements[1].initializer && d.name.elements[1].name && ast.isIdentifier(d.name.elements[1].name)) {
          const n0 = d.name.elements[0].name;
          const n1 = d.name.elements[1].name;
          const s0 = declareSymbol(n0.text, isLet ? "let" : "const", isLet, iterType.key, n0, checker.getSymbolAtLocation(n0));
          const s1 = declareSymbol(n1.text, isLet ? "let" : "const", isLet, iterType.value, n1, checker.getSymbolAtLocation(n1));
          binding = {
            kind: "tuple2",
            ...(isLet ? { mutable: true } : {}),
            first: { name: n0.text, symbolId: s0, type: iterType.key },
            second: { name: n1.text, symbolId: s1, type: iterType.value },
          };
        } else if (d && (ast.isObjectBindingPattern(d.name) || ast.isArrayBindingPattern(d.name))) {
          const tmpName = freshTemp("item");
          const tmpSym = declareSymbol(tmpName, "const", false, elemType, d);
          binding = { kind: "ident", name: tmpName, symbolId: tmpSym, type: elemType };
          const srcExpr: LogicExpr = { kind: "ident", name: tmpName, symbolId: tmpSym, type: elemType, span: spanOf(d) };
          lowerBindingPattern(d.name, srcExpr, isLet, preamble);
        } else {
          report("KLOG0014", stmt.initializer, "Construct for-of binding is not supported in the Kiln logic profile.");
          binding = { kind: "ident", name: "_item", symbolId: -1, type: { kind: "unknown" } };
        }
      } else {
        report("KLOG0014", stmt.initializer, "Construct for-of initializer is not supported in the Kiln logic profile.");
        binding = { kind: "ident", name: "_item", symbolId: -1, type: { kind: "unknown" } };
      }

      const rawBody = lowerStmt(stmt.statement) ?? { kind: "block", scopeId, statements: [], span: spanOf(stmt.statement) };
      const body: LogicStmt =
        preamble.length > 0
          ? {
              kind: "block",
              scopeId,
              statements: [...preamble, ...(rawBody.kind === "block" ? rawBody.statements : [rawBody])],
              span: rawBody.span,
            }
          : rawBody;
      popScope();
      return { kind: "forOf", binding, iterable, iterableKind, body, scopeId, span: spanOf(stmt) };
    }

    if (ast.isForInStatement(stmt)) {
      report("KLOG0014", stmt, "Construct for..in is not supported in the Kiln logic profile.");
      return null;
    }

    if (ast.isTryStatement(stmt)) {
      const tryBlock = lowerBlock(stmt.tryBlock, "block").statements;
      let catchClause: Extract<LogicStmt, { kind: "try" }>["catchClause"];
      if (stmt.catchClause) {
        const scopeId = pushScope("catch");
        let paramName: string | undefined;
        let paramSymbolId: number | undefined;
        const vd = stmt.catchClause.variableDeclaration;
        if (vd && ast.isIdentifier(vd.name)) {
          paramName = vd.name.text;
          const tsSym = checker.getSymbolAtLocation(vd.name);
          paramSymbolId = declareSymbol(paramName, "catch", false, { kind: "unknown" }, vd, tsSym);
        }
        const body = stmt.catchClause.block.statements.map(s => lowerStmt(s)).filter((s): s is LogicStmt => s !== null);
        popScope();
        catchClause = {
          ...(paramName ? { paramName, paramSymbolId } : {}),
          scopeId,
          body,
          span: spanOf(stmt.catchClause),
        };
      }
      let finallyBlock: LogicStmt[] | undefined;
      if (stmt.finallyBlock) {
        inFinallyDepth++;
        finallyBlock = lowerBlock(stmt.finallyBlock, "block").statements;
        inFinallyDepth--;
      }
      return {
        kind: "try",
        tryBlock,
        ...(catchClause ? { catchClause } : {}),
        ...(finallyBlock ? { finallyBlock } : {}),
        span: spanOf(stmt),
      };
    }

    if (ast.isThrowStatement(stmt)) {
      return { kind: "throw", value: lowerExpr(stmt.expression), span: spanOf(stmt) };
    }

    if (ast.isLabeledStatement(stmt)) {
      const inner = lowerStmt(stmt.statement);
      if (inner && (inner.kind === "for" || inner.kind === "forOf" || inner.kind === "while" || inner.kind === "switch")) {
        return { ...inner, label: stmt.label.text };
      }
      report("KLOG0014", stmt, "Construct labeled non-loop statement is not supported in the Kiln logic profile.");
      return inner;
    }

    if (ast.isBreakStatement(stmt)) {
      return { kind: "break", ...(stmt.label ? { label: stmt.label.text } : {}), span: spanOf(stmt) };
    }

    if (ast.isContinueStatement(stmt)) {
      return { kind: "continue", ...(stmt.label ? { label: stmt.label.text } : {}), span: spanOf(stmt) };
    }

    if (ast.isEmptyStatement(stmt)) {
      return null;
    }

    if (ast.isClassDeclaration(stmt)) {
      report("KLOG0001", stmt, "Classes and inheritance are not supported in the Kiln logic profile.");
      return null;
    }

    if (ast.isWithStatement(stmt)) {
      report("KLOG0014", stmt, "Construct with is not supported in the Kiln logic profile.");
      return null;
    }

    if (ast.isFunctionDeclaration(stmt)) {
      // Nested function declaration → lower as local const arrowFn
      if (!stmt.name || !stmt.body) return null;
      return localFunction(stmt.name, stmt, stmt);
    }

    report("KLOG0014", stmt, `Construct ${ast.SyntaxKind[stmt.kind]} is not supported in the Kiln logic profile.`);
    return null;
  }

  type FunctionNode = ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression;

  /** Parameters, result and body of a function which a native target declares with `fun` (or a local value of it). */
  function functionParts(node: FunctionNode, declaration: ast.Node) {
    const scopeId = pushScope("function");
    const { params, preamble } = lowerParams(node.parameters);
    const sig = checker.getSignaturesOfType(checker.getTypeAtLocation(node), 0)[0];
    const retTs = sig ? checker.getReturnTypeOfSignature(sig) : checker.getVoidType();
    const rawRet = resolveType(retTs, declaration);
    const isAsync = promises(node, rawRet);
    const returnType = isAsync && rawRet.kind === "promise" ? rawRet.value : rawRet;
    const hasAbortParam = isAsync && params.some(p => unwrapNullable(p.type).kind === "abortSignal");
    if (hasAbortParam) abortScopeDepth++;
    let body: LogicStmt[];
    if (ast.isBlock(node.body!)) {
      body = [...preamble, ...node.body.statements.map(s => lowerStmt(s)).filter((s): s is LogicStmt => s !== null)];
    } else {
      const lowered = lowerExpr(node.body!);
      const value = isAsync ? settled(lowered) : lowered;
      body = [...preamble, returnType.kind === "void" ? { kind: "expr", expr: value, span: value.span }
        : { kind: "return", value, span: value.span }];
    }
    if (hasAbortParam) abortScopeDepth--;
    popScope();
    return { params, returnType, isAsync, scopeId, body, effects: computeEffects(isAsync, params, body) };
  }

  function localFunction(name: ast.Identifier, node: FunctionNode, declaration: ast.Node): LogicStmt {
    const generic = lowerTypeParams(node.typeParameters);
    const { params, returnType, isAsync, scopeId, body, effects } = functionParts(node, declaration);
    const type: LogicType = {
      kind: "function",
      typeParams: [],
      // As in a function type: a parameter which may be left out is passed `null` by a native target.
      params: params.map(p => {
        const optional = p.optional || p.defaultValue !== undefined;
        return { name: p.name, type: optional && p.type.kind !== "nullable" ? { kind: "nullable" as const, inner: p.type } : p.type, optional };
      }),
      returnType,
      async: isAsync,
    };
    const tsSym = checker.getSymbolAtLocation(name);
    const symbolId = declareSymbol(name.text, "const", false, type, declaration, tsSym);
    // A local `fun` sees itself, but not a name written below it: nothing declares it ahead.
    if (generic.length && forwardSymbols.includes(symbolId)) {
      forwardSymbols.splice(forwardSymbols.indexOf(symbolId), 1);
      const place = blockDeclaration(declaration);
      const early = place && !hoistedSymbols.includes(symbolId) && tsSym && place.block.statements
        .slice(0, place.block.statements.indexOf(place.statement)).some(other => namesSymbol(checker, other, tsSym.name, tsSym.id));
      if (early) report("KLOG0014", name, `Construct generic function ${name.text} used above its declaration is not supported inside a function. Hint: declare it above, or at the top of the file.`);
    }
    return {
      kind: "varDecl",
      name: name.text,
      symbolId,
      mutable: false,
      type,
      ...(generic.length ? { generic } : {}),
      ...(ast.isFunctionDeclaration(node) ? { declared: true as const } : {}),
      init: { kind: "arrowFn", params, returnType, effects, scopeId, body: { kind: "block", statements: body }, type, span: spanOf(declaration) },
      span: spanOf(declaration),
    };
  }

  /** Тело своего хука: операторы установки, как у компонента; хуки Kiln в нём разрешены. */
  function lowerHookBody(node: ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression, body: ast.ConciseBody):
      { statements: LogicStmt[]; flags: { timers?: true; cleanup?: true; window?: true } } {
    const hooks = fragments!.hooks!;
    const depth = topLevelFnDepth;
    topLevelFnDepth = 0;
    const outer = insideHook;
    insideHook = true;
    hooks.enter(node);
    let statements: LogicStmt[];
    try {
      statements = ast.isBlock(body)
        ? body.statements.flatMap(s => hooks.statement(s, fragmentContext) ?? [lowerStmt(s)].filter((s): s is LogicStmt => s !== null))
        : [{ kind: "return", value: lowerExpr(body), span: spanOf(body) }];
    } finally {
      topLevelFnDepth = depth;
      insideHook = outer;
    }
    statements = hooks.finish(statements);
    const left = hooks.leave(node);
    return { statements, flags: { ...(left.timers ? { timers: true as const } : {}), ...(left.cleanup ? { cleanup: true as const } : {}),
      ...(left.window ? { window: true as const } : {}) } };
  }

  /** `const useX = () => …` — та же функция, что и объявление. */
  function lowerHookArrow(name: ast.Identifier, node: ast.ArrowFunction | ast.FunctionExpression, exported: boolean,
      declaration: ast.VariableDeclaration): void {
    const typeParams = lowerTypeParams(node.typeParameters);
    checkTypeNode(node.type);
    const fnScope = pushScope("function");
    const { params, preamble } = lowerParams(node.parameters);
    const sig = checker.getSignaturesOfType(checker.getTypeAtLocation(node), 0)[0];
    const returnType = resolveType(sig ? checker.getReturnTypeOfSignature(sig) : checker.getVoidType(), declaration);
    const lowered = lowerHookBody(node, node.body);
    popScope();
    const body = [...preamble, ...lowered.statements];
    const tsSym = checker.getSymbolAtLocation(name);
    const symbolId = (tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined) ?? declareSymbol(name.text, "function", false,
      { kind: "function", typeParams: [], params: params.map(p => ({ name: p.name, type: p.type, optional: p.optional })),
        returnType, async: false }, declaration, tsSym);
    functions.push({
      name: name.text, symbolId, exported, typeParams, params, returnType, effects: computeEffects(false, params, body),
      scopeId: fnScope, body, span: spanOf(declaration), composable: true, ...lowered.flags,
    });
  }

  /**
   * Оператор верхнего уровня (.ts и .tsx). Разбор исчерпывающий: всё, что не понижено
   * и не является типом или компонентом, — ошибка с позицией.
   */
  function lowerTopLevel(stmt: ast.Statement, tsx?: {
    isComponentName: (name: ast.Node) => boolean;
    isComponentValue: (node: ast.Expression) => boolean;
    bodyHasJsx: (node: ast.Node) => boolean;
  }): void {
    if (stmt.kind === ast.SyntaxKind.EmptyStatement) return;

    if (ast.isClassDeclaration(stmt)) {
      report("KLOG0001", stmt, "Classes and inheritance are not supported in the Kiln logic profile.");
      return;
    }

    if (ast.isEnumDeclaration(stmt)) {
      report("KLOG0014", stmt, "Construct enum is not supported in the Kiln logic profile. Use a union of string literals.");
      return;
    }

    if (ast.isFunctionDeclaration(stmt)) {
      if (!stmt.body) return; // перегрузка — только тип
      if (tsx && (tsx.bodyHasJsx(stmt.body) || (stmt.name && tsx.isComponentName(stmt.name)))) return;
      if (!stmt.name) {
        report("KLOG0014", stmt, `Construct anonymous function is not supported at module top level. ${TOP_LEVEL_HINT}`);
        return;
      }
      const isExported = Boolean(stmt.modifiers?.some(m => m.kind === ast.SyntaxKind.ExportKeyword));
      const typeParams = lowerTypeParams(stmt.typeParameters);
      checkTypeNode(stmt.type);
      const fnScope = pushScope("function");
      const { params, preamble } = lowerParams(stmt.parameters);
      const sig = checker.getSignaturesOfType(checker.getTypeAtLocation(stmt), 0)[0];
      const retTs = sig ? checker.getReturnTypeOfSignature(sig) : checker.getVoidType();
      const rawRet = resolveType(retTs, stmt);
      const isAsync = promises(stmt, rawRet);
      const returnType = isAsync && rawRet.kind === "promise" ? rawRet.value : rawRet;
      const hasAbortParam = isAsync && params.some(p => unwrapNullable(p.type).kind === "abortSignal");
      if (hasAbortParam) abortScopeDepth++;
      const hook = fragments?.hooks?.is(stmt);
      const lowered = hook ? lowerHookBody(stmt, stmt.body) : undefined;
      const body = [...preamble, ...(lowered?.statements
        ?? stmt.body.statements.map(s => lowerStmt(s)).filter((s): s is LogicStmt => s !== null))];
      if (hasAbortParam) abortScopeDepth--;
      popScope();

      const effects = computeEffects(isAsync, params, body);
      const tsSym = checker.getSymbolAtLocation(stmt.name);
      const symbolId = (tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined) ?? -1;

      functions.push({
        name: stmt.name.text,
        symbolId,
        exported: isExported,
        typeParams,
        params,
        returnType,
        effects,
        scopeId: fnScope,
        body,
        span: spanOf(stmt),
        ...(lowered ? { composable: true, ...lowered.flags } : {}),
      });
      return;
    }

    if (ast.isVariableStatement(stmt)) {
      const isExported = Boolean(stmt.modifiers?.some(m => m.kind === ast.SyntaxKind.ExportKeyword));
      const list = stmt.declarationList;
      const isConst = Boolean(list.flags & ast.NodeFlags.Const);
      const isLet = Boolean(list.flags & ast.NodeFlags.Let);
      if (!isConst && !isLet) {
        report("KLOG0014", list, "Construct var is not supported in the Kiln logic profile.");
      }
      for (const d of list.declarations) {
        if (tsx && ast.isIdentifier(d.name) && (tsx.isComponentName(d.name) || (d.initializer && tsx.isComponentValue(d.initializer)))) continue;
        checkTypeNode(d.type);
        let value = d.initializer;
        while (value && ast.isParenthesizedExpression(value)) value = value.expression;
        if (value && ast.isIdentifier(d.name) && (ast.isArrowFunction(value) || ast.isFunctionExpression(value)) &&
            fragments?.hooks?.is(value)) {
          lowerHookArrow(d.name, value, isExported, d);
          continue;
        }
        const generic = isConst && ast.isIdentifier(d.name) && !d.type ? genericArrow(d.initializer) : undefined;
        if (generic) {
          const typeParams = lowerTypeParams(generic.typeParameters);
          const { params, returnType, scopeId, body, effects } = functionParts(generic, d);
          const tsSym = checker.getSymbolAtLocation(d.name);
          functions.push({
            name: (d.name as ast.Identifier).text, symbolId: (tsSym && tsSymbolToLogicSymbol.get(tsSym.id)) ?? -1,
            exported: isExported, typeParams, params, returnType, effects, scopeId, body, span: spanOf(d),
          });
          continue;
        }
        if (!ast.isIdentifier(d.name)) {
          if (!d.initializer) continue; // ошибка TS
          // Деструктуризация: каждое имя (и временная переменная) — переменная модуля.
          const decls: LogicStmt[] = [];
          lowerBindingPattern(d.name, lowerExpr(d.initializer), !isConst, decls);
          for (const decl of decls) {
            if (decl.kind !== "varDecl") continue;
            const exported = isExported && !decl.name.startsWith("__kiln_");
            vars.push({ name: decl.name, symbolId: decl.symbolId, exported, mutable: decl.mutable, type: decl.type, init: decl.init, span: decl.span });
          }
          continue;
        }
        const init = d.initializer ? lowerExpr(d.initializer) : undefined;
        const tsType = d.type ? checker.getTypeFromTypeNode(d.type) : checker.getTypeAtLocation(d.name);
        let type = resolveType(tsType, d.type ?? d);
        if (!d.type && init?.type.kind === "array" && type.kind === "tuple") type = init.type;
        if (!init && type.kind !== "nullable" && type.kind !== "null") {
          report("KLOG0014", d, "Construct uninitialized variable of a non-nullable type is not supported at module top level. Give it a value or add `| undefined` to the type.");
          continue;
        }
        const tsSym = checker.getSymbolAtLocation(d.name);
        const symbolId = declareSymbol(d.name.text, isConst ? "const" : "let", !isConst, type, d, tsSym);
        vars.push({
          name: d.name.text,
          symbolId,
          exported: isExported,
          mutable: !isConst,
          type,
          init: init ?? { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(d) },
          span: spanOf(d),
        });
      }
      return;
    }

    if (ast.isExportDeclaration(stmt)) {
      let specifier: string | undefined;
      let resolvedFile: string | null = null;
      if (stmt.moduleSpecifier && ast.isStringLiteral(stmt.moduleSpecifier)) {
        specifier = stmt.moduleSpecifier.text;
        const resolved = program.getResolvedModuleFromModuleSpecifier(stmt.moduleSpecifier, absoluteFile);
        const resolvedPath = resolved?.resolvedFileName ?? "";
        const isNodeModules = resolvedPath.includes("/node_modules/") || resolvedPath.includes("\\node_modules\\");
        const isDts = /\.d\.[cm]?ts$/.test(resolvedPath);
        if (DEPRECATED_KILN_IMPORTS.has(specifier)) {
          report("KFR0006", stmt.moduleSpecifier, `Import from ${specifier} is deprecated; use "@plasma-media/kiln".`);
          return;
        }
        if (!ALLOWED_KILN_IMPORTS.has(specifier) && ((!specifier.startsWith(".") && !(resolved && !isPackageFile(resolvedPath))) || isNodeModules || (!stmt.isTypeOnly && isDts))) {
          report("KLOG0011", stmt.moduleSpecifier, `Importing external npm package ${specifier} is not supported in the Kiln logic profile.`);
          return;
        }
        resolvedFile = !ALLOWED_KILN_IMPORTS.has(specifier) && resolved ? fileNameForPath(resolved.resolvedFileName) : null;
      }
      if (stmt.exportClause && ast.isNamedExports(stmt.exportClause)) {
        const names: LogicExportDecl["names"] = [];
        for (const el of stmt.exportClause.elements) {
          if (tsx?.isComponentName(el.propertyName ?? el.name)) continue;
          const local = (el.propertyName ?? el.name).text;
          const exported = el.name.text;
          const isTypeOnly = Boolean(stmt.isTypeOnly || el.isTypeOnly);
          const rawSym = checker.getExportSpecifierLocalTargetSymbol(el) ?? checker.getSymbolAtLocation(el.name);
          const targetSym = rawSym ? unalias(rawSym) : undefined;
          let targetKind: "function" | "var" | "type" = isTypeOnly ? "type" : "var";
          let fnSignature: LogicExportDecl["names"][number]["fnSignature"];
          let varType: LogicType | undefined;
          let typeParams: TypeParam[] | undefined;
          let component = false;

          if (targetSym) {
            const decl = targetSym.declarations[0]?.resolve();
            const targetPath = decl?.getSourceFile().fileName ?? "";
            if (targetPath.includes("/node_modules/") || targetPath.includes("\\node_modules\\")) {
              report("KLOG0011", el, `Importing external npm package ${specifier ?? local} is not supported in the Kiln logic profile.`);
              continue;
            }
            if (isTypeOnly || (targetSym.flags & (SymbolFlags.TypeAlias | SymbolFlags.Interface) && !(targetSym.flags & SymbolFlags.Value))) {
              targetKind = "type";
              if (decl && (ast.isTypeAliasDeclaration(decl) || ast.isInterfaceDeclaration(decl)) && decl.typeParameters?.length) {
                typeParams = lowerTypeParams(decl.typeParameters);
              }
            } else if (decl && isComponentDeclaration(decl)) {
              component = true;
            } else {
              const tsType = checker.getTypeOfSymbolAtLocation(targetSym, el);
              const sigs = tsType.getCallSignatures();
              const isHook = Boolean(decl && (() => {
                const check = (node: ast.Node) => Boolean(fragments?.hooks?.is(node) || fragments?.isHook?.(node));
                if (ast.isFunctionDeclaration(decl)) return check(decl);
                if (ast.isVariableDeclaration(decl)) {
                  let init = decl.initializer;
                  while (init && ast.isParenthesizedExpression(init)) init = init.expression;
                  return Boolean(init && (ast.isArrowFunction(init) || ast.isFunctionExpression(init)) && check(init));
                }
                return false;
              })());
              if (sigs.length > 0 && (targetSym.flags & SymbolFlags.Function || decl && ast.isFunctionDeclaration(decl) || genericFunction(targetSym) || isHook)) {
                targetKind = "function";
                const sig = sigs[0];
                const retTs = checker.getReturnTypeOfSignature(sig);
                const rawRet = resolveType(retTs, el);
                const isAsync = rawRet.kind === "promise";
                const sigTps = lowerTypeParams(genericFunction(targetSym)?.typeParams);
                const sigParams = sig.getParameters().map(p => {
                  const declared = p.declarations[0]?.resolve();
                  const paramDecl = declared && ast.isParameterDeclaration(declared) ? declared : undefined;
                  const isRest = Boolean(paramDecl?.dotDotDotToken);
                  const optional = !isRest && (
                    Boolean(p.flags & SymbolFlags.Optional) ||
                    Boolean(paramDecl && (paramDecl.questionToken || paramDecl.initializer))
                  );
                  return {
                    name: p.name,
                    type: resolveType(checker.getTypeOfSymbolAtLocation(p, el), el),
                    optional,
                    ...(isRest ? { rest: true as const } : {}),
                  };
                });
                fnSignature = {
                  typeParams: sigTps,
                  params: sigParams,
                  returnType: isAsync ? rawRet.value : rawRet,
                  async: isAsync,
                  ...(isHook ? { composable: true as const } : {}),
                };
              } else {
                targetKind = "var";
                varType = resolveType(tsType, el);
              }
            }
          }
          names.push({
            local,
            exported,
            isTypeOnly: isTypeOnly || targetKind === "type",
            targetKind,
            ...(fnSignature ? { fnSignature } : {}),
            ...(varType ? { varType } : {}),
            ...(typeParams ? { typeParams } : {}),
            ...(component ? { component: true as const } : {}),
          });
        }
        if (tsx && names.length === 0) return;
        exports.push({
          ...(specifier ? { specifier } : {}),
          resolvedFile,
          names,
          span: spanOf(stmt),
        });
      } else {
        report("KLOG0014", stmt, "Construct star re-export (export * from ...) is not supported; use named exports.");
      }
      return;
    }

    // `export default Screen` / `export default () => <…/>` — компонент понижает парсер UI.
    if (tsx && ast.isExportAssignment(stmt) && !stmt.isExportEquals) {
      let value = stmt.expression;
      while (ast.isParenthesizedExpression(value)) value = value.expression;
      if (tsx.isComponentValue(value) || (ast.isIdentifier(value) && tsx.isComponentName(value))) return;
    }

    report("KLOG0014", stmt, `Construct ${ast.SyntaxKind[stmt.kind]} is not supported at module top level. ${TOP_LEVEL_HINT}`);
  }

  function adaptQueryCallback(value: LogicExpr, fieldType: LogicType): LogicExpr {
    const expected = unwrapNullable(fieldType);
    const actual = value.type;
    if (value.kind === "arrowFn" || actual.kind !== "function" || expected.kind !== "function") return value;
    const params = expected.params.map((param, i) => ({
      ...param, name: `__kiln_query_param_${i}`, symbolId: -1, span: value.span,
    }));
    const args = params.slice(0, actual.params.length).map(param => ({
      kind: "ident" as const, name: param.name, type: param.type, span: value.span,
    }));
    const effects = { async: expected.async, canThrow: true, cancellable: expected.async };
    const call: LogicExpr = {
      kind: "call", callee: value, args, typeArgs: [], effects,
      type: actual.async ? { kind: "promise", value: actual.returnType } : actual.returnType,
      span: value.span,
    };
    const expr: LogicExpr = actual.async
      ? { kind: "await", expr: call, type: actual.returnType, span: value.span }
      : call;
    const scopeId = pushScope("function");
    popScope();
    return {
      kind: "arrowFn", params, returnType: expected.returnType, effects, scopeId,
      body: { kind: "expr", expr }, type: expected, span: value.span,
    };
  }

  /** Кортеж из двух или трёх обязательных элементов: на устройстве это пара или тройка, а не список. */
  function isFixedTuple(type: TsType | undefined): boolean {
    if (!type) return false;
    const inner = checker.getNonNullableType(type);
    if (!checker.isTupleType(inner) || !inner.isTypeReference()) return false;
    const flags = (inner as TupleTypeReference).getTarget().elementFlags;
    return (flags.length === 2 || flags.length === 3) && flags.every(f => f === 1);
  }

  /** Пара или тройка читается по номеру, по `.length` и деструктуризацией; остальное требует списка. */
  function checkTupleUse(expr: ast.Expression, lowered: LogicExpr): void {
    if (ast.isElementAccessExpression(expr) && !ast.isNumericLiteral(expr.argumentExpression) &&
      isFixedTuple(checker.getTypeAtLocation(expr.expression))) {
      report("KLOG0014", expr, "Construct tuple index must be a number literal. Hint: use an array if the index is computed.");
      return;
    }
    // Тип берётся из IR: `Promise.allSettled` TypeScript называет кортежем, а Kiln понижает в список.
    if (ast.isArrayLiteralExpression(expr) || unwrapNullable(lowered.type).kind !== "tuple") return;
    const parent = expr.parent;
    const contextual = contextualType(expr);
    const expected = contextual && checker.getNonNullableType(contextual);
    const asList = (ast.isSpreadElement(parent) && ast.isArrayLiteralExpression(parent.parent)) ||
      (ast.isForOfStatement(parent) && parent.expression === expr) ||
      (ast.isCallExpression(parent) && ast.isPropertyAccessExpression(parent.expression) &&
        ast.isIdentifier(parent.expression.expression) && parent.expression.expression.text === "Array") ||
      (expected !== undefined && checker.isArrayType(expected));
    if (asList) {
      report("KLOG0014", expr, "Construct tuple of 2 or 3 used as an array is not supported. Hint: copy the elements: [t[0], t[1]].");
    }
  }

  /** JS печатает объект как `[object …]`, а вторая цель — по-своему: в строку идут только скаляры и ошибки. */
  function checkStringified(type: LogicType, node: ast.Node): void {
    const kind = unwrapNullable(type).kind;
    if (["record", "union", "dict", "array", "tuple", "map", "set", "settledResult", "jsonResult"].includes(kind)) {
      report("KLOG0023", node, `Built-in String() and template substitutions do not accept ${kind}. Hint: JSON.stringify(x).`);
    }
  }

  /** `join` печатает элементы так же, как JS, только пока внутри списков лежат скаляры и ошибки. */
  function joinsObjects(type: LogicType): boolean {
    const t = unwrapNullable(type);
    if (t.kind === "array") return joinsObjects(t.element);
    if (t.kind === "tuple") return t.elements.some(joinsObjects);
    return ["record", "union", "dict", "map", "set", "settledResult", "jsonResult"].includes(t.kind);
  }

  function lowerExpr(expr: ast.Expression): LogicExpr {
    const lowered = lowerExprNode(expr);
    checkTupleUse(expr, lowered);
    markNarrowed(expr, lowered);
    return lowered;
  }

  let presenceOf: ReturnType<typeof createNarrowing> | undefined;

  /** A read which TypeScript narrowed to "not null": say what a target needs there, or refuse it. */
  function markNarrowed(expr: ast.Expression, lowered: LogicExpr): void {
    // A field of the component's props is read through a getter, a call.
    const getter = lowered.kind === "call" && !lowered.builtin && ast.isPropertyAccessExpression(expr);
    if (lowered.kind !== "ident" && lowered.kind !== "member" && lowered.kind !== "index" && !getter) return;
    // A getter gives the whole union, and there is nowhere to cast it.
    if (getter && ast.isPropertyAccessExpression(expr) && narrowedPath(expr)?.kind === "record") {
      report("KLOG0015", expr, `Operation narrowing is not supported for the path ${snippetOf(expr)}; copy it into a const before the check. Hint: const value = ${snippetOf(expr)};`);
      return;
    }
    if (!ast.isIdentifier(expr) && !ast.isPropertyAccessExpression(expr) && !ast.isElementAccessExpression(expr)) return;
    if (lowered.type.kind === "nullable" || lowered.type.kind === "null" || isAssignmentTarget(expr)) return;
    // A variable which keeps an absent value until it is checked has its own rules (`maybeUse`).
    if (ast.isIdentifier(expr)) {
      const symbol = checker.getSymbolAtLocation(expr);
      if (symbol && maybeSymbols().has(symbol.id)) return;
    }
    presenceOf ??= createNarrowing(checker, source);
    const presence = presenceOf(expr);
    if (presence === "changed") {
      // A place which takes an absent value gets the value of this moment, as in JavaScript.
      if (!isIntType(lowered.type) && !isNumberType(lowered.type) && acceptsAbsence(expr, lowered.type) === "value") {
        lowered.type = nullableOf(lowered.type);
        return;
      }
      report("KLOG0015", expr, `Operation narrowing is not supported for the path ${snippetOf(expr)}: the value may change between the check and this read; copy it into a const before the check. Hint: const value = ${snippetOf(expr)};`);
    } else if (presence) lowered.present = presence;
  }

  function lowerExprNode(expr: ast.Expression): LogicExpr {
    // KILN-19a/5: запрещённые конструкции в функциях верхнего уровня .tsx — до overrideExpression,
    // иначе kiln-хуки понижаются в kilnUi_* без ошибки.
    // KILN-21: платформа и окно читаются только в компоненте — и в файлах без компонентов тоже.
    if (!fragments?.lower && !insideHook && ast.isCallExpression(expr) && ast.isIdentifier(expr.expression)) {
      const tsSym = checker.getSymbolAtLocation(expr.expression);
      const symId = tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined;
      const kilnKey = symId !== undefined ? kilnImportedNames.get(symId) : undefined;
      if (kilnKey && platformNames.has(kilnKey)) {
        report("KLOG0023", expr, `Kiln hook ${kilnKey}() is not supported outside a component; call it in a component and pass the value as a parameter.`);
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
    }
    if (topLevelFnDepth > 0 && ast.isCallExpression(expr) && ast.isIdentifier(expr.expression)) {
      const tsSym = checker.getSymbolAtLocation(expr.expression);
      const symId = tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined;
      const kilnKey = symId !== undefined ? kilnImportedNames.get(symId) : undefined;
      // Прочие хуки и примитивы здесь проверяет `findHooks` (KLOG0026): функция с ними — свой хук.
      if (kilnKey && platformNames.has(kilnKey)) {
        report("KLOG0023", expr, `Kiln hook ${kilnKey}() is not supported outside a component; call it in a component and pass the value as a parameter.`);
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      if (tsSym && fragments?.isKilnFile) {
        const declFile = tsSym.declarations[0]?.resolve()?.getSourceFile().fileName ?? "";
        if (/\.d\.[cm]?ts$/.test(declFile) && !fragments.isKilnFile(declFile)) {
          // KILN-19a/5б: lib.*.d.ts и @types (node_modules) — встроенные JS-функции, не амбиентные
          // проекта. Не давать им амбиентное сообщение с useNavigate; пусть обрабатывает путь
          // встроенных (понижается по каталогу или KLOG0023 «Built-in ...»).
          const isNodeModules = declFile.includes("/node_modules/") || declFile.includes("\\node_modules\\");
          if (!isNodeModules) {
            const name = expr.expression.text;
            const hint = name === "navigate" ? "; use useNavigate() in a component." : ".";
            report("KLOG0023", expr, `Ambient function ${name}() from a project type file is not supported${hint}`);
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
        }
      }
    }
    const overridden = fragments?.overrideExpression?.(expr, fragmentContext);
    if (overridden) return overridden;

    if (ast.isParenthesizedExpression(expr)) {
      return lowerExpr(expr.expression);
    }

    if (expr.kind === ast.SyntaxKind.ThisKeyword) {
      report("KLOG0002", expr, "Using this is not supported in the Kiln logic profile.");
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (expr.kind === ast.SyntaxKind.SuperKeyword) {
      report("KLOG0001", expr, "Classes and inheritance are not supported in the Kiln logic profile.");
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (ast.isClassExpression(expr)) {
      report("KLOG0001", expr, "Classes and inheritance are not supported in the Kiln logic profile.");
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (ast.isAsExpression(expr)) {
      // Allow `as const` only
      if (ast.isTypeReferenceNode(expr.type) && expr.type.typeName.getText(source) === "const") {
        return lowerExpr(expr.expression);
      }
      report("KLOG0007", expr, "Unchecked type assertion as is not supported.");
      return lowerExpr(expr.expression);
    }

    if (expr.kind === ast.SyntaxKind.TypeAssertionExpression) {
      report("KLOG0007", expr, "Unchecked type assertion <T> is not supported.");
      return lowerExpr((expr as ast.TypeAssertion).expression);
    }

    if (ast.isNonNullExpression(expr)) {
      report("KLOG0007", expr, "Unchecked type assertion ! is not supported.");
      return lowerExpr(expr.expression);
    }

    if (ast.isDeleteExpression(expr)) {
      report("KLOG0014", expr, "Construct delete is not supported in the Kiln logic profile.");
      return { kind: "booleanLiteral", value: false, type: { kind: "boolean" }, span: spanOf(expr) };
    }

    if (ast.isYieldExpression(expr)) {
      report("KLOG0014", expr, "Construct yield is not supported in the Kiln logic profile.");
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (ast.isRegularExpressionLiteral(expr)) {
      report("KLOG0014", expr, "Construct RegExp is not supported in the Kiln logic profile.");
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (ast.isNumericLiteral(expr)) {
      return { kind: "numberLiteral", value: Number(expr.text), type: { kind: "number" }, span: spanOf(expr) };
    }

    if (ast.isStringLiteral(expr) || ast.isNoSubstitutionTemplateLiteral(expr)) {
      return { kind: "stringLiteral", value: literalText(expr, source), type: { kind: "string" }, span: spanOf(expr) };
    }

    if (expr.kind === ast.SyntaxKind.TrueKeyword) {
      return { kind: "booleanLiteral", value: true, type: { kind: "boolean" }, span: spanOf(expr) };
    }
    if (expr.kind === ast.SyntaxKind.FalseKeyword) {
      return { kind: "booleanLiteral", value: false, type: { kind: "boolean" }, span: spanOf(expr) };
    }
    if (expr.kind === ast.SyntaxKind.NullKeyword) {
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (ast.isIdentifier(expr)) {
      if (expr.text === "undefined") {
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      if (expr.text === "NaN") {
        return { kind: "numberLiteral", value: Number.NaN, type: { kind: "number" }, span: spanOf(expr) };
      }
      if (expr.text === "Infinity") {
        return { kind: "numberLiteral", value: Number.POSITIVE_INFINITY, type: { kind: "number" }, span: spanOf(expr) };
      }
      if (expr.text === "arguments") {
        report("KLOG0014", expr, "Construct arguments is not supported in the Kiln logic profile.");
      }
      const tsSym = checker.getSymbolAtLocation(expr);
      if (isGlobalSymbol(tsSym, "Proxy")) {
        report("KLOG0008", expr, "Proxy is not supported in the Kiln logic profile.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      } else if (isGlobalSymbol(tsSym, "eval") || isGlobalSymbol(tsSym, "Function")) {
        report("KLOG0009", expr, `Dynamic code evaluation (${expr.text}) is not supported.`);
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      } else if (isGlobalSymbol(tsSym, "Date")) {
        report("KLOG0013", expr, "Date and Date.parse are not supported; use the Kiln time API.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      } else if (isGlobalObjectIdent(expr)) {
        report("KLOG0014", expr, `Construct ${expr.text} is not supported in the Kiln logic profile.`);
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      // KILN-19a граница: голые ссылки на встроенные функции JS вне каталога.
      // Вызовы (callee) и базы member-доступа проверяются на своих местах.
      {
        const parent = expr.parent;
        const isCallee = parent !== undefined && ast.isCallExpression(parent) && parent.expression === expr;
        const isMemberBase = parent !== undefined && ast.isPropertyAccessExpression(parent) && parent.expression === expr;
        if (!isCallee && !isMemberBase && isDefaultLibSymbol(tsSym)) {
          const name = expr.text;
          const id = catalogId(`global.${name}`);
          if (id) {
            report("KLOG0023", expr, `Built-in ${name} must be called; a bare reference is not supported by the Kiln profile.`);
          } else {
            reportBuiltinMiss(name, expr);
          }
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
      }
      const written = ast.isShorthandPropertyAssignment(expr.parent) && expr.parent.name === expr
        ? checker.getShorthandAssignmentValueSymbol(expr.parent) : tsSym;
      const symId = written ? tsSymbolToLogicSymbol.get(written.id) : undefined;
      if (symId !== undefined) recordCapture(symId);
      const generic = genericFunction(written);
      let callee: ast.Node = expr;
      while (ast.isParenthesizedExpression(callee.parent) || ast.isNonNullExpression(callee.parent)) callee = callee.parent;
      const called = ast.isCallExpression(callee.parent) && callee.parent.expression === callee;
      const passedAs = generic && !called ? genericValueType(expr, generic.typeParams) : undefined;
      // A generic local `fun` is referred to as `::f`, like a function of the file.
      const topFunction = generic !== undefined || tsSym !== undefined && unalias(tsSym).declarations.some(handle => {
        const decl = handle.resolve();
        return decl !== undefined && ast.isFunctionDeclaration(decl) && ast.isSourceFile(decl.parent);
      });
      let narrowed = symId !== undefined ? narrowedSymbols.get(symId) : undefined;
      const tsType = checker.getTypeAtLocation(expr);
      let type: LogicType;
      if (
        (narrowed?.recordId === "KilnSettledRejected" || narrowed?.recordId === "KilnSettledFulfilled") &&
        symId !== undefined
      ) {
        type = symbols[symId].type;
      } else if (symId !== undefined && partOfUnion(tsType, unwrapNullable(symbols[symId].type))) {
        type = unwrapNullable(symbols[symId].type);
      } else {
        type = resolveType(tsType, expr);
      }
      if (symId !== undefined && symbols[symId].type.kind === "array" && type.kind === "tuple") {
        type = symbols[symId].type;
      }
      // The concrete types of this place with the parameters of the function itself: `map` passes only those.
      if (passedAs?.kind === "function" && type.kind === "function") {
        type = { ...type, returnType: passedAs.returnType,
          params: type.params.map((param, i) => ({ ...param, type: passedAs.params[i]?.type ?? param.type })) };
      }
      if (!narrowed && symId !== undefined) {
        const declared = unwrapNullable(symbols[symId].type);
        if (declared.kind === "union" && isObjectLikeTsType(tsType)) {
          const unionDecl = unionById.get(declared.id);
          const discProp = unionDecl && tsType.getProperty(unionDecl.discriminant);
          if (unionDecl && discProp) {
            const litVal = extractLiteralValue(checker.getTypeOfSymbolAtLocation(discProp, expr));
            const variant = litVal !== undefined ? unionDecl.variants.find(v => v.tagValue === litVal) : undefined;
            if (variant) {
              narrowed = { recordId: variant.recordId, recordName: variant.recordName };
            }
          }
        } else if (declared.kind === "jsonResult" && isObjectLikeTsType(tsType)) {
          const okProp = tsType.getProperty("ok");
          if (okProp) {
            const litVal = extractLiteralValue(checker.getTypeOfSymbolAtLocation(okProp, expr));
            if (litVal === true) narrowed = { recordId: "KilnJsonOk", recordName: "KilnJsonOk" };
            else if (litVal === false) narrowed = { recordId: "KilnJsonErr", recordName: "KilnJsonErr" };
          }
        } else if (declared.kind === "settledResult" && isObjectLikeTsType(tsType)) {
          const stProp = tsType.getProperty("status");
          if (stProp) {
            const litVal = extractLiteralValue(checker.getTypeOfSymbolAtLocation(stProp, expr));
            if (litVal === "fulfilled") narrowed = { recordId: "KilnSettledFulfilled", recordName: "KilnSettledFulfilled" };
            else if (litVal === "rejected") narrowed = { recordId: "KilnSettledRejected", recordName: "KilnSettledRejected" };
          }
        }
      }
      const ident: LogicExpr = {
        kind: "ident",
        ...(topFunction ? { topFunction } : {}),
        name: expr.text,
        ...(symId !== undefined ? { symbolId: symId } : {}),
        ...(narrowed ? { narrowedRecordId: narrowed.recordId } : {}),
        type,
        span: spanOf(expr),
      };
      // KILN-33: имя объявлено ниже — номер символа появится позже.
      if (symId === undefined && tsSym && ident.kind === "ident") pendingIdents.push([ident, tsSym.id]);
      return tsSym && maybeSymbols().has(tsSym.id) ? maybeUse(expr, ident, unwrapNullable(type)) : ident;
    }

    if (ast.isTemplateExpression(expr)) {
      const quasis = [literalText(expr.head, source)];
      const expressions: LogicExpr[] = [];
      for (const sp of expr.templateSpans) {
        const part = lowerExpr(sp.expression);
        checkStringified(part.type, sp.expression);
        expressions.push(part);
        quasis.push(literalText(sp.literal, source));
      }
      return { kind: "template", quasis, expressions, type: { kind: "string" }, span: spanOf(expr) };
    }

    if (ast.isPrefixUnaryExpression(expr)) {
      const operand = lowerExpr(expr.operand);
      if (expr.operator === ast.SyntaxKind.ExclamationToken) {
        checkBooleanCondition(operand, expr.operand, "!");
        return { kind: "unary", op: "!", operand, isIntOp: false, type: { kind: "boolean" }, span: spanOf(expr) };
      }
      if (expr.operator === ast.SyntaxKind.MinusToken) {
        const isInt = isIntType(operand.type);
        if (!isInt && !isNumberType(operand.type) && operand.type.kind !== "unknown") {
          report("KLOG0005", expr, "Implicit type coercion is not supported: unary - requires number or Int.");
        }
        return { kind: "unary", op: "-", operand, isIntOp: isInt, type: isInt ? { kind: "int" } : { kind: "number" }, span: spanOf(expr) };
      }
      if (expr.operator === ast.SyntaxKind.PlusToken) {
        const isInt = isIntType(operand.type);
        if (!isInt && !isNumberType(operand.type) && operand.type.kind !== "unknown") {
          report("KLOG0005", expr, "Implicit type coercion is not supported: unary + on non-number.");
        }
        return { kind: "unary", op: "+", operand, isIntOp: isInt, type: isInt ? { kind: "int" } : { kind: "number" }, span: spanOf(expr) };
      }
      if (expr.operator === ast.SyntaxKind.PlusPlusToken || expr.operator === ast.SyntaxKind.MinusMinusToken) {
        const isInt = isIntType(operand.type);
        const op = expr.operator === ast.SyntaxKind.PlusPlusToken ? "++" : "--";
        checkFieldWrite(operand, expr.operand);
        return { kind: "update", op, prefix: true, operand, isIntOp: isInt, type: isInt ? { kind: "int" } : { kind: "number" }, span: spanOf(expr) };
      }
      report("KLOG0014", expr, `Construct unary operator ${ast.SyntaxKind[expr.operator]} is not supported in the Kiln logic profile.`);
      return operand;
    }

    if (ast.isPostfixUnaryExpression(expr)) {
      const operand = lowerExpr(expr.operand);
      const isInt = isIntType(operand.type);
      const op = expr.operator === ast.SyntaxKind.PlusPlusToken ? "++" : "--";
      checkFieldWrite(operand, expr.operand);
      return { kind: "update", op, prefix: false, operand, isIntOp: isInt, type: isInt ? { kind: "int" } : { kind: "number" }, span: spanOf(expr) };
    }

    if (ast.isBinaryExpression(expr)) {
      const opKind = expr.operatorToken.kind;

      // Forbidden == / !=
      if (opKind === ast.SyntaxKind.EqualsEqualsToken || opKind === ast.SyntaxKind.ExclamationEqualsToken) {
        const opStr = opKind === ast.SyntaxKind.EqualsEqualsToken ? "==" : "!=";
        report("KLOG0004", expr.operatorToken, `Non-strict equality ${opStr} is not supported; use === or !==.`);
      }
      if (opKind === ast.SyntaxKind.InKeyword) {
        report("KLOG0014", expr.operatorToken, "Construct in operator is not supported in the Kiln logic profile.");
      }

      // Assignments
      const assignOps: Partial<Record<ast.SyntaxKind, AssignOp>> = {
        [ast.SyntaxKind.EqualsToken]: "=",
        [ast.SyntaxKind.PlusEqualsToken]: "+=",
        [ast.SyntaxKind.MinusEqualsToken]: "-=",
        [ast.SyntaxKind.AsteriskEqualsToken]: "*=",
        [ast.SyntaxKind.SlashEqualsToken]: "/=",
        [ast.SyntaxKind.PercentEqualsToken]: "%=",
        [ast.SyntaxKind.QuestionQuestionEqualsToken]: "??=",
      };
      const assignOp = assignOps[opKind];
      if (assignOp) {
        if (ast.isArrayLiteralExpression(expr.left) || ast.isObjectLiteralExpression(expr.left)) {
          report("KLOG0014", expr, "Construct destructuring assignment as an expression value is not supported. Hint: write it as its own statement.");
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        const target = lowerExpr(expr.left);
        const value = lowerExpr(expr.right);
        checkFieldWrite(target, expr.left);
        if (assignOp === "??=" && !(target.kind === "index" && unwrapNullable(target.object.type).kind === "dict")) {
          report("KLOG0014", expr, `Construct operator ??= is supported only for dictionary keys. Hint: ${snippetOf(expr.left)} = ${snippetOf(expr.left)} ?? value.`);
        }
        const isInt = isIntType(target.type) && isIntType(value.type);
        if (assignOp === "+=" && isStringType(target.type) && !isStringType(value.type) && value.type.kind !== "unknown") {
          report("KLOG0005", expr, "Implicit type coercion is not supported: string += non-string.");
        }
        return { kind: "assign", op: assignOp, target, value, isIntOp: isInt, type: target.type, span: spanOf(expr) };
      }

      // Nullish coalescing ??
      if (opKind === ast.SyntaxKind.QuestionQuestionToken) {
        const left = lowerExpr(expr.left);
        const right = lowerExpr(expr.right);
        const type = resolveType(checker.getTypeAtLocation(expr), expr);
        return { kind: "nullish", left, right, type, span: spanOf(expr) };
      }

      // Logical && / ||
      if (opKind === ast.SyntaxKind.AmpersandAmpersandToken || opKind === ast.SyntaxKind.BarBarToken) {
        const left = lowerExpr(expr.left);
        const right = lowerExpr(expr.right);
        const opStr = opKind === ast.SyntaxKind.AmpersandAmpersandToken ? "&&" : "||";
        checkBooleanCondition(left, expr.left, opStr);
        checkBooleanCondition(right, expr.right, opStr);
        return { kind: "logical", op: opStr, left, right, type: { kind: "boolean" }, span: spanOf(expr) };
      }

      const binOps: Partial<Record<ast.SyntaxKind, BinaryOp>> = {
        [ast.SyntaxKind.PlusToken]: "+",
        [ast.SyntaxKind.MinusToken]: "-",
        [ast.SyntaxKind.AsteriskToken]: "*",
        [ast.SyntaxKind.SlashToken]: "/",
        [ast.SyntaxKind.PercentToken]: "%",
        [ast.SyntaxKind.EqualsEqualsEqualsToken]: "===",
        [ast.SyntaxKind.ExclamationEqualsEqualsToken]: "!==",
        [ast.SyntaxKind.LessThanToken]: "<",
        [ast.SyntaxKind.LessThanEqualsToken]: "<=",
        [ast.SyntaxKind.GreaterThanToken]: ">",
        [ast.SyntaxKind.GreaterThanEqualsToken]: ">=",
      };
      const op = binOps[opKind];
      if (!op) {
        const hint = opKind === ast.SyntaxKind.CommaToken ? " Hint: write each expression as its own statement; only the header of a for takes a list." : "";
        report("KLOG0014", expr.operatorToken, `Construct operator ${expr.operatorToken.getText(source)} is not supported in the Kiln logic profile.${hint}`);
        return lowerExpr(expr.left);
      }

      const left = lowerExpr(expr.left);
      const right = lowerExpr(expr.right);
      const lt = left.type;
      const rt = right.type;

      if (op === "+") {
        if (isStringType(lt) && isStringType(rt)) {
          return { kind: "binary", op, left, right, isIntOp: false, isStringConcat: true, type: { kind: "string" }, span: spanOf(expr) };
        }
        if (isIntType(lt) && isIntType(rt)) {
          return { kind: "binary", op, left, right, isIntOp: true, isStringConcat: false, type: { kind: "int" }, span: spanOf(expr) };
        }
        if ((isNumberType(lt) || isIntType(lt)) && (isNumberType(rt) || isIntType(rt))) {
          return { kind: "binary", op, left, right, isIntOp: false, isStringConcat: false, type: { kind: "number" }, span: spanOf(expr) };
        }
        if (lt.kind !== "unknown" && rt.kind !== "unknown") {
          report("KLOG0005", expr, `Implicit type coercion is not supported: ${lt.kind} + ${rt.kind}.`);
        }
        return { kind: "binary", op, left, right, isIntOp: false, isStringConcat: isStringType(lt) || isStringType(rt), type: resolveType(checker.getTypeAtLocation(expr), expr), span: spanOf(expr) };
      }

      if (op === "-" || op === "*" || op === "/" || op === "%") {
        if (isIntType(lt) && isIntType(rt) && (op === "-" || op === "*")) {
          return { kind: "binary", op, left, right, isIntOp: true, isStringConcat: false, type: { kind: "int" }, span: spanOf(expr) };
        }
        if ((isNumberType(lt) || isIntType(lt)) && (isNumberType(rt) || isIntType(rt))) {
          return { kind: "binary", op, left, right, isIntOp: false, isStringConcat: false, type: { kind: "number" }, span: spanOf(expr) };
        }
        if (lt.kind !== "unknown" && rt.kind !== "unknown") {
          report("KLOG0005", expr, `Implicit type coercion is not supported: ${lt.kind} ${op} ${rt.kind}.`);
        }
        return { kind: "binary", op, left, right, isIntOp: false, isStringConcat: false, type: { kind: "number" }, span: spanOf(expr) };
      }

      if (op === "<" || op === "<=" || op === ">" || op === ">=") {
        const isInt = isIntType(lt) && isIntType(rt);
        const valid = isInt || ((isNumberType(lt) || isIntType(lt)) && (isNumberType(rt) || isIntType(rt))) || (isStringType(lt) && isStringType(rt));
        if (!valid && lt.kind !== "unknown" && rt.kind !== "unknown") {
          report("KLOG0005", expr, `Implicit type coercion is not supported: ${lt.kind} ${op} ${rt.kind}.`);
        }
        return { kind: "binary", op, left, right, isIntOp: isInt, isStringConcat: false, type: { kind: "boolean" }, span: spanOf(expr) };
      }

      // === / !==
      const isInt = isIntType(lt) && isIntType(rt);
      return { kind: "binary", op, left, right, isIntOp: isInt, isStringConcat: false, type: { kind: "boolean" }, span: spanOf(expr) };
    }

    if (ast.isConditionalExpression(expr)) {
      const condition = lowerExpr(expr.condition);
      checkBooleanCondition(condition, expr.condition, "?:");
      const narrowed = detectDiscriminantIfCheck(expr.condition);
      let whenTrue: LogicExpr;
      if (narrowed) {
        const prev = narrowedSymbols.get(narrowed.symId);
        narrowedSymbols.set(narrowed.symId, { recordId: narrowed.recordId, recordName: narrowed.recordName });
        whenTrue = lowerExpr(expr.whenTrue);
        if (prev) narrowedSymbols.set(narrowed.symId, prev);
        else narrowedSymbols.delete(narrowed.symId);
      } else {
        whenTrue = lowerExpr(expr.whenTrue);
      }
      let whenFalse: LogicExpr;
      if (narrowed?.elseRecordId && narrowed.elseRecordName) {
        const prev = narrowedSymbols.get(narrowed.symId);
        narrowedSymbols.set(narrowed.symId, { recordId: narrowed.elseRecordId, recordName: narrowed.elseRecordName });
        whenFalse = lowerExpr(expr.whenFalse);
        if (prev) narrowedSymbols.set(narrowed.symId, prev);
        else narrowedSymbols.delete(narrowed.symId);
      } else {
        whenFalse = lowerExpr(expr.whenFalse);
      }
      const type = resolveType(checker.getTypeAtLocation(expr), expr);
      return { kind: "conditional", condition, whenTrue, whenFalse, type, span: spanOf(expr) };
    }

    if (ast.isAwaitExpression(expr)) {
      const inner = lowerExpr(expr.expression);
      let type = resolveType(checker.getTypeAtLocation(expr), expr);
      if (inner.type.kind === "promise" && inner.type.value.kind === "array" && type.kind === "tuple") {
        type = inner.type.value;
      }
      return { kind: "await", expr: inner, type, span: spanOf(expr) };
    }

    if (ast.isNewExpression(expr)) {
      const targetName = ast.isIdentifier(expr.expression) ? expr.expression.text : expr.expression.getText(source);
      const tsSym = checker.getSymbolAtLocation(expr.expression);
      if (targetName === "Proxy" || isGlobalSymbol(tsSym, "Proxy")) {
        report("KLOG0008", expr, "Proxy is not supported in the Kiln logic profile.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      if (targetName === "Function" || isGlobalSymbol(tsSym, "Function")) {
        report("KLOG0009", expr, "Dynamic code evaluation (Function) is not supported.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      if (targetName === "Date" || isGlobalSymbol(tsSym, "Date")) {
        report("KLOG0013", expr, "Date and Date.parse are not supported; use the Kiln time API.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      if (targetName === "RegExp" || isGlobalSymbol(tsSym, "RegExp")) {
        report("KLOG0014", expr, "Construct RegExp is not supported in the Kiln logic profile.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      // KILN-19a граница: число аргументов конструктора из каталога.
      {
        const ctorId = catalogId(targetName);
        if (ctorId && JS_CATALOG[ctorId].kind === "constructor" &&
            checkBuiltinArity(ctorId, targetName, expr.arguments?.length ?? 0, expr)) {
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
      }
      const targetSymbol = tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined;
      if (targetSymbol !== undefined && kilnImportedNames.get(targetSymbol) === "QueryClient") {
        const callee = { kind: "ident", name: targetName, type: { kind: "unknown" }, span: spanOf(expr.expression) } as const;
        return {
          kind: "call", callee, builtin: "newQueryClient", typeArgs: [],
          args: expr.arguments?.map(a => lowerExpr(a)) ?? [],
          effects: { async: false, cancellable: false, canThrow: false },
          type: resolveType(checker.getTypeAtLocation(expr), expr), span: spanOf(expr),
        };
      }
      // Nothing tells what an untyped one holds: `x ?? new Map()` is `Map<any, any>` to TypeScript.
      if (targetName === "Map" && !expr.typeArguments && !expr.arguments?.length) {
        const own = checker.getTypeAtLocation(expr);
        if (own.isTypeReference() && checker.getTypeArguments(own).some(type => type.flags & TypeFlags.Any)) {
          report("KLOG0006", expr, `The any type is not supported in the Kiln logic profile. Hint: write the types: new Map<string, Item>().`);
        }
      }
      if (targetName === "Map") {
        const resType = resolveType(checker.getTypeAtLocation(expr), expr);
        const keyType = resType.kind === "map" ? resType.key : { kind: "string" as const };
        const valueType = resType.kind === "map" ? resType.value : { kind: "unknown" as const };
        const entries = expr.arguments?.[0] ? lowerExpr(expr.arguments[0]) : undefined;
        if (entries) checkCollectionSource("Map", entries, expr);
        return { kind: "newMap", ...(entries ? { entries } : {}), keyType, valueType, type: resType, span: spanOf(expr) };
      }
      if (targetName === "Set") {
        const resType = resolveType(checker.getTypeAtLocation(expr), expr);
        const elementType = resType.kind === "set" ? resType.element : { kind: "string" as const };
        const values = expr.arguments?.[0] ? lowerExpr(expr.arguments[0]) : undefined;
        if (values) checkCollectionSource("Set", values, expr);
        return { kind: "newSet", ...(values ? { values } : {}), elementType, type: resType, span: spanOf(expr) };
      }
      if (targetName === "AbortController") {
        return { kind: "newAbortController", type: { kind: "abortController" }, span: spanOf(expr) };
      }
      if (targetName === "Error") {
        const msg = expr.arguments?.[0]
          ? lowerExpr(expr.arguments[0])
          : ({ kind: "stringLiteral", value: "", type: { kind: "string" }, span: spanOf(expr) } as LogicExpr);
        return { kind: "newError", message: msg, type: { kind: "error" }, span: spanOf(expr) };
      }
      report("KLOG0014", expr, `Construct new ${targetName} is not supported in the Kiln logic profile.`);
      return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
    }

    if (ast.isCallExpression(expr)) {
      // Dynamic import()
      if (expr.expression.kind === ast.SyntaxKind.ImportKeyword) {
        report("KLOG0010", expr, "Dynamic import() is not supported.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }

      // Check eval(...) / Function(...)
      if (ast.isIdentifier(expr.expression)) {
        const tsSym = checker.getSymbolAtLocation(expr.expression);
        if (isGlobalSymbol(tsSym, "eval") || isGlobalSymbol(tsSym, "Function")) {
          report("KLOG0009", expr, `Dynamic code evaluation (${expr.expression.text}) is not supported.`);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (isGlobalSymbol(tsSym, "RegExp")) {
          report("KLOG0014", expr, "Construct RegExp is not supported in the Kiln logic profile.");
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        // Global parseInt / parseFloat
        if (isGlobalSymbol(tsSym, "parseInt") || isGlobalSymbol(tsSym, "parseFloat")) {
          const name = expr.expression.text === "parseInt" ? "parseInt" : "parseFloat";
          const id = catalogId(`global.${name}`);
          if (id && checkBuiltinArity(id, name, expr.arguments.length, expr)) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const args = expr.arguments.map(a => lowerExpr(a));
          const builtin = name === "parseInt" ? "global.parseInt" : "global.parseFloat";
          return {
            kind: "call",
            callee: { kind: "ident", name: expr.expression.text, type: { kind: "unknown" }, span: spanOf(expr.expression) },
            typeArgs: [],
            args,
            builtin,
            effects: { async: false, canThrow: false, cancellable: false },
            type: { kind: "number" },
            span: spanOf(expr),
          };
        }
        // Global timers: recognized by symbol, before resolveType/getResolvedSignature
        // (lib.dom `TimerHandler` contains `any`).
        if (isGlobalSymbol(tsSym, "setTimeout") || isGlobalSymbol(tsSym, "setInterval") ||
            isGlobalSymbol(tsSym, "clearTimeout") || isGlobalSymbol(tsSym, "clearInterval")) {
          const name = expr.expression.text as "setTimeout" | "setInterval" | "clearTimeout" | "clearInterval";
          const isSetter = name === "setTimeout" || name === "setInterval";
          const args = expr.arguments.map(a => lowerExpr(a));
          const firstArg = expr.arguments[0];
          const firstArgType = firstArg ? resolveType(checker.getTypeAtLocation(firstArg), firstArg) : undefined;
          let timerReported = false;
          if (firstArgType && isStringType(firstArgType)) {
            report("KLOG0015", expr, `Operation ${name} is not supported for type string; pass a function callback.`);
            timerReported = true;
          } else if (expr.arguments.length > (isSetter ? 2 : 1)) {
            report("KLOG0015", expr, `Operation ${name} is not supported for type extra arguments; pass ${isSetter ? "a callback and a delay only" : "a timer id only"}.`);
            timerReported = true;
          } else if (isSetter && firstArg && asyncFunctionArg(firstArg)) {
            report("KLOG0015", expr, `Operation ${name} is not supported for type async callback; call delay in an async onClick handler instead.`);
            timerReported = true;
          }
          // KILN-19a граница: каталог таймеров (минимум аргументов).
          const timerId = catalogId(`global.${name}`);
          if (!timerReported && timerId && checkBuiltinArity(timerId, name, expr.arguments.length, expr)) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          return {
            kind: "call",
            callee: { kind: "ident", name, type: { kind: "unknown" }, span: spanOf(expr.expression) },
            typeArgs: [],
            args,
            builtin: `global.${name}`,
            effects: { async: false, canThrow: false, cancellable: false },
            type: isSetter ? { kind: "number" } : { kind: "void" },
            span: spanOf(expr),
          };
        }
        // Global String(x)
        if (isGlobalSymbol(tsSym, "String")) {
          const stringId = catalogId("global.String");
          if (stringId && checkBuiltinArity(stringId, "String", expr.arguments.length, expr)) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const args = expr.arguments.map(a => lowerExpr(a));
          checkStringified(args[0].type, expr.arguments[0]);
          return {
            kind: "call",
            callee: { kind: "ident", name: "String", type: { kind: "unknown" }, span: spanOf(expr.expression) },
            typeArgs: [],
            args,
            builtin: "global.String",
            effects: { async: false, canThrow: false, cancellable: false },
            type: { kind: "string" },
            span: spanOf(expr),
          };
        }
        // Global Number(x)
        if (isGlobalSymbol(tsSym, "Number")) {
          if (checkBuiltinArity("global.Number", "Number", expr.arguments.length, expr)) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const args = expr.arguments.map(a => lowerExpr(a));
          const argType = args[0].type;
          if (!isStringType(argType) && !["Number", "Boolean"].includes(primitiveOwnerOf(argType) ?? "")) {
            report("KLOG0023", expr, argType.kind === "nullable" || argType.kind === "null"
              ? 'Built-in Number() of a nullable value is not supported by the Kiln profile. Hint: Number(x ?? "").'
              : `Built-in Number() is not supported for type ${argType.kind}. Hint: pass a string, number or boolean.`);
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          return {
            kind: "call",
            callee: { kind: "ident", name: "Number", type: { kind: "unknown" }, span: spanOf(expr.expression) },
            typeArgs: [],
            args,
            builtin: "global.Number",
            effects: { async: false, canThrow: false, cancellable: false },
            type: { kind: "number" },
            span: spanOf(expr),
          };
        }
        // Global encodeURIComponent / decodeURIComponent: только строка.
        if (isGlobalSymbol(tsSym, "encodeURIComponent") || isGlobalSymbol(tsSym, "decodeURIComponent")) {
          const name = expr.expression.text as "encodeURIComponent" | "decodeURIComponent";
          const builtin = `global.${name}` as const;
          if (checkBuiltinArity(builtin, name, expr.arguments.length, expr)) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const args = expr.arguments.map(a => lowerExpr(a));
          if (!isStringType(args[0].type)) {
            report("KLOG0023", expr, `Built-in ${name}() is not supported for type ${args[0].type.kind}. Hint: ${name}(String(x)).`);
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          return {
            kind: "call",
            callee: { kind: "ident", name, type: { kind: "unknown" }, span: spanOf(expr.expression) },
            typeArgs: [],
            args,
            builtin,
            effects: { async: false, canThrow: true, cancellable: false },
            type: { kind: "string" },
            span: spanOf(expr),
          };
        }
        if (isGlobalSymbol(tsSym, "structuredClone")) {
          return lowerStructuredClone(expr);
        }
        // Kiln runtime builtin call
        const symId = tsSym ? tsSymbolToLogicSymbol.get(tsSym.id) : undefined;
        const kilnKey = symId !== undefined ? kilnImportedNames.get(symId) : undefined;
        const globalFetch = expr.expression.text === "fetch" && (
          isGlobalSymbol(tsSym, "fetch") ||
          tsSym?.declarations.some(d => d.resolve()?.getSourceFile().fileName.endsWith("/kiln-logic.d.ts"))
        );
        // Nothing below imports a name of the API into the output: what is not a built-in cannot be printed.
        if (kilnKey && !Object.hasOwn(KILN_BUILTINS, kilnKey) && !KILN_ELSEWHERE.has(kilnKey)) {
          report("KLOG0014", expr, kilnCallError(kilnKey));
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (kilnKey === "untrack" && expr.arguments[0] &&
            checker.getTypeAtLocation(expr.arguments[0]).getCallSignatures()
              .some(signature => resolveType(checker.getReturnTypeOfSignature(signature), expr).kind === "promise")) {
          report("KLOG0014", expr, "Construct untrack() of an async callback is not supported. Hint: call untrack() around the reads inside the async function.");
        }
        if (globalFetch || (kilnKey && Object.hasOwn(KILN_BUILTINS, kilnKey))) {
          const info = KILN_BUILTINS[globalFetch ? "fetch" : kilnKey!];
          if (info.builtin === "fetch") {
            const [url, init] = expr.arguments;
            const options = init ? checker.getTypeAtLocation(init) : undefined;
            const optionMembers = options?.isUnionType() ? options.getTypes() : options ? [options] : [];
            const optionTypeAllowed = optionMembers.length > 0 && optionMembers.every(type => {
              if (type.flags & TypeFlags.Undefined) return true;
              if (getSymbolName(type) === "KilnFetchInit") return true;
              if (!isObjectLikeTsType(type) || checker.isArrayType(type) || checker.isTupleType(type)) return false;
              if (checker.getSignaturesOfType(type, 0).length > 0 || checker.getSignaturesOfType(type, 1).length > 0) return false;
              if (checker.getIndexInfosOfType(type).length > 0) return false;
              return true;
            });
            const invalidProperty = optionTypeAllowed && init && options && optionMembers.some(member => {
              if (member.flags & TypeFlags.Undefined) return false;
              return checker.getPropertiesOfType(member).some(p => {
                if (!["method", "headers", "body"].includes(p.name)) return true;
                const tsField = checker.getTypeOfSymbolAtLocation(p, init);
                if (p.name === "headers") {
                  const members = tsField.isUnionType() ? tsField.getTypes() : [tsField];
                  return members.some(headerMember => {
                    if (headerMember.flags & TypeFlags.Undefined) return false;
                    const indexes = checker.getIndexInfosOfType(headerMember);
                    if (indexes.length) return indexes.some(index => !isStringType(resolveType(index.valueType, init)));
                    return !isObjectLikeTsType(headerMember) || checker.isArrayType(headerMember) || checker.isTupleType(headerMember) ||
                      checker.getPropertiesOfType(headerMember).some(header =>
                        !isStringType(resolveType(checker.getTypeOfSymbolAtLocation(header, init), init)));
                  });
                }
                const members = tsField.isUnionType() ? tsField.getTypes() : [tsField];
                return members.some(fieldMember => !(fieldMember.flags & (TypeFlags.StringLike | TypeFlags.Undefined)));
              });
            });
            const urlType = url && checker.getTypeAtLocation(url);
            if (!urlType || (urlType.flags & (TypeFlags.Any | TypeFlags.Never)) ||
                !checker.isTypeAssignableTo(urlType, checker.getStringType()) || expr.arguments.length > 2 ||
                (init && (!optionTypeAllowed || invalidProperty))) {
              report("KLOG0020", expr, "fetch requires a string URL and options limited to method, headers and string body.");
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
          }
          const isAbortWrapper = info.builtin === "withAbort" || info.builtin === "withScopeAbort";
          const args = expr.arguments.map((a, idx) => {
            const isCallback = (info.builtin === "withAbort" && idx === 1) || (info.builtin === "withScopeAbort" && idx === 0);
            if (isAbortWrapper && isCallback) abortScopeDepth++;
            const lowered = lowerExpr(a);
            if (isAbortWrapper && isCallback) abortScopeDepth--;
            return lowered;
          });
          const sig = checker.getResolvedSignature(expr);
          const inferredTypeArgs = checker.getTypeArgumentsForResolvedSignature(sig).map(t => resolveType(t, expr));
          if (info.builtin === "invoke" && (
            expr.typeArguments?.length !== 3 || inferredTypeArgs.length !== 3 ||
            !inferredTypeArgs.every(t => isJsonType(t))
          )) {
            report("KLOG0021", expr, "invoke requires explicit JSON-compatible argument, result and error types.");
          }
          if (info.builtin === "jsonDecode") {
            const targetTy = inferredTypeArgs[0];
            if (!targetTy || targetTy.kind === "unknown" || targetTy.kind === "function" || targetTy.kind === "map" || targetTy.kind === "set" || targetTy.kind === "abortSignal" || targetTy.kind === "abortController" || targetTy.kind === "promise") {
              report("KLOG0015", expr, `Operation jsonDecode() is not supported for type ${targetTy?.kind ?? "unknown"}.`);
            }
          }
          const retType = resolveType(checker.getTypeAtLocation(expr), expr);
          return {
            kind: "call",
            callee: globalFetch ? { kind: "ident", name: "fetch", type: { kind: "unknown" }, span: spanOf(expr.expression) } : lowerExpr(expr.expression),
            typeArgs: inferredTypeArgs,
            args,
            builtin: info.builtin,
            effects: {
              async: Boolean(info.async),
              canThrow: Boolean(info.canThrow),
              cancellable: Boolean(info.cancellable),
            },
            type: retType,
            span: spanOf(expr),
          };
        }
        // KILN-19a граница: любой другой глобальный идентификатор из стандартной библиотеки TS —
        // встроенная функция JS вне каталога.
        if (isDefaultLibSymbol(tsSym)) {
          reportBuiltinMiss(expr.expression.text, expr);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
      }

      // Static namespace calls: Date.*, Math.*, Number.*, Array.from
      if (ast.isPropertyAccessExpression(expr.expression) && ast.isIdentifier(expr.expression.expression)) {
        const nsName = expr.expression.expression.text;
        const methodName = expr.expression.name.text;
        const nsSym = checker.getSymbolAtLocation(expr.expression.expression);
        if (nsName === "console" && isGlobalSymbol(nsSym, "console")) {
          return lowerConsoleCall(expr, methodName);
        }
        if (nsName === "Date" && methodName === "now" && isGlobalSymbol(nsSym, "Date")) {
          if (checkBuiltinArity("Date.now", "Date.now", expr.arguments.length, expr)) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          return {
            kind: "call",
            callee: { kind: "ident", name: "now", type: { kind: "unknown" }, span: spanOf(expr.expression) },
            typeArgs: [],
            args: [],
            builtin: "now",
            effects: { async: false, canThrow: false, cancellable: false },
            type: { kind: "number" },
            span: spanOf(expr),
          };
        }
        if (nsName === "Date" && isGlobalSymbol(nsSym, "Date")) {
          report("KLOG0013", expr, "Date and Date.parse are not supported; use the Kiln time API.");
          return { kind: "numberLiteral", value: 0, type: { kind: "number" }, span: spanOf(expr) };
        }
        if (nsName === "Promise" && isGlobalSymbol(nsSym, "Promise")) {
          const pMap: Record<string, JsBuiltinId> = {
            all: "Promise.all",
            race: "Promise.race",
            allSettled: "Promise.allSettled",
          };
          const builtin = pMap[methodName];
          if (builtin) {
            const promiseId = catalogId(`Promise.${methodName}`);
            if (promiseId && checkBuiltinArity(promiseId, `Promise.${methodName}`, expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const args = expr.arguments.map(a => lowerExpr(a));
            let retType = resolveType(checker.getTypeAtLocation(expr), expr);
            // Normalize homogeneous tuple result of Promise.all / Promise.allSettled to array
            if ((builtin === "Promise.all" || builtin === "Promise.allSettled") && retType.kind === "promise" && retType.value.kind === "tuple" && retType.value.elements.length > 0) {
              const first = retType.value.elements[0];
              const allSame = retType.value.elements.every(el => JSON.stringify(el) === JSON.stringify(first));
              if (allSame) {
                retType = { kind: "promise", value: { kind: "array", element: first } };
              }
            }
            return {
              kind: "call",
              callee: { kind: "ident", name: `Promise.${methodName}`, type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin,
              effects: { async: true, canThrow: true, cancellable: true },
              type: retType,
              span: spanOf(expr),
            };
          }
          report("KLOG0015", expr, `Operation Promise.${methodName}() is not supported for type Promise.`);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (nsName === "Array" && isGlobalSymbol(nsSym, "Array")) {
          if (methodName === "from") {
            const arrayFromId = catalogId("Array.from");
            if (arrayFromId && checkBuiltinArity(arrayFromId, "Array.from", expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const [source, mapper] = expr.arguments;
            const length = source && ast.isObjectLiteralExpression(source) && source.properties.length === 1
              ? source.properties[0] : undefined;
            const lengthValue = length && ast.isPropertyAssignment(length) && length.name.getText() === "length" ? length.initializer
              : length && ast.isShorthandPropertyAssignment(length) && length.name.getText() === "length" ? length.name
              : undefined;
            const reportFrom = (message: string): LogicExpr => {
              report("KLOG0023", expr, message);
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            };
            const shape = "Hint: Array.from({ length: n }, (_, i) => …).";
            if (lengthValue && !mapper) return reportFrom(`Built-in Array.from({ length }) needs a callback. ${shape}`);
            if (mapper) {
              if (!lengthValue) return reportFrom(`Built-in Array.from() takes a callback only with { length }. ${shape}`);
              const callback = callbackShape(mapper);
              if (callback.rest || callback.params > 2) return reportFrom("Built-in Array.from() callback accepts at most 2 parameters without rest.");
              if (callback.async) return reportFrom("Built-in Array.from() callback cannot be async; use a for…of loop with await.");
              if (readsFirstParameter(mapper)) return reportFrom(`Built-in Array.from() callback cannot read its first parameter. ${shape}`);
            }
            const args = mapper ? [lowerExpr(lengthValue as ast.Expression), lowerExpr(mapper)] : expr.arguments.map(a => lowerExpr(a));
            const retType = resolveType(checker.getTypeAtLocation(expr), expr);
            return {
              kind: "call",
              callee: { kind: "ident", name: "Array.from", type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin: "Array.from",
              effects: { async: false, canThrow: false, cancellable: false },
              type: retType,
              span: spanOf(expr),
            };
          }
          // KILN-19a граница: прочие статические вызовы Array вне каталога.
          reportBuiltinMiss(`Array.${methodName}`, expr);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (nsName === "JSON" && isGlobalSymbol(nsSym, "JSON")) {
          if (methodName === "parse") {
            report("KLOG0015", expr, "Operation JSON.parse() is not supported for type JSON; use jsonDecode<T>(text) from @plasma-media/kiln.");
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          if (methodName === "stringify") {
            const stringifyId = catalogId("JSON.stringify");
            if (stringifyId && checkBuiltinArity(stringifyId, "JSON.stringify", expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const args = expr.arguments.map(a => lowerExpr(a));
            return {
              kind: "call",
              callee: { kind: "ident", name: "JSON.stringify", type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: args[0] ? [args[0].type] : [],
              args,
              builtin: "JSON.stringify",
              effects: { async: false, canThrow: false, cancellable: false },
              type: { kind: "string" },
              span: spanOf(expr),
            };
          }
          report("KLOG0015", expr, `Operation JSON.${methodName}() is not supported for type JSON.`);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (nsName === "Object" && isGlobalSymbol(nsSym, "Object")) {
          if (methodName === "assign") return lowerObjectAssign(expr);
          const objMap: Record<string, JsBuiltinId> = {
            keys: "Object.keys",
            values: "Object.values",
            entries: "Object.entries",
            fromEntries: "Object.fromEntries",
          };
          const builtin = objMap[methodName];
          if (builtin) {
            const objectId = catalogId(`Object.${methodName}`);
            if (objectId && checkBuiltinArity(objectId, `Object.${methodName}`, expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const args = expr.arguments.map(a => lowerExpr(a));
            const subject = args[0] ? unwrapNullable(args[0].type).kind : "unknown";
            // У массива и строки JS отдаёт индексы, у Map и Set — пусто; вторая цель этого не повторяет.
            if (builtin !== "Object.fromEntries" && subject !== "record" && subject !== "dict") {
              report("KLOG0023", expr, `Built-in Object.${methodName}() accepts a record or a dictionary; got ${subject}.`);
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            let retType = resolveType(checker.getTypeAtLocation(expr), expr);
            if (builtin === "Object.fromEntries" && retType.kind === "record" && retType.fields.length === 0) {
              // Infer dict value type from entries argument
              const a0 = args[0]?.type;
              const valTy: LogicType =
                a0?.kind === "array" && a0.element.kind === "tuple" && a0.element.elements[1]
                  ? a0.element.elements[1]
                  : a0?.kind === "map"
                    ? a0.value
                    : { kind: "unknown" };
              retType = { kind: "dict", value: valTy };
            }
            return {
              kind: "call",
              callee: { kind: "ident", name: `Object.${methodName}`, type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin,
              effects: { async: false, canThrow: false, cancellable: false },
              type: retType,
              span: spanOf(expr),
            };
          }
          report("KLOG0015", expr, `Operation Object.${methodName}() is not supported for type Object.`);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (nsName === "String" && isGlobalSymbol(nsSym, "String")) {
          if (methodName === "fromCharCode") {
            const args = expr.arguments.map(a => lowerExpr(a));
            return {
              kind: "call",
              callee: { kind: "ident", name: "String.fromCharCode", type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin: "String.fromCharCode",
              effects: { async: false, canThrow: false, cancellable: false },
              type: { kind: "string" },
              span: spanOf(expr),
            };
          }
          reportBuiltinMiss(`String.${methodName}`, expr);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (nsName === "Number" && isGlobalSymbol(nsSym, "Number")) {
          if (methodName === "parseInt" || methodName === "parseFloat") {
            const numParseId = catalogId(`Number.${methodName}`);
            if (numParseId && checkBuiltinArity(numParseId, `Number.${methodName}`, expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const args = expr.arguments.map(a => lowerExpr(a));
            return {
              kind: "call",
              callee: { kind: "ident", name: `Number.${methodName}`, type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin: `Number.${methodName}` as JsBuiltinId,
              effects: { async: false, canThrow: false, cancellable: false },
              type: { kind: "number" },
              span: spanOf(expr),
            };
          }
          const map: Record<string, JsBuiltinId> = {
            isNaN: "Number.isNaN",
            isFinite: "Number.isFinite",
            isInteger: "Number.isInteger",
          };
          const builtin = map[methodName];
          if (builtin) {
            const numId = catalogId(`Number.${methodName}`);
            if (numId && checkBuiltinArity(numId, `Number.${methodName}`, expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const args = expr.arguments.map(a => lowerExpr(a));
            return {
              kind: "call",
              callee: { kind: "ident", name: `Number.${methodName}`, type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin,
              effects: { async: false, canThrow: false, cancellable: false },
              type: { kind: "boolean" },
              span: spanOf(expr),
            };
          }
          // KILN-19a граница: прочие статические вызовы Number вне каталога.
          reportBuiltinMiss(`Number.${methodName}`, expr);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (nsName === "Math" && isGlobalSymbol(nsSym, "Math")) {
          const map: Record<string, JsBuiltinId> = {
            floor: "Math.floor",
            ceil: "Math.ceil",
            round: "Math.round",
            abs: "Math.abs",
            min: "Math.min",
            max: "Math.max",
            trunc: "Math.trunc",
            sign: "Math.sign",
            sqrt: "Math.sqrt",
            pow: "Math.pow",
            log: "Math.log",
            exp: "Math.exp",
            clz32: "Math.clz32",
            random: "Math.random",
            sin: "Math.sin",
            cos: "Math.cos",
          };
          const builtin = map[methodName];
          if (builtin) {
            const mathId = catalogId(`Math.${methodName}`);
            if (mathId && checkBuiltinArity(mathId, `Math.${methodName}`, expr.arguments.length, expr)) {
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            const args = expr.arguments.map(a => lowerExpr(a));
            return {
              kind: "call",
              callee: { kind: "ident", name: `Math.${methodName}`, type: { kind: "unknown" }, span: spanOf(expr.expression) },
              typeArgs: [],
              args,
              builtin,
              effects: { async: false, canThrow: false, cancellable: false },
              type: { kind: "number" },
              span: spanOf(expr),
            };
          }
          // KILN-19a граница: прочие статические вызовы Math вне каталога.
          reportBuiltinMiss(`Math.${methodName}`, expr);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
      }

      // Method calls: obj.method(...) or obj?.method(...)
      // If a UI fragment overrides the property access (e.g. `props.onClose` -> `__kiln_prop_onClose()`),
      // skip method-call lowering so we never inspect the whole `props` record (which may carry `children?: Children`).
      const overriddenCallee = ast.isPropertyAccessExpression(expr.expression)
        ? fragments?.overrideExpression?.(expr.expression, fragmentContext)
        : undefined;
      if (!overriddenCallee && ast.isPropertyAccessExpression(expr.expression)) {
        const obj = lowerExpr(expr.expression.expression);
        const method = expr.expression.name.text;
        const optional = isOptionalAccess(expr.expression);
        const baseType = unwrapNullable(obj.type);
        if (baseType.kind === "record" && baseType.id === "KilnQueryClient" && KILN_QUERY_METHODS.has(method) && !optional) {
          const sig = checker.getResolvedSignature(expr);
          const type = resolveType(checker.getTypeAtLocation(expr), expr);
          return {
            kind: "call", callee: obj, args: expr.arguments.map(a => lowerExpr(a)),
            typeArgs: checker.getTypeArgumentsForResolvedSignature(sig).map(t => resolveType(t, expr)),
            builtin: "queryMethod", method,
            effects: { async: type.kind === "promise", canThrow: true, cancellable: type.kind === "promise" },
            type, span: spanOf(expr),
          };
        }
        if (baseType.kind === "record" && baseType.id === "KilnFetchResponse") {
          const sig = checker.getResolvedSignature(expr);
          const typeArgs = checker.getTypeArgumentsForResolvedSignature(sig).map(t => resolveType(t, expr));
          if (optional || expr.arguments.length || !["text", "json"].includes(method) ||
              (method === "json" && (!typeArgs[0] || !isJsonType(typeArgs[0])))) {
            report("KLOG0020", expr, "Only text() and typed json<T>() are supported.");
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          return {
            kind: "call", callee: obj, args: [obj], typeArgs,
            builtin: method === "text" ? "fetchText" : "fetchJson",
            effects: { async: true, canThrow: true, cancellable: true },
            type: resolveType(checker.getTypeAtLocation(expr), expr), span: spanOf(expr),
          };
        }
        if (baseType.kind === "record" && baseType.id === "KilnFetchHeaders") {
          if (optional || !["get", "has"].includes(method)) {
            report("KLOG0020", expr, "Only headers.get(name) and headers.has(name) are supported.");
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const args = expr.arguments.map(a => lowerExpr(a));
          const retType = resolveType(checker.getTypeAtLocation(expr), expr);
          return {
            kind: "methodCall", object: obj, optional, method, receiverKind: "record", args,
            ...(expr.questionDotToken ? { optionalCall: true } : {}),
            effects: { async: false, canThrow: false, cancellable: false }, type: retType, span: spanOf(expr),
          };
        }
        const args = expr.arguments.map(a => lowerExpr(a));
        const retType = resolveType(checker.getTypeAtLocation(expr), expr);
        const memberSym = checker.getSymbolAtLocation(expr.expression.name);

        if (baseType.kind === "promise" && (method === "then" || method === "catch" || method === "finally")) {
          report("KLOG0015", expr, `Operation ${method}() is not supported for type Promise; use await and try/catch.`);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        // KILN-19a граница: прочие методы Promise вне профиля.
        if (baseType.kind === "promise") {
          report("KLOG0023", expr, `Built-in Promise.${method}() is not supported by the Kiln profile.`);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        // KILN-19a граница: методы Error вне каталога (только свойство Error.message).
        if (baseType.kind === "error") {
          const errOwner = memberSym && isDefaultLibSymbol(memberSym) ? builtinOwnerOfMember(memberSym) ?? "Error" : "Error";
          reportBuiltinMiss(`${errOwner}.${method}()`, expr);
          return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
        }
        if (baseType.kind === "array") {
          let siteReported = false;
          if ((method === "sort" || method === "toSorted") && args.length === 0) {
            report("KLOG0015", expr, `Operation ${method}() without comparator is not supported for type Array.`);
            siteReported = true;
          }
          if (method === "reduce" && args.length < 2) {
            report("KLOG0015", expr, "Operation reduce() without initial value is not supported for type Array.");
            siteReported = true;
          }
          const arrOwner = memberSym && isDefaultLibSymbol(memberSym) ? builtinOwnerOfMember(memberSym) ?? "Array" : "Array";
          if (method === "flat" && expr.arguments[0] !== undefined &&
              !(ast.isNumericLiteral(expr.arguments[0]) && Number(expr.arguments[0].text) === 1)) {
            report("KLOG0023", expr, "Built-in Array.flat() supports depth 1 only. Hint: a.flat() or a.flat(1).");
            siteReported = true;
          }
          if (method === "splice" && expr.arguments.slice(0, 2).some(a => ast.isSpreadElement(a))) {
            report("KLOG0023", expr, "Built-in Array.splice() takes start and count as separate arguments; spread is supported in items only.");
            siteReported = true;
          }
          if (method === "join" && unwrapNullable(obj.type).kind === "array" && joinsObjects(obj.type)) {
            report("KLOG0023", expr, "Built-in Array.join() does not accept records, Map or Set elements. Hint: map them to strings first, or JSON.stringify(x).");
          }
          if (!siteReported && checkMethodBuiltin(arrOwner, method, expr, expr.arguments.length, expr.arguments[0])) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          return {
            kind: "methodCall",
            object: obj,
            optional,
            method,
            builtin: catalogId(`${arrOwner}.${method}`) ?? undefined,
            receiverKind: "array",
            args,
            effects: { async: false, canThrow: true, cancellable: false },
            type: retType,
            span: spanOf(expr),
          };
        }
        const receiverKind: "map" | "set" | "string" | "abortController" | "abortSignal" | null =
          isStringType(baseType)
            ? "string"
            : baseType.kind === "map" ||
                baseType.kind === "set" ||
                baseType.kind === "abortController" ||
                baseType.kind === "abortSignal"
              ? baseType.kind
              : null;
        if (receiverKind !== null) {
          // KILN-19a граница: приёмники — встроенные типы (string/map/set/abort*), их методы
          // проверяем по каталогу. Владелец-фолбэк по receiverKind — даже когда символ члена
          // не разрешился платформой (либы/платформа), иначе граница молча пропускается.
          const rkDefault = receiverKind === "string" ? "String" : receiverKind === "map" ? "Map" : receiverKind === "set" ? "Set" : receiverKind === "abortController" ? "AbortController" : "AbortSignal";
          const rkOwner = memberSym && isDefaultLibSymbol(memberSym)
            ? builtinOwnerOfMember(memberSym) ?? rkDefault
            : rkDefault;
          if (checkMethodBuiltin(rkOwner, method, expr, expr.arguments.length, expr.arguments[0])) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const canThrow = receiverKind === "abortSignal" && method === "throwIfAborted";
          return {
            kind: "methodCall",
            object: obj,
            optional,
            method,
            builtin: rkOwner !== null ? catalogId(`${rkOwner}.${method}`) ?? undefined : undefined,
            receiverKind,
            args,
            effects: { async: false, canThrow, cancellable: receiverKind === "abortSignal" },
            type: retType,
            span: spanOf(expr),
          };
        }
        // KILN-19a граница: примитивные приёмники с членами из стандартной библиотеки
        // ((12).toString(), true.toString()).
        const primOwner = primitiveOwnerOf(baseType);
        if (primOwner !== null && memberSym && isDefaultLibSymbol(memberSym)) {
          const primMemberOwner = builtinOwnerOfMember(memberSym) ?? primOwner;
          if (checkMethodBuiltin(primMemberOwner, method, expr, expr.arguments.length, expr.arguments[0])) {
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          if (primMemberOwner === "Number") {
            return {
              kind: "methodCall", object: obj, optional, method, builtin: catalogId(`Number.${method}`) ?? undefined,
              receiverKind: "number", args,
              effects: { async: false, canThrow: method === "toFixed", cancellable: false },
              type: retType, span: spanOf(expr),
            };
          }
        }
      }

      // Regular function call
      const callee = overriddenCallee ?? lowerExpr(expr.expression);
      // KILN-19a/б: b["push"](x) — элемент-доступ со строковым литералом уже понижен в
      // methodCall с аргументами (см. ElementAccessExpression); не оборачивать в call, иначе
      // аргументы дублируются и цель не компилируется.
      let named: ast.Expression = expr.expression;
      while (ast.isParenthesizedExpression(named)) named = named.expression;
      // `map.get(key)(x)` calls what the method returned, so it stays a call of its own.
      if (ast.isElementAccessExpression(named) && callee.kind === "methodCall" && callee.builtin !== undefined) return callee;
      const args = expr.arguments.map(a => lowerExpr(a));
      const sig = checker.getResolvedSignature(expr);
      const inferredTypeArgs = checker.getTypeArgumentsForResolvedSignature(sig).map(t => resolveType(t, expr));
      const signatureDecl = sig.declaration?.resolve() as { typeParameters?: readonly ast.TypeParameterDeclaration[] } | undefined;
      checkConstraints(signatureDecl?.typeParameters, inferredTypeArgs, expr);
      const retType = resolveType(checker.getTypeAtLocation(expr), expr);
      const isAsync = retType.kind === "promise";
      const cancellable = args.some(a => unwrapNullable(a.type).kind === "abortSignal");
      const omitted = !isAsync ? 0 : sig.hasRestParameter ? "rest" as const : Math.max(0, sig.getParameters().length - args.length);
      return {
        kind: "call",
        callee,
        typeArgs: inferredTypeArgs,
        args,
        ...(unnamedByArguments(sig, expr.arguments.length) ? { explicitTypes: true as const } : {}),
        ...(omitted ? { omitted } : {}),
        ...(expr.questionDotToken ? { optionalCall: true } : {}),
        effects: { async: isAsync, canThrow: true, cancellable },
        type: retType,
        span: spanOf(expr),
      };
    }

    if (ast.isPropertyAccessExpression(expr)) {
      if (ast.isIdentifier(expr.expression) && isGlobalObjectIdent(expr.expression)) {
        const prop = expr.name.text;
        if (prop === "Date") {
          report("KLOG0013", expr, "Date and Date.parse are not supported; use the Kiln time API.");
        } else if (prop === "Proxy") {
          report("KLOG0008", expr, "Proxy is not supported in the Kiln logic profile.");
        } else if (prop === "eval" || prop === "Function") {
          report("KLOG0009", expr, `Dynamic code evaluation (${prop}) is not supported.`);
        } else {
          report("KLOG0014", expr, `Construct ${expr.expression.text}.${prop} is not supported in the Kiln logic profile.`);
        }
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      if (ast.isIdentifier(expr.expression) && expr.expression.text === "Math" &&
          isGlobalSymbol(checker.getSymbolAtLocation(expr.expression), "Math")) {
        const mathConsts: Record<string, number> = {
          PI: Math.PI,
          E: Math.E,
          LN2: Math.LN2,
          LN10: Math.LN10,
          SQRT2: Math.SQRT2,
        };
        if (Object.hasOwn(mathConsts, expr.name.text)) {
          return { kind: "numberLiteral", value: mathConsts[expr.name.text], type: { kind: "number" }, span: spanOf(expr) };
        }
      }
      if (ast.isIdentifier(expr.expression) && expr.expression.text === "Number" &&
          isGlobalSymbol(checker.getSymbolAtLocation(expr.expression), "Number")) {
        const numConsts: Record<string, number> = {
          MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER,
          MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
          POSITIVE_INFINITY: Number.POSITIVE_INFINITY,
          NEGATIVE_INFINITY: Number.NEGATIVE_INFINITY,
          NaN: Number.NaN,
        };
        if (Object.hasOwn(numConsts, expr.name.text)) {
          return { kind: "numberLiteral", value: numConsts[expr.name.text], type: { kind: "number" }, span: spanOf(expr) };
        }
      }
      const object = lowerExpr(expr.expression);
      const property = expr.name.text;
      const optional = isOptionalAccess(expr);
      const baseType = unwrapNullable(object.type);
      if (baseType.kind === "dict") {
        const key: LogicExpr = { kind: "stringLiteral", value: property, type: { kind: "string" }, span: spanOf(expr.name) };
        return lowerIndexRead(expr, object, key, optional, resolveType(checker.getTypeAtLocation(expr), expr));
      }
      if (baseType.kind === "record" && baseType.id === "KilnFetchResponse" &&
          !["status", "ok", "headers"].includes(property)) {
        report("KLOG0020", expr, "Only status, ok and headers are supported response properties.");
        return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
      }
      // KILN-19a граница: чтение значений встроенных JS — только свойства каталога;
      // ссылки на методы/статические/глобальные без вызова — KLOG0023.
      if (baseType.kind !== "settledResult") {
        const memberSym = checker.getSymbolAtLocation(expr.name);
        const owner = memberSym && isDefaultLibSymbol(memberSym)
          ? builtinOwnerOfMember(memberSym) ?? (baseType.kind === "error" ? "Error" : primitiveOwnerOf(baseType))
          : baseType.kind === "error" ? "Error" : null;
        if (owner !== null) {
          const id = catalogId(`${owner}.${property}`);
          const spec: JsBuiltinSpec | undefined = id ? JS_CATALOG[id] : undefined;
          if (!spec || spec.kind !== "property") {
            const hint = hintFor([`${owner}.${property}`, property]) ?? (spec ? `x => ${owner}.${property}(x)` : undefined);
            let msg = `Built-in ${owner}.${property} is not supported by the Kiln profile.`;
            if (spec) msg += " Reference without call is not supported.";
            if (hint) msg += ` Hint: ${hint}.`;
            report("KLOG0023", expr, msg);
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
        }
      }
      const narrowed = narrowedPath(expr);
      const type =
        baseType.kind === "settledResult" && property === "reason"
          ? ({ kind: "unknown" } as LogicType)
          : baseType.kind === "settledResult" && property === "value"
            ? baseType.value
            : narrowed ?? resolveType(checker.getTypeAtLocation(expr), expr);
      const receiverKind = isStringType(baseType)
        ? "string"
        : baseType.kind === "array" ||
            baseType.kind === "map" ||
            baseType.kind === "set" ||
            baseType.kind === "union" ||
            baseType.kind === "abortController" ||
            baseType.kind === "abortSignal" ||
            baseType.kind === "error"
          ? baseType.kind
          : "record";
      return { kind: "member", object, property, optional, receiverKind,
        ...(narrowed?.kind === "record" ? { narrowedRecordName: narrowed.name } : {}), type, span: spanOf(expr) };
    }

    if (ast.isElementAccessExpression(expr)) {
      const object = lowerExpr(expr.expression);
      const optional = isOptionalAccess(expr);
      // KILN-19a граница: строковый литерал-индекс на встроенном приёмнике —
      // a["length"] → member-узел, a["push"](1) → methodCall, вне каталога → KLOG0023.
      const arg = expr.argumentExpression;
      if (ast.isStringLiteral(arg) && /^[A-Za-z_$][\w$]*$/.test(arg.text)) {
        const name = arg.text;
        const baseType = unwrapNullable(object.type);
        const owner = builtinReceiverOwner(baseType);
        if (owner !== null) {
          const callParent = expr.parent !== undefined && ast.isCallExpression(expr.parent) && expr.parent.expression === expr ? expr.parent : null;
          const id = catalogId(`${owner}.${name}`);
          const spec: JsBuiltinSpec | undefined = id ? JS_CATALOG[id] : undefined;
          if (callParent !== null) {
            if (spec && spec.kind === "method") {
              const callType = resolveType(checker.getTypeAtLocation(expr), expr);
              if (!checkMethodBuiltin(owner, name, callParent, callParent.arguments.length, callParent.arguments[0])) {
                const elemReceiverKind = owner === "Number" ? "number" : baseType.kind === "array" ? "array" : baseType.kind === "map" ? "map" : baseType.kind === "set" ? "set" : baseType.kind === "abortController" ? "abortController" : baseType.kind === "abortSignal" ? "abortSignal" : "string";
                return {
                  kind: "methodCall", object, optional, method: name,
                  builtin: catalogId(`${owner}.${name}`) ?? undefined,
                  receiverKind: elemReceiverKind,
                  args: callParent.arguments.map(a => lowerExpr(a)),
                  effects: { async: false, canThrow: baseType.kind === "array", cancellable: baseType.kind === "abortSignal" },
                  type: callType, span: spanOf(expr),
                };
              }
              return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
            }
            reportBuiltinMiss(`${owner}.${name}()`, expr);
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          if (!spec || spec.kind !== "property") {
            reportBuiltinMiss(`${owner}.${name}`, expr);
            return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
          }
          const memberType = resolveType(checker.getTypeAtLocation(expr), expr);
          const elemMemberKind = baseType.kind === "array" ? "array" : baseType.kind === "map" ? "map" : baseType.kind === "set" ? "set" : baseType.kind === "union" ? "union" : baseType.kind === "abortController" ? "abortController" : baseType.kind === "abortSignal" ? "abortSignal" : baseType.kind === "error" ? "error" : isStringType(baseType) ? "string" : "record";
          return { kind: "member", object, property: name, optional, receiverKind: elemMemberKind, type: memberType, span: spanOf(expr) };
        }
      }
      const index = lowerExpr(arg);
      const type = resolveType(checker.getTypeAtLocation(expr), expr);
      return lowerIndexRead(expr, object, index, optional, type);
    }

    if (ast.isObjectLiteralExpression(expr)) return lowerObjectParts(expr, [], expr);

    if (ast.isSpreadElement(expr)) {
      const inner = lowerExpr(expr.expression);
      return { kind: "spread", expr: inner, type: inner.type, span: spanOf(expr) };
    }

    if (ast.isArrayLiteralExpression(expr)) {
      let contextual = contextualType(expr);
      // KILN-32: `return [value, toggle] as const` своего хука — кортеж, а не список.
      if (insideHook && ast.isAsExpression(expr.parent)) {
        const asConst = checker.getTypeAtLocation(expr.parent);
        if (isFixedTuple(asConst)) contextual = asConst;
      }
      if (contextual && checker.isTupleType(contextual) && expr.elements.every(el => !ast.isSpreadElement(el))) {
        const ctxResolved = resolveType(contextual, expr);
        if (ctxResolved.kind === "tuple") {
          const elements = expr.elements.map(el => lowerExpr(el));
          return { kind: "tupleLiteral", elements, type: ctxResolved, span: spanOf(expr) };
        }
      }
      const elements = expr.elements.map(el => {
        if (ast.isSpreadElement(el)) {
          return { value: lowerExpr(el.expression), spread: true };
        }
        return { value: lowerExpr(el), spread: false };
      });
      // Под ожиданием кортежа, который не пара и не тройка, литерал — обычный список.
      const useContextual = contextual && (checker.isArrayType(contextual) || (checker.isTupleType(contextual) && !isFixedTuple(contextual)))
        ? contextual : undefined;
      const own = useContextual ?? checker.getTypeAtLocation(expr);
      const beside = saysNothing(own) ? neighbourType(expr) : undefined;
      const type = resolveType(beside && checker.isArrayType(beside) ? beside : own, expr);
      return { kind: "arrayLiteral", elements, type, span: spanOf(expr) };
    }

    if (ast.isArrowFunction(expr) || ast.isFunctionExpression(expr)) {
      if (expr.typeParameters?.length) {
        report("KLOG0014", expr, "Construct generic function value is not supported: on Android a function value has no type parameters. Hint: declare it with function and pass x => f(x), or remove the type parameter.");
      }
      const fnScope = pushScope("function");
      const { params, preamble } = lowerParams(expr.parameters);
      let queryCallback = false;
      // Литерал настроек без аннотации: типы колбэкам берутся из его собственной формы.
      if (ast.isPropertyAssignment(expr.parent) && ast.isObjectLiteralExpression(expr.parent.parent) &&
          !contextualType(expr.parent.parent) && expr.parent.name.getText(source) === "getNextPageParam") {
        const shape = resolveType(checker.getTypeAtLocation(expr.parent.parent), expr.parent.parent);
        if (shape.kind === "record" && shape.id === "KilnUiInfiniteQueryOptions") {
          queryCallback = true;
          const [page, param] = shape.typeArgs;
          const expected: LogicType[] = [page, { kind: "array", element: page }, param, { kind: "array", element: param }];
          for (let i = params.length; i < expected.length; i++) {
            params.push({ name: `__kiln_unused_${i}`, symbolId: -1, type: expected[i], optional: false, span: spanOf(expr) });
          }
        }
      }
      if (ast.isPropertyAssignment(expr.parent) && ast.isObjectLiteralExpression(expr.parent.parent)) {
        const contextualRecord = contextualType(expr.parent.parent);
        const recordName = contextualRecord ? getSymbolName(contextualRecord) : undefined;
        // Значение `UiQueryOptions` — запись `KilnUiQueryOptions` рантайма; литерал прямо в `useQuery({…})`
        // разбирается полями, и у рантайма для его колбэков свои перегрузки.
        const direct = ast.isCallExpression(expr.parent.parent.parent);
        if (recordName && (KILN_QUERY_RECORDS.has(recordName) || !direct && KILN_QUERY_RECORDS.has(`Kiln${recordName}`))) {
          queryCallback = true;
          const contextual = contextualType(expr);
          const signature = contextual?.isUnionType()
            ? contextual.getTypes().flatMap(t => t.getCallSignatures())[0]
            : contextual?.getCallSignatures()[0];
          const expected = signature?.getParameters() ?? [];
          for (let i = params.length; i < expected.length; i++) {
            const type = resolveType(checker.getTypeOfSymbolAtLocation(expected[i], expr), expr);
            params.push({ name: `__kiln_unused_${i}`, symbolId: -1, type, optional: false, span: spanOf(expr) });
          }
        }
      }
      const explicitAsync = Boolean(expr.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword));
      const fnTsType = checker.getTypeAtLocation(expr);
      const sig = fnTsType.getCallSignatures()[0];
      const retTs = sig ? checker.getReturnTypeOfSignature(sig) : checker.getVoidType();
      const rawRet = resolveType(retTs, expr);
      // Колбэк запроса и именованная стрелка с промисом ждут его и без `async`.
      const named = ast.isVariableDeclaration(expr.parent) ||
        ast.isPropertyAssignment(expr.parent) && expr.parent.name.getText(source) === "queryFn";
      const isAsync = queryCallback || named ? promises(expr, rawRet) : explicitAsync;
      const returnType = isAsync && rawRet.kind === "promise" ? rawRet.value : rawRet;

      const hasAbortParam = isAsync && params.some(p => unwrapNullable(p.type).kind === "abortSignal");
      if (hasAbortParam) abortScopeDepth++;
      let body: Extract<LogicExpr, { kind: "arrowFn" }>["body"];
      let bodyStmts: LogicStmt[] = [];
      if (ast.isBlock(expr.body)) {
        bodyStmts = [...preamble, ...expr.body.statements.map(s => lowerStmt(s)).filter((s): s is LogicStmt => s !== null)];
        body = { kind: "block", statements: bodyStmts };
      } else {
        const lowered = lowerExpr(expr.body);
        const bodyExpr = isAsync ? settled(lowered) : lowered;
        if (preamble.length > 0) {
          bodyStmts = [...preamble, { kind: "return", value: bodyExpr, span: bodyExpr.span }];
          body = { kind: "block", statements: bodyStmts };
        } else {
          body = { kind: "expr", expr: bodyExpr };
        }
      }
      if (hasAbortParam) abortScopeDepth--;
      popScope();

      const effects = computeEffects(isAsync, params, bodyStmts, body.kind === "expr" ? body.expr : undefined);
      const type: LogicType = {
        kind: "function",
        typeParams: [],
        params: params.map(p => ({ name: p.name, type: p.type, optional: p.optional })),
        returnType,
        async: isAsync,
      };
      return { kind: "arrowFn", params, returnType, effects, scopeId: fnScope, body, type, span: spanOf(expr) };
    }

    report("KLOG0014", expr, `Construct ${ast.SyntaxKind[expr.kind]} is not supported in the Kiln logic profile.`);
    return { kind: "nullLiteral", type: { kind: "null" }, span: spanOf(expr) };
  }

  /** Колбэки запроса без `async`, которые всё равно ждут свой промис. */
  const implicitAsync = new Set<ast.Node>();
  /** `async` или функция, отдающая промис: обе приостанавливаемые и сразу дают значение. */
  function promises(node: ast.ArrowFunction | ast.FunctionExpression | ast.FunctionDeclaration, result: LogicType): boolean {
    if (node.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword)) return true;
    if (result.kind !== "promise") return false;
    implicitAsync.add(node);
    return true;
  }
  function settled(value: LogicExpr): LogicExpr {
    return value.type.kind === "promise" ? { kind: "await", expr: value, type: value.type.value, span: value.span } : value;
  }
  function returnsFromAsync(node: ast.Node): boolean {
    for (let owner = node.parent; owner; owner = owner.parent) {
      if (ast.isArrowFunction(owner) || ast.isFunctionExpression(owner) || ast.isFunctionDeclaration(owner)) {
        return implicitAsync.has(owner) || Boolean(owner.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword));
      }
      if (ast.isMethodDeclaration(owner)) return Boolean(owner.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword));
    }
    return false;
  }
  function insideTry(node: ast.Node): boolean {
    for (let owner = node.parent; owner && !ast.isArrowFunction(owner) && !ast.isFunctionDeclaration(owner) && !ast.isFunctionExpression(owner); owner = owner.parent) {
      if (ast.isTryStatement(owner)) return true;
    }
    return false;
  }

  function computeEffects(isAsync: boolean, params: LogicParam[], stmts: LogicStmt[], expr?: LogicExpr): CallEffects {
    let canThrow = false;
    let cancellable = params.some(p => unwrapNullable(p.type).kind === "abortSignal");

    function walkExpr(e: LogicExpr): void {
      switch (e.kind) {
        case "call":
          if (e.effects.canThrow) canThrow = true;
          if (e.effects.cancellable) cancellable = true;
          walkExpr(e.callee);
          e.args.forEach(walkExpr);
          break;
        case "methodCall":
          if (e.effects.canThrow) canThrow = true;
          if (e.effects.cancellable) cancellable = true;
          walkExpr(e.object);
          e.args.forEach(walkExpr);
          break;
        case "binary":
          if (e.isIntOp && (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%")) canThrow = true;
          walkExpr(e.left);
          walkExpr(e.right);
          break;
        case "unary":
          if (e.isIntOp && e.op === "-") canThrow = true;
          walkExpr(e.operand);
          break;
        case "logical":
        case "nullish":
          walkExpr(e.left);
          walkExpr(e.right);
          break;
        case "conditional":
          walkExpr(e.condition);
          walkExpr(e.whenTrue);
          walkExpr(e.whenFalse);
          break;
        case "assign":
          if (e.isIntOp && e.op !== "=") canThrow = true;
          walkExpr(e.target);
          walkExpr(e.value);
          break;
        case "update":
          if (e.isIntOp) canThrow = true;
          walkExpr(e.operand);
          break;
        case "member":
          walkExpr(e.object);
          break;
        case "index":
          walkExpr(e.object);
          walkExpr(e.index);
          break;
        case "objectLiteral":
          e.parts.forEach(p => { if (p.kind === "entry") walkExpr(p.key); walkExpr(p.value); });
          break;
        case "arrayLiteral":
          e.elements.forEach(el => walkExpr(el.value));
          break;
        case "tupleLiteral":
          e.elements.forEach(walkExpr);
          break;
        case "spread":
          walkExpr(e.expr);
          break;
        case "template":
          e.expressions.forEach(walkExpr);
          break;
        case "await":
          cancellable = true;
          walkExpr(e.expr);
          break;
        case "newMap":
          if (e.entries) walkExpr(e.entries);
          break;
        case "newSet":
          if (e.values) walkExpr(e.values);
          break;
        case "newError":
          walkExpr(e.message);
          break;
        default:
          break;
      }
    }

    function walkStmt(s: LogicStmt): void {
      switch (s.kind) {
        case "throw":
          canThrow = true;
          walkExpr(s.value);
          break;
        case "block":
          s.statements.forEach(walkStmt);
          break;
        case "varDecl":
          walkExpr(s.init);
          break;
        case "expr":
          walkExpr(s.expr);
          break;
        case "return":
          if (s.value) walkExpr(s.value);
          break;
        case "if":
          walkExpr(s.condition);
          walkStmt(s.thenBranch);
          if (s.elseBranch) walkStmt(s.elseBranch);
          break;
        case "switch":
          walkExpr(s.discriminant);
          s.cases.forEach(c => {
            if (c.test) walkExpr(c.test);
            c.statements.forEach(walkStmt);
          });
          break;
        case "while":
          walkExpr(s.condition);
          walkStmt(s.body);
          break;
        case "for":
          if (s.init) walkStmt(s.init);
          if (s.condition) walkExpr(s.condition);
          s.update?.forEach(walkExpr);
          walkStmt(s.body);
          break;
        case "forOf":
          walkExpr(s.iterable);
          walkStmt(s.body);
          break;
        case "try":
          s.tryBlock.forEach(walkStmt);
          if (s.catchClause) s.catchClause.body.forEach(walkStmt);
          if (s.finallyBlock) s.finallyBlock.forEach(walkStmt);
          break;
        default:
          break;
      }
    }

    stmts.forEach(walkStmt);
    if (expr) walkExpr(expr);
    return { async: isAsync, canThrow, cancellable };
  }

  const fragmentContext: LogicLowering = {
    expression: lowerExpr,
    statement: lowerStmt,
    type: node => resolveType(checker.getTypeAtLocation(node), node),
    typeFor: resolveType,
    parameters: lowerParams,
    scope(run) {
      pushScope("function");
      try { return run(); } finally { popScope(); }
    },
    inTopLevelFunction: () => topLevelFnDepth > 0,
    forward: (symbolId: number) => forwardSymbols.includes(symbolId),
  };

  /**
   * The Kiln API is called by its name where it is written: there is no value to pass on. A reference which is not a
   * call would be printed as `flush` or `::flush` with nothing to import it from.
   */
  function checkKilnReferences(): void {
    const imported = new Map<string, { symbol: number; name: string }>();
    const fail = (node: ast.Node, message: string) => report("KLOG0014", node, message);
    const reference = (node: ast.Node, name: string) =>
      fail(node, `Construct reference to ${name} without calling it is not supported: the Kiln API is called where it is written. Hint: () => ${name}(…).`);
    for (const stmt of source.statements) {
      if (ast.isImportDeclaration(stmt) && ast.isStringLiteral(stmt.moduleSpecifier) && ALLOWED_KILN_IMPORTS.has(stmt.moduleSpecifier.text)) {
        const clause = stmt.importClause;
        if (!clause || clause.phaseModifier === ast.SyntaxKind.TypeKeyword) continue;
        const bindings = clause.namedBindings;
        if (clause.name || bindings && ast.isNamespaceImport(bindings)) {
          fail(clause.name ?? (bindings as ast.NamespaceImport).name,
            'Construct namespace or default import of @plasma-media/kiln is not supported. Hint: import { name } from "@plasma-media/kiln".');
        }
        if (bindings && ast.isNamedImports(bindings)) {
          for (const el of bindings.elements) {
            const symbol = el.isTypeOnly ? undefined : checker.getSymbolAtLocation(el.name);
            if (symbol) imported.set(el.name.text, { symbol: symbol.id, name: (el.propertyName ?? el.name).text });
          }
        }
      }
    }
    for (const stmt of source.statements) {
      if (!ast.isExportDeclaration(stmt) || stmt.isTypeOnly) continue;
      const from = stmt.moduleSpecifier && ast.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : undefined;
      if (from !== undefined && !ALLOWED_KILN_IMPORTS.has(from)) continue;
      if (!stmt.exportClause || !ast.isNamedExports(stmt.exportClause)) {
        if (from !== undefined) fail(stmt, "Construct export * of @plasma-media/kiln is not supported. Hint: import from @plasma-media/kiln where it is used.");
        continue;
      }
      for (const el of stmt.exportClause.elements) {
        const local = (el.propertyName ?? el.name).text;
        const name = from !== undefined ? local : imported.get(local)?.name;
        if (name === undefined || el.isTypeOnly) continue;
        const target = checker.getSymbolAtLocation(el.propertyName ?? el.name);
        if (target && unalias(target).flags & SymbolFlags.Value) reference(el.propertyName ?? el.name, name);
      }
    }
    if (imported.size === 0) return;
    const walk = (node: ast.Node): void => {
      // Types name the API without calling it; a JSX tag is how a component of the API is used.
      if (ast.isImportDeclaration(node) || ast.isExportDeclaration(node) || ast.isTypeAliasDeclaration(node) ||
          ast.isInterfaceDeclaration(node) || ast.isTypeNode(node) && !ast.isExpressionWithTypeArguments(node)) return;
      if (ast.isJsxOpeningElement(node) || ast.isJsxSelfClosingElement(node)) { node.attributes.forEachChild(walk); return; }
      if (ast.isJsxClosingElement(node)) return;
      if (ast.isIdentifier(node)) {
        const entry = imported.get(node.text);
        if (!entry) return;
        const parent = node.parent;
        const shorthand = ast.isShorthandPropertyAssignment(parent) && parent.name === node;
        const symbol = shorthand ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
        if (symbol?.id !== entry.symbol) return;
        const called = ast.isCallExpression(parent) && parent.expression === node ||
          entry.name === "QueryClient" && ast.isNewExpression(parent) && parent.expression === node;
        if (!called) reference(node, entry.name);
        return;
      }
      node.forEachChild(walk);
    };
    source.forEachChild(walk);
  }

  // Module scope
  pushScope("module");
  checkKilnReferences();
  reportMismatches();
  if (fragments?.lower) {
    // Kiln-импорты объявляем (тип unknown, без resolveType и без диагностики) до понижения
    // компонентов: иначе `delay()`, `now()`, `int()` в них не узнаются как встроенные.
    // Они же нужны для обнаружения хуков в запрещённых конструкциях.
    for (const stmt of source.statements) {
      if (!ast.isImportDeclaration(stmt)) continue;
      const spec = stmt.moduleSpecifier;
      if (!ast.isStringLiteral(spec)) continue;
      if (!ALLOWED_KILN_IMPORTS.has(spec.text)) continue;
      const clause = stmt.importClause;
      if (clause?.namedBindings && ast.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          const isTypeOnly = Boolean(clause.phaseModifier === ast.SyntaxKind.TypeKeyword || el.isTypeOnly);
          if (isTypeOnly) continue;
          const local = el.name.text;
          const tsSym = checker.getSymbolAtLocation(el.name);
          const symbolId = declareSymbol(local, "import", false, { kind: "unknown" }, el, tsSym);
          kilnImportedNames.set(symbolId, (el.propertyName ?? el.name).text);
        }
      }
    }

    fragments.lower(fragmentContext);

    // KILN-19a/5: функции и константы верхнего уровня .tsx-модуля.
    const skip = fragments.skipSymbols;

    // KILN-19a/5: функция верхнего уровня .tsx с JSX в теле — это компонент (уже в skip) или
    // ошибка KLOG0024 из парсера; не понижаем как логику, чтобы не было каскада KLOG0014.
    const bodyHasJsx = (node: ast.Node): boolean => {
      if (ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node) || ast.isJsxFragment(node)) return true;
      let found = false;
      node.forEachChild(child => { if (!found) found = bodyHasJsx(child); });
      return found;
    };

    // Все операторы верхнего уровня — тем же lowerTopLevel, что и .ts; компоненты понижает парсер UI.
    topLevelFnDepth = 1;
    const isComponentValue = (node: ast.Expression): boolean => {
      while (ast.isParenthesizedExpression(node)) node = node.expression;
      return (ast.isArrowFunction(node) || ast.isFunctionExpression(node)) && bodyHasJsx(node.body);
    };
    const isComponentName = (name: ast.Node): boolean => {
      const sym = checker.getSymbolAtLocation(name);
      if (!sym) return false;
      const target = unalias(sym);
      if (skip?.has(sym.id) || skip?.has(target.id)) return true;
      const decl = target.declarations[0]?.resolve();
      if (!decl) return false;
      if (ast.isFunctionDeclaration(decl)) return decl.body !== undefined && bodyHasJsx(decl.body);
      return ast.isVariableDeclaration(decl) && decl.initializer !== undefined && isComponentValue(decl.initializer);
    };
    for (const stmt of source.statements) {
      // Импорты обработаны выше и ниже; типы в вывод не идут.
      if (ast.isImportDeclaration(stmt) || ast.isTypeAliasDeclaration(stmt) || ast.isInterfaceDeclaration(stmt)) continue;
      lowerTopLevel(stmt, { isComponentName, isComponentValue, bodyHasJsx });
    }
    topLevelFnDepth = 0;

    // .tsx-импорты, на которые есть ссылка в телах функций верхнего уровня, — добавляем в
    // mod.imports (модульный эмиттер цели напечатает строку). Импорты, используемые только в
    // JSX/компонентах, не дублируем: их строки печатает эмиттер цели из module.imports.
    // .ts-импорты уже в logicFiles и печатаются эмиттером цели; импорты типов не вызываем.
    const referencedTopLevel = new Set<string>();
    const walkReferences = (n: ast.Node): void => {
      if (ast.isIdentifier(n)) referencedTopLevel.add(n.text);
      n.forEachChild(walkReferences);
    };
    for (const stmt of source.statements) {
      if (ast.isFunctionDeclaration(stmt)) {
        if (stmt.body && !bodyHasJsx(stmt.body)) walkReferences(stmt.body);
      } else if (ast.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) {
          if (d.initializer && !bodyHasJsx(d.initializer)) walkReferences(d.initializer);
        }
      }
    }
    for (const stmt of source.statements) {
      if (!ast.isImportDeclaration(stmt)) continue;
      const spec = stmt.moduleSpecifier;
      if (!ast.isStringLiteral(spec)) continue;
      if (ALLOWED_KILN_IMPORTS.has(spec.text)) continue;
      const clause = stmt.importClause;
      if (clause?.namedBindings && ast.isNamedImports(clause.namedBindings)) {
        const resolved = program.getResolvedModuleFromModuleSpecifier(spec, absoluteFile);
        const resolvedPath = resolved?.resolvedFileName ?? "";
        const isNodeModules = resolvedPath.includes("/node_modules/") || resolvedPath.includes("\\node_modules\\");
        if (resolved && !isPackageFile(resolvedPath) && !isNodeModules && /\.tsx$/.test(resolvedPath)) {
          const names: LogicImportDecl["names"] = [];
          for (const el of clause.namedBindings.elements) {
            const isTypeOnly = Boolean(clause.phaseModifier === ast.SyntaxKind.TypeKeyword || el.isTypeOnly);
            if (isTypeOnly) continue;
            if (!referencedTopLevel.has(el.name.text)) continue;
            names.push({ imported: (el.propertyName ?? el.name).text, local: el.name.text, symbolId: -1, isTypeOnly: false });
          }
          if (names.length) {
            imports.push({ specifier: spec.text, resolvedFile: fileNameForPath(resolved.resolvedFileName), kind: "local", names, span: spanOf(stmt) });
          }
        }
      }
    }

    popScope();
    return finish();
  }

  // Типы и имена полей приходят из проверки TypeScript с U+FFFD на месте одиночного суррогата,
  // и по исходному тексту их уже не восстановить.
  const checkSurrogateTypes = (node: ast.Node): void => {
    const literal = ast.isLiteralTypeNode(node) ? node.literal
      : ast.isPropertySignatureDeclaration(node) ? node.name : undefined;
    if (literal && ast.isStringLiteral(literal) && hasLoneSurrogate(literalText(literal, source))) {
      report("KLOG0014", literal, "Construct unpaired surrogate in a type or a field name is not supported. Hint: keep such a value in a plain string.");
    }
    node.forEachChild(checkSurrogateTypes);
  };
  source.forEachChild(checkSurrogateTypes);

  // Pass 1: Imports & type aliases / interfaces & top-level function symbol pre-registration
  for (const stmt of source.statements) {
    if (ast.isImportDeclaration(stmt)) {
      const spec = stmt.moduleSpecifier;
      if (!ast.isStringLiteral(spec)) continue;
      const specifier = spec.text;
      const isKiln = ALLOWED_KILN_IMPORTS.has(specifier);
      const resolved = program.getResolvedModuleFromModuleSpecifier(spec, absoluteFile);
      const isRelative = specifier.startsWith(".");
      const resolvedPath = resolved?.resolvedFileName ?? "";
      const isNodeModules = resolvedPath.includes("/node_modules/") || resolvedPath.includes("\\node_modules\\");
      const isDts = /\.d\.[cm]?ts$/.test(resolvedPath);
      const isProjectInternal = Boolean(resolved && !isPackageFile(resolvedPath) && !isNodeModules);

      if (DEPRECATED_KILN_IMPORTS.has(specifier)) {
        report("KFR0006", spec, `Import from ${specifier} is deprecated; use "@plasma-media/kiln".`);
        continue;
      }

      if (!isKiln && (!isProjectInternal && !isRelative || isNodeModules)) {
        report("KLOG0011", spec, `Importing external npm package ${specifier} is not supported in the Kiln logic profile.`);
        continue;
      }

      const names: LogicImportDecl["names"] = [];
      const clause = stmt.importClause;
      let hasExternalReexport = false;
      if (clause?.namedBindings && ast.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          const imported = (el.propertyName ?? el.name).text;
          const local = el.name.text;
          const isTypeOnly = Boolean(clause.phaseModifier === ast.SyntaxKind.TypeKeyword || el.isTypeOnly);
          const tsSym = checker.getSymbolAtLocation(el.name);
          if (input.typesOnly && !isTypeOnly && (!tsSym || unalias(tsSym).flags & SymbolFlags.Value)) continue;
          if (!isKiln && tsSym) {
            const targetSym = unalias(tsSym);
            const targetDecl = targetSym.declarations[0]?.resolve();
            const targetPath = targetDecl?.getSourceFile().fileName ?? "";
            const targetIsNodeModules =
              targetPath.includes("/node_modules/") || targetPath.includes("\\node_modules\\");
            if (targetIsNodeModules || (!isTypeOnly && (isDts || /\.d\.[cm]?ts$/.test(targetPath)))) {
              report("KLOG0011", el, `Importing external npm package ${specifier} is not supported in the Kiln logic profile.`);
              hasExternalReexport = true;
              continue;
            }
          } else if (!isKiln && !isTypeOnly && isDts) {
            report("KLOG0011", el, `Importing external npm package ${specifier} is not supported in the Kiln logic profile.`);
            hasExternalReexport = true;
            continue;
          }
          // Типы хуков и реактивных функций Kiln в профиль не входят: важны только их вызовы.
          const type = isTypeOnly ? ({ kind: "void" } as LogicType)
            : isKiln && KILN_REACTIVE.has(imported) ? ({ kind: "unknown" } as LogicType)
            : resolveType(checker.getTypeAtLocation(el.name), el);
          const symbolId = declareSymbol(local, "import", false, type, el, tsSym);
          if (isKiln) kilnImportedNames.set(symbolId, imported);
          names.push({ imported, local, symbolId, isTypeOnly });
        }
      }
      if (!isKiln && !hasExternalReexport && isDts && (!clause || clause.phaseModifier !== ast.SyntaxKind.TypeKeyword) && names.length === 0) {
        report("KLOG0011", spec, `Importing external npm package ${specifier} is not supported in the Kiln logic profile.`);
        continue;
      }
      if (input.typesOnly && !names.length) continue;
      imports.push({
        specifier,
        resolvedFile: isKiln ? null : (resolved ? fileNameForPath(resolved.resolvedFileName) : null),
        kind: isKiln ? "kiln" : "local",
        names,
        span: spanOf(stmt),
      });
    } else if (ast.isTypeAliasDeclaration(stmt)) {
      checkTypeNode(stmt.type);
      const isExported = Boolean(stmt.modifiers?.some(m => m.kind === ast.SyntaxKind.ExportKeyword));
      const tsType = checker.getTypeAtLocation(stmt.name);
      const resolved = resolveType(tsType, stmt);
      if (resolved.kind === "record") {
        const rec = recordById.get(resolved.id);
        if (rec) {
          rec.exported = rec.exported || isExported;
          if (stmt.typeParameters?.length) rec.typeParams = lowerTypeParams(stmt.typeParameters);
        }
      } else if (resolved.kind === "union") {
        const u = unionById.get(resolved.id);
        if (u) {
          u.exported = u.exported || isExported;
          if (stmt.typeParameters?.length) u.typeParams = lowerTypeParams(stmt.typeParameters);
        }
      }
    } else if (ast.isInterfaceDeclaration(stmt)) {
      if (stmt.heritageClauses?.length) {
        report("KLOG0001", stmt.heritageClauses[0], "Classes and inheritance are not supported in the Kiln logic profile.");
      }
      for (const m of stmt.members) {
        if (ast.isGetAccessorDeclaration(m) || ast.isSetAccessorDeclaration(m)) {
          report("KLOG0003", m, "Getters and setters are not supported in the Kiln logic profile.");
        }
        if (m.kind === ast.SyntaxKind.PropertySignature) checkTypeNode((m as { type?: ast.TypeNode }).type);
        if (m.kind === ast.SyntaxKind.MethodSignature && (m as ast.MethodSignatureDeclaration).typeParameters?.length) reportGenericType(m);
      }
      const isExported = Boolean(stmt.modifiers?.some(m => m.kind === ast.SyntaxKind.ExportKeyword));
      const tsType = checker.getTypeAtLocation(stmt.name);
      const resolved = resolveType(tsType, stmt);
      if (resolved.kind === "record") {
        const rec = recordById.get(resolved.id);
        if (rec) {
          rec.exported = rec.exported || isExported;
          if (stmt.typeParameters?.length) rec.typeParams = lowerTypeParams(stmt.typeParameters);
        }
      }
    } else if (ast.isFunctionDeclaration(stmt) && stmt.name && !input.typesOnly) {
      const tsSym = checker.getSymbolAtLocation(stmt.name);
      declareSymbol(stmt.name.text, "function", false, { kind: "unknown" }, stmt, tsSym);
    } else if (ast.isVariableStatement(stmt) && stmt.declarationList.flags & ast.NodeFlags.Const && !input.typesOnly) {
      for (const d of stmt.declarationList.declarations) {
        if (ast.isIdentifier(d.name) && !d.type && genericArrow(d.initializer)) {
          declareSymbol(d.name.text, "function", false, { kind: "unknown" }, d, checker.getSymbolAtLocation(d.name));
        }
      }
    }
  }

  // Pass 2: Top-level declarations (functions, vars, forbidden statements)
  for (const stmt of input.typesOnly ? [] : source.statements) {
    if (ast.isImportDeclaration(stmt) || ast.isTypeAliasDeclaration(stmt) || ast.isInterfaceDeclaration(stmt)) {
      continue;
    }

    lowerTopLevel(stmt);
  }

  popScope();
  return finish();

  function finish(): LogicModule {
    dropExcusedRestErrors();
    const sourceEdits = file.endsWith(".tsx") && !fragments?.lower ? sourceRewrites(source) : [];
    const ownUnions = new Set(unions.map(u => u.id));
    const foreignUnions = [...unionById.values()].filter(u => !ownUnions.has(u.id));
    const foreignIds = new Set(foreignUnions.flatMap(u => u.variants.map(v => v.recordId)));
    const types = [...typeOrigins].map(([id, origin]) => ({ id, ...origin }));
    const foreign = { records: [...recordById.values()].filter(r => foreignIds.has(r.id) || r.shape), unions: foreignUnions, types };
    for (const [ident, tsId] of pendingIdents) {
      const id = tsSymbolToLogicSymbol.get(tsId);
      // Without the id a target takes a name used above its declaration (a hoisted function) for one of its own.
      if (id !== undefined) ident.symbolId = id;
    }
    return { file, imports, exports, records, unions, ...(foreign.records.length || foreignUnions.length || types.length ? { foreign } : {}), vars, functions, scopes, symbols, lineStarts,
      ...(forwardSymbols.length ? { forward: forwardSymbols } : {}), ...(hoistedSymbols.length ? { hoisted: hoistedSymbols } : {}),
      ...(sourceEdits.length ? { sourceEdits } : {}) };
  }
}
