/**
 * KILN-32: свои хуки. Хук — функция верхнего уровня без JSX, которая вызывает хук или реактивный
 * примитив Kiln (сама или через другой хук). Его тело выполняется как часть установки компонента,
 * поэтому места вызова ограничены: то, что в Solid выполняется один раз, нативная цель выполняет
 * на каждой перерисовке и различает вызовы по порядку.
 */
import { SymbolFlags, type Checker } from "tsrs/sync";
import * as ast from "tsrs/ast";
import { isKilnTypeFile } from "./type-files.ts";

/** Вызовы, делающие функцию хуком. */
const hookPrimitives = new Set([
  "createSignal", "createMemo", "createEffect", "onCleanup", "useContext", "useQueryClient",
  "useQuery", "useInfiniteQuery", "useTranslation", "useNavigate", "useGoBack", "useBackHandler", "useKeyHandler",
  "useRouteParams", "useSearch", "useRouteContext", "usePlatform", "useTvMode", "useWindowClass",
]);
/** `usePlatform` — постоянная сборки: место вызова ей безразлично. */
const placedPrimitives = new Set([...hookPrimitives].filter(name => name !== "usePlatform"));
/** Читают готовое и своего состояния не заводят: их место в разметке и в условии безразлично. */
const readingPrimitives = new Set(["useTvMode", "useWindowClass", "useRouteParams", "useSearch", "useRouteContext", "useNavigate",
  "useGoBack", "useTranslation", "useQueryClient", "usePlatform"]);
/** Значения уровня модуля: одно на приложение. */
const moduleStateCalls = new Set(["createSignal", "createMemo", "createContext"]);
const timerNames = new Set(["setTimeout", "setInterval"]);
/** Аксессоры, по которым эмиттер решает, читать ли окно при композиции. */
const windowCalls = new Set(["useTvMode", "useWindowClass"]);

export type FunctionNode = ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression;

export interface HookInfo {
  name: string;
  file: string;
  node: FunctionNode;
  /** Почему это хук — для сообщения об ошибке. */
  because: string;
  /** Сам или через другие хуки вызывает `onCleanup`. */
  cleanup: boolean;
  /** Сам или через другие хуки читает режим ТВ или класс окна. */
  window: boolean;
  /** Контексты без значения по умолчанию, которые хук читает (сам и через другие). */
  contexts: Set<number>;
}

export interface HookProblem { file: string; node: ast.Node; message: string }

export interface ContextInfo { name: string; file: string; hasDefault: boolean; declaration: ast.VariableDeclaration }

export interface HookProject {
  /** По узлу функции: хук ли это. */
  hooks: Map<ast.Node, HookInfo>;
  byName: Map<string, HookInfo[]>;
  contexts: Map<number, ContextInfo>;
  /** Файлы с хуками, значениями уровня модуля или контекстами (абсолютные пути). */
  files: Set<string>;
  /** Контексты без значения по умолчанию, нужные компоненту. */
  required: Map<ast.Node, Set<number>>;
  problems: HookProblem[];
}

const isFunction = (node: ast.Node): node is FunctionNode =>
  ast.isFunctionDeclaration(node) || ast.isArrowFunction(node) || ast.isFunctionExpression(node);

function hasJsx(node: ast.Node): boolean {
  if (ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node) || ast.isJsxFragment(node)) return true;
  let found = false;
  node.forEachChild(child => { if (!found) found = hasJsx(child); });
  return found;
}

export function findHooks(checker: Checker, files: ReadonlyMap<string, ast.SourceFile>,
  typeFiles: ReadonlySet<string>): HookProject {
  const project: HookProject = {
    hooks: new Map(), byName: new Map(), contexts: new Map(), files: new Set(), required: new Map(), problems: [],
  };
  const resolve = (node: ast.Node) => {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol;
  };
  const kilnCache = new Map<number, string | null>();
  /** Имя API Kiln, на которое ссылается идентификатор. */
  const kilnName = (node: ast.Node): string | undefined => {
    const symbol = resolve(node);
    if (!symbol) return;
    let name = kilnCache.get(symbol.id);
    if (name === undefined) {
      const declared = symbol.declarations[0]?.resolve()?.getSourceFile().fileName;
      name = declared !== undefined && isKilnTypeFile(declared, typeFiles) ? symbol.name : null;
      kilnCache.set(symbol.id, name);
    }
    return name ?? undefined;
  };
  const isGlobalTimer = (node: ast.Identifier) => {
    if (!timerNames.has(node.text)) return false;
    const declared = resolve(node)?.declarations[0]?.resolve()?.getSourceFile().fileName;
    return declared === undefined || /\/lib\.[^/]*\.d\.ts$/.test(declared);
  };

  interface Candidate { name: string; file: string; node: FunctionNode }
  const functions = new Map<number, Candidate>();
  const components = new Map<ast.Node, string>();
  for (const [file, source] of files) {
    const add = (name: ast.Identifier, node: FunctionNode) => {
      if (!node.body) return;
      if (hasJsx(node.body)) { components.set(node, file); return; }
      const symbol = checker.getSymbolAtLocation(name);
      if (symbol) functions.set(symbol.id, { name: name.text, file, node });
    };
    for (const statement of source.statements) {
      if (ast.isFunctionDeclaration(statement)) {
        if (statement.name) add(statement.name, statement);
        else if (statement.body && hasJsx(statement.body)) components.set(statement, file);
      } else if (ast.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          let init = declaration.initializer;
          while (init && ast.isParenthesizedExpression(init)) init = init.expression;
          if (!init) continue;
          if (ast.isIdentifier(declaration.name) && (ast.isArrowFunction(init) || ast.isFunctionExpression(init))) {
            add(declaration.name, init);
          } else if (ast.isCallExpression(init) && ast.isIdentifier(init.expression)) {
            const call = kilnName(init.expression);
            if (!call || !moduleStateCalls.has(call)) continue;
            project.files.add(file);
            if (call === "createContext" && ast.isIdentifier(declaration.name)) {
              const symbol = checker.getSymbolAtLocation(declaration.name);
              if (symbol) project.contexts.set(symbol.id,
                { name: declaration.name.text, file, hasDefault: init.arguments.length > 0, declaration });
            }
          }
        }
      } else if (ast.isExportAssignment(statement) && isFunction(statement.expression) &&
          statement.expression.body && hasJsx(statement.expression.body)) {
        components.set(statement.expression, file);
      }
    }
  }

  // Что каждая функция вызывает: примитивы и другие функции проекта.
  const uses = new Map<ast.Node, { primitives: Set<string>; calls: Set<number>; timers: boolean; contexts: Set<number> }>();
  const scan = (root: ast.Node) => {
    const found = { primitives: new Set<string>(), calls: new Set<number>(), timers: false, contexts: new Set<number>() };
    const walk = (node: ast.Node): void => {
      if (ast.isCallExpression(node) && ast.isIdentifier(node.expression)) {
        const name = kilnName(node.expression);
        if (name && hookPrimitives.has(name)) found.primitives.add(name);
        if (name === "useContext" && node.arguments[0]) {
          const context = resolve(node.arguments[0]);
          if (context && project.contexts.get(context.id)?.hasDefault === false) found.contexts.add(context.id);
        }
        if (!name) {
          const symbol = resolve(node.expression);
          if (symbol) found.calls.add(symbol.id);
          if (isGlobalTimer(node.expression)) found.timers = true;
        }
      }
      node.forEachChild(walk);
    };
    walk(root);
    return found;
  };
  for (const { node } of functions.values()) uses.set(node, scan(node.body!));
  for (const node of components.keys()) uses.set(node, scan((node as FunctionNode).body!));

  const addHook = (candidate: Candidate, because: string) => {
    const info: HookInfo = { ...candidate, because, cleanup: false, window: false, contexts: new Set() };
    project.hooks.set(candidate.node, info);
    project.files.add(candidate.file);
  };
  for (const candidate of functions.values()) {
    const [first] = uses.get(candidate.node)!.primitives;
    if (first) addHook(candidate, `calls ${first}()`);
  }
  // Функция только с таймерами — хук, когда её вызывают при установке: иначе таймер пережил бы компонент.
  const calledInSetup = (id: number) => [...uses].some(([node, use]) => use.calls.has(id) && (components.has(node) || project.hooks.has(node)));
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, candidate] of functions) {
      if (project.hooks.has(candidate.node)) continue;
      const use = uses.get(candidate.node)!;
      const inner = [...use.calls].map(call => functions.get(call)).find(item => item && project.hooks.has(item.node));
      if (inner) addHook(candidate, `calls the hook ${inner.name}()`);
      else if (use.timers && calledInSetup(id)) addHook(candidate, "starts a timer and is called while a component is set up");
      else continue;
      changed = true;
    }
  }
  // Свойства, идущие по цепочке хуков.
  const close = (node: ast.Node, info: { cleanup: boolean; window: boolean; contexts: Set<number> }) => {
    const seen = new Set<ast.Node>();
    const visit = (current: ast.Node) => {
      if (seen.has(current)) return;
      seen.add(current);
      const use = uses.get(current)!;
      if (use.primitives.has("onCleanup")) info.cleanup = true;
      if ([...use.primitives].some(name => windowCalls.has(name))) info.window = true;
      for (const context of use.contexts) info.contexts.add(context);
      for (const call of use.calls) {
        const target = functions.get(call);
        if (target && project.hooks.has(target.node)) visit(target.node);
      }
    };
    visit(node);
  };
  for (const info of project.hooks.values()) {
    close(info.node, info);
    project.byName.set(info.name, [...(project.byName.get(info.name) ?? []), info]);
  }
  for (const node of components.keys()) {
    const info = { cleanup: false, window: false, contexts: new Set<number>() };
    close(node, info);
    if (info.contexts.size) project.required.set(node, info.contexts);
  }

  // Места вызова.
  const hookOf = (node: ast.CallExpression): HookInfo | undefined => {
    if (!ast.isIdentifier(node.expression)) return;
    const symbol = resolve(node.expression);
    const target = symbol && functions.get(symbol.id);
    return target && project.hooks.get(target.node);
  };
  for (const [file, source] of files) {
    const report = (node: ast.Node, message: string) => project.problems.push({ file, node, message });
    const walk = (node: ast.Node): void => {
      if (ast.isCallExpression(node) && ast.isIdentifier(node.expression)) {
        const primitive = kilnName(node.expression);
        const hook = primitive ? undefined : hookOf(node);
        if (primitive === "createContext") {
          if (!isModuleLevel(node)) report(node, "createContext() creates a new context on every call; declare it at the top level of a module.");
        } else if (primitive && placedPrimitives.has(primitive) || hook) {
          const name = node.expression.text;
          const what = hook ? `Hook ${name}() (it ${hook.because})` : `${name}()`;
          const context = primitive === "useContext" && node.arguments[0] ? resolve(node.arguments[0]) : undefined;
          const declared = context && project.contexts.get(context.id);
          if (primitive === "useContext" && !declared) {
            report(node, "useContext() needs a context named directly: whether it has a provider is checked before the " +
              "component runs, which is how Android hands a missing one to <Errored>.");
          }
          // Контекст со значением по умолчанию не бросает: читать его можно где угодно.
          const reads = declared?.hasDefault === true;
          const required = primitive === "useContext" ? !reads : Boolean(hook?.contexts.size);
          const problem = placement(node, reads ? "usePlatform" : primitive, components, project, kilnName, required);
          if (problem) report(node, `${what} can not be called ${problem}`);
        }
      } else if (ast.isIdentifier(node) && !ast.isImportSpecifier(node.parent) && !ast.isExportSpecifier(node.parent) &&
          !(ast.isFunctionDeclaration(node.parent) && node.parent.name === node) &&
          !(ast.isVariableDeclaration(node.parent) && node.parent.name === node) &&
          !(ast.isCallExpression(node.parent) && node.parent.expression === node) &&
          !ast.isTypeQueryNode(node.parent)) {
        const symbol = resolve(node);
        const target = symbol && functions.get(symbol.id);
        if (target && project.hooks.has(target.node)) {
          report(node, `Hook ${target.name}() can only be called: a hook passed as a value could run outside the setup of a component.`);
        }
      }
      node.forEachChild(walk);
    };
    walk(source);
  }
  return project;
}

function isModuleLevel(node: ast.Node): boolean {
  for (let current = node.parent; current && !ast.isSourceFile(current); current = current.parent) {
    if (isFunction(current)) return false;
  }
  return true;
}

const exits = (node: ast.Node): boolean => {
  if (ast.isReturnStatement(node) || ast.isThrowStatement(node)) return true;
  if (isFunction(node)) return false;
  let found = false;
  node.forEachChild(child => { if (!found) found = exits(child); });
  return found;
};

/** Почему здесь нельзя вызвать хук; `undefined` — можно. */
function placement(call: ast.CallExpression, primitive: string | undefined, components: Map<ast.Node, string>,
  project: HookProject, kilnName: (node: ast.Node) => string | undefined, needsProvider: boolean): string | undefined {
  const once = "Solid runs it once per component, Android on every re-render by call order";
  const reading = primitive !== undefined && readingPrimitives.has(primitive);
  // `onCleanup` различает регистрации по месту, поэтому условие и цикл ему не мешают.
  const anywhere = reading || primitive === "onCleanup";
  let child: ast.Node = call;
  for (let parent = call.parent; parent; child = parent, parent = parent.parent) {
    if (ast.isSourceFile(parent)) {
      if (primitive && moduleStateCalls.has(primitive)) return;
      if (primitive === "createEffect") {
        return "at the top level of a module: Solid never disposes such an effect and runs it on import, " +
          "but Android loads a module only when something from it is first used. Call it in a component or a hook.";
      }
      return "at the top level of a module: there is no component which would own it. Call it in a component or a hook.";
    }
    if (!anywhere && (ast.isIfStatement(parent) && child !== parent.expression || ast.isSwitchStatement(parent) && child !== parent.expression ||
        ast.isConditionalExpression(parent) && child !== parent.condition ||
        ast.isBinaryExpression(parent) && child === parent.right &&
          [ast.SyntaxKind.AmpersandAmpersandToken, ast.SyntaxKind.BarBarToken, ast.SyntaxKind.QuestionQuestionToken]
            .includes(parent.operatorToken.kind))) {
      return `in a condition: ${once}, so the state would be lost or moved when the condition changes.`;
    }
    if (!anywhere && (ast.isForStatement(parent) || ast.isForOfStatement(parent) || ast.isWhileStatement(parent) || ast.isDoStatement(parent))) {
      return `in a loop: ${once}. Call it in a child component and render the children with For.`;
    }
    if (ast.isTryStatement(parent)) return "inside try: Android does not allow a hook call there.";
    if (!anywhere && ast.isJsxExpression(parent) && !isFunction(child)) {
      return "inside JSX: Solid runs such an expression again when its signals change. Call it before the return.";
    }
    if (!anywhere && ast.isBlock(parent)) {
      const at = parent.statements.indexOf(child as ast.Statement);
      if (parent.statements.slice(0, Math.max(at, 0)).some(exits)) {
        return `after an early return: ${once}. Call it before the first return.`;
      }
    }
    if (!isFunction(parent)) continue;
    if (parent.modifiers?.some(item => item.kind === ast.SyntaxKind.AsyncKeyword)) {
      return "in an async function: after await there is no component which would own it (Solid throws NoOwnerError " +
        "for useContext and never disposes effects there).";
    }
    if (components.has(parent) || project.hooks.has(parent)) return;
    // Слот компонента (`<For>{item => …}</For>`) выполняется один раз на элемент.
    if (ast.isJsxExpression(parent.parent) && !ast.isJsxAttribute(parent.parent.parent)) {
      return needsProvider ? "in a slot of a component: a missing provider is checked before the component runs, " +
        "and the slot may be under a provider of this component. Call it in a child component." : undefined;
    }
    // onCleanup внутри createEffect и createMemo принадлежит им, как в Solid.
    const outer = parent.parent;
    if (primitive === "onCleanup" && ast.isCallExpression(outer) && ast.isIdentifier(outer.expression) &&
        ["createEffect", "createMemo"].includes(kilnName(outer.expression) ?? "")) return;
    return "in a callback or an event handler: no component is being set up at that moment, " +
      "so nothing would own or dispose it. Call it in the body of the component or hook.";
  }
}
