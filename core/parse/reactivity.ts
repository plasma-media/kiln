/**
 * KILN-33: чтение реактивного значения там, где оно берётся один раз. Тело компонента, слота и
 * своего хука Solid выполняет один раз (dev-предупреждение `STRICT_READ_UNTRACKED`), Kiln
 * повторяет это на обеих целях, поэтому `const movies = collect(query().pages)` в теле остаётся
 * пустым навсегда. Правила взяты у Solid 2 и `eslint-plugin-solid` (`reactivity`):
 * функции (мемо, эффект, обработчик, таймер) читают живое, `untrack` и начальное значение
 * `createSignal` — намеренные разовые чтения, пропсы `initial*`, `default*`, `static*` — тоже.
 */
import { SymbolFlags, TypeFlags, type Checker, type Symbol as TsSymbol, type Type as TsType } from "tsrs/sync";
import * as ast from "tsrs/ast";
import { isKilnTypeFile } from "./type-files.ts";
import type { HookProject } from "./hooks.ts";

export interface ReactiveProblem { file: string; node: ast.Node; message: string }

type FunctionNode = ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression;

/** Аргументы этих вызовов не читаются при установке: функция выполняется позже или это начальное значение. */
const deferring = new Set(["untrack", "createSignal", "createMemo", "createEffect", "onCleanup", "createContext", "omit", "merge"]);
/** Хуки API: их настройки читаются один раз на экземпляр. */
const optionHooks = new Set(["useQuery", "useInfiniteQuery", "useBackHandler", "useKeyHandler", "useTranslation"]);
/** Колбэк этих методов выполняется сразу. */
const immediate = new Set(["map", "filter", "find", "findIndex", "findLast", "findLastIndex", "some", "every", "reduce",
  "reduceRight", "forEach", "flatMap", "sort", "toSorted"]);
const snapshotName = /^(?:initial|default|static[A-Z])/;

/** Что читает функция проекта, когда её вызывают. */
interface Summary {
  /** Реактивное чтение снаружи функции. */
  reads?: string;
  /** Номера параметров, которые функция вызывает как аксессор. */
  called: Set<number>;
  /** Номера параметров, поля которых функция читает. */
  members: Set<number>;
}

const isFunction = (node: ast.Node): node is FunctionNode =>
  ast.isFunctionDeclaration(node) || ast.isArrowFunction(node) || ast.isFunctionExpression(node);

function unwrap(node: ast.Expression): ast.Expression {
  while (ast.isParenthesizedExpression(node) || ast.isNonNullExpression(node) || ast.isAsExpression(node) ||
      ast.isSatisfiesExpression(node)) node = node.expression;
  return node;
}

function hasJsx(node: ast.Node): boolean {
  if (ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node) || ast.isJsxFragment(node)) return true;
  let found = false;
  node.forEachChild(child => { if (!found) found = hasJsx(child); });
  return found;
}

/** `{item => …}`, `fallback={…}`: тело выполняется один раз на элемент, как тело компонента. */
function isSlot(node: ast.Node): boolean {
  let child = node;
  let parent = node.parent;
  while (parent && ast.isParenthesizedExpression(parent)) { child = parent; parent = parent.parent; }
  if (!parent || !ast.isJsxExpression(parent) || parent.expression !== child) return false;
  const holder = parent.parent;
  if (ast.isJsxElement(holder) || ast.isJsxFragment(holder)) return true;
  return ast.isJsxAttribute(holder) && /^(?:fallback|children)$/.test(holder.name.getText(holder.getSourceFile()));
}

export function findUntrackedReads(checker: Checker, files: ReadonlyMap<string, ast.SourceFile>,
  typeFiles: ReadonlySet<string>, hooks: HookProject): ReactiveProblem[] {
  const problems: ReactiveProblem[] = [];
  const declarationOf = (symbol: TsSymbol | undefined) => symbol?.declarations[0]?.resolve();
  const resolve = (node: ast.Node): TsSymbol | undefined => {
    let symbol = ast.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol;
  };
  const kilnCache = new Map<number, string | null>();
  const kilnName = (node: ast.Node): string | undefined => {
    const symbol = ast.isIdentifier(node) ? resolve(node) : undefined;
    if (!symbol) return;
    let name = kilnCache.get(symbol.id);
    if (name === undefined) {
      const file = declarationOf(symbol)?.getSourceFile().fileName;
      name = file !== undefined && isKilnTypeFile(file, typeFiles) ? symbol.name : null;
      kilnCache.set(symbol.id, name);
    }
    return name ?? undefined;
  };

  /** Функция проекта, которую называет выражение. */
  const projectFunction = (node: ast.Expression): FunctionNode | undefined => {
    if (!ast.isIdentifier(node) && !ast.isPropertyAccessExpression(node)) return;
    const declaration = declarationOf(resolve(node));
    if (!declaration) return;
    const file = declaration.getSourceFile().fileName;
    if (![...files.values()].some(source => source.fileName === file)) return;
    if (ast.isFunctionDeclaration(declaration)) return declaration;
    if (ast.isVariableDeclaration(declaration) && declaration.initializer) {
      const init = unwrap(declaration.initializer);
      if (ast.isArrowFunction(init) || ast.isFunctionExpression(init)) return init;
    }
  };

  const isKilnAccessorType = (type: TsType): boolean => {
    const alias = type.getNonNullableType().getAliasSymbol() ?? type.getAliasSymbol();
    if (alias?.name !== "Accessor") return false;
    const file = declarationOf(alias)?.getSourceFile().fileName;
    return file !== undefined && isKilnTypeFile(file, typeFiles);
  };
  /** Функция без параметров, возвращающая значение. */
  const isGetterType = (type: TsType): boolean => type.getNonNullableType().getCallSignatures().some(signature => {
    const result = checker.getReturnTypeOfSignature(signature);
    return signature.getParameters().length === 0 && Boolean(result) && !(result!.flags & (TypeFlags.Void | TypeFlags.Undefined)) &&
      !checker.getPropertiesOfType(result!).some(member => member.name === "then");
  });

  /** Откуда берётся значение: из своего хука, контекста или пропсов — там функция без параметров читает сигнал. */
  const reactiveOrigin = (node: ast.Expression, props: ReadonlySet<number>): boolean => {
    node = unwrap(node);
    if (ast.isPropertyAccessExpression(node) || ast.isElementAccessExpression(node)) return reactiveOrigin(node.expression, props);
    if (ast.isCallExpression(node)) {
      const name = kilnName(node.expression);
      if (name) return name === "useContext";
      const target = projectFunction(node.expression);
      return Boolean(target && hooks.hooks.has(target));
    }
    if (!ast.isIdentifier(node)) return false;
    const symbol = resolve(node);
    if (!symbol) return false;
    if (props.has(symbol.id)) return true;
    let declaration: ast.Node | undefined = declarationOf(symbol);
    while (declaration && (ast.isBindingElement(declaration) || ast.isObjectBindingPattern(declaration) ||
        ast.isArrayBindingPattern(declaration))) declaration = declaration.parent;
    return Boolean(declaration && ast.isVariableDeclaration(declaration) && declaration.initializer &&
      reactiveOrigin(declaration.initializer, props));
  };

  /** Параметр слота или хука, в который передают аксессор. */
  const accessorParameter = (node: ast.Expression): boolean => {
    if (!ast.isIdentifier(node)) return false;
    const declaration = declarationOf(resolve(node));
    if (!declaration || !ast.isParameterDeclaration(declaration)) return false;
    const owner = declaration.parent;
    return isFunction(owner) && (isSlot(owner) || hooks.hooks.has(owner)) && isGetterType(checker.getTypeAtLocation(node));
  };

  const isAccessor = (node: ast.Expression, props: ReadonlySet<number>): boolean => {
    node = unwrap(node);
    const type = checker.getTypeAtLocation(node);
    if (!type) return false;
    if (isKilnAccessorType(type) || accessorParameter(node)) return true;
    return isGetterType(type) && !projectFunction(node) && reactiveOrigin(node, props);
  };

  const summaries = new Map<ast.Node, Summary>();
  const summarize = (fn: FunctionNode, props: ReadonlySet<number>): Summary => {
    let summary = summaries.get(fn);
    if (summary) return summary;
    summary = { called: new Set(), members: new Set() };
    summaries.set(fn, summary);
    const parameters = new Map<number, number>();
    fn.parameters.forEach((parameter, index) => {
      const symbol = ast.isIdentifier(parameter.name) ? checker.getSymbolAtLocation(parameter.name) : undefined;
      if (symbol) parameters.set(symbol.id, index);
    });
    if (fn.body) scan(fn.body, {
      props, hookArguments: false,
      parameters,
      found: (what, _node, parameter, member) => {
        if (parameter !== undefined) (member ? summary!.members : summary!.called).add(parameter);
        else summary!.reads ??= what;
      },
    });
    return summary;
  };

  interface Scan {
    /** Объекты пропсов: параметр компонента и его копии. */
    props: ReadonlySet<number>;
    /** Внутри настроек хука: пропсы и параметры маршрута там читать положено. */
    hookArguments: boolean;
    /** Параметры разбираемой функции-помощника. */
    parameters?: ReadonlyMap<number, number>;
    found: (what: string, node: ast.Node, parameter?: number, member?: boolean) => void;
  }

  const text = (node: ast.Node) => node.getText(node.getSourceFile()).replace(/\s+/g, " ");
  const routeParams = (node: ast.Expression): boolean => {
    node = unwrap(node);
    if (!ast.isIdentifier(node)) return ast.isCallExpression(node) && ["useRouteParams", "useSearch"].includes(kilnName(node.expression) ?? "");
    const declaration = declarationOf(resolve(node));
    return Boolean(declaration && ast.isVariableDeclaration(declaration) && declaration.initializer &&
      routeParams(declaration.initializer));
  };

  /** Обращение к полю объекта пропсов (или параметра помощника). */
  function member(object: ast.Expression, name: string, node: ast.Node, state: Scan): boolean {
    object = unwrap(object);
    if (!ast.isIdentifier(object)) return false;
    const symbol = resolve(object);
    if (!symbol) return false;
    const parameter = state.parameters?.get(symbol.id);
    if (parameter !== undefined) { state.found(text(node), node, parameter, true); return true; }
    if (!state.props.has(symbol.id)) return false;
    if (name !== "children" && !snapshotName.test(name) && !state.hookArguments) state.found(text(node), node);
    return true;
  }

  function scan(node: ast.Node, state: Scan): void {
    const next = (child: ast.Node) => scan(child, state);
    if (isFunction(node) || ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node) || ast.isJsxFragment(node) ||
        ast.isTypeNode(node)) return;
    if (ast.isCallExpression(node)) return call(node, state);
    if (ast.isPropertyAccessExpression(node) && member(node.expression, node.name.text, node, state)) return;
    if (ast.isElementAccessExpression(node) && ast.isStringLiteral(node.argumentExpression) &&
        member(node.expression, node.argumentExpression.text, node, state)) return;
    if (ast.isVariableDeclaration(node) && node.initializer && ast.isObjectBindingPattern(node.name)) {
      const names = node.name.elements.map(element => element.name && text(element.propertyName ?? element.name));
      const source = unwrap(node.initializer);
      if (names.every(name => name && snapshotName.test(name))) return;
      if (member(source, "", source, state)) return;
    }
    if (ast.isSpreadAssignment(node) || ast.isSpreadElement(node)) {
      if (member(node.expression, "", node, state)) return;
    }
    node.forEachChild(next);
  }

  function call(node: ast.CallExpression, state: Scan): void {
    const next = (child: ast.Node) => scan(child, state);
    const callee = unwrap(node.expression);
    const name = kilnName(callee);
    if (name && deferring.has(name)) return;
    if (isFunction(callee)) {
      // Функция, вызванная на месте.
      if (callee.body) scan(callee.body, state);
      node.arguments.forEach(next);
      return;
    }
    const target = name ? undefined : projectFunction(callee);
    const hook = name ? optionHooks.has(name) : Boolean(target && hooks.hooks.has(target));
    if (hook) {
      const inside = { ...state, hookArguments: true };
      node.arguments.forEach(argument => scan(argument, inside));
      return;
    }
    const symbol = ast.isIdentifier(callee) ? resolve(callee) : undefined;
    const parameter = symbol && state.parameters?.get(symbol.id);
    if (parameter !== undefined) state.found(text(node), node, parameter);
    else if (!name && node.arguments.length === 0 && isAccessor(callee, state.props)) {
      if (!(state.hookArguments && routeParams(callee))) state.found(text(node), node);
      return;
    }
    if (target) {
      const summary = summarize(target, state.props);
      if (summary.reads && !state.hookArguments) state.found(`${summary.reads} (through ${text(callee)}())`, node);
      node.arguments.forEach((argument, index) => {
        const value = unwrap(argument as ast.Expression);
        const argumentSymbol = ast.isIdentifier(value) ? resolve(value) : undefined;
        if (summary.called.has(index) && isAccessor(value, state.props)) {
          state.found(`${text(value)}() (through ${text(callee)}())`, argument);
        } else if (summary.members.has(index) && argumentSymbol && state.props.has(argumentSymbol.id) && !state.hookArguments) {
          state.found(`${text(value)} (through ${text(callee)}())`, argument);
        } else next(argument);
      });
      return;
    }
    // Метод пропса-объекта — чтение пропса; вызов колбэка из пропсов сам по себе не чтение значения.
    if (ast.isPropertyAccessExpression(callee)) {
      const owner = unwrap(callee.expression);
      const ownerSymbol = ast.isIdentifier(owner) ? resolve(owner) : undefined;
      if (!(ownerSymbol && state.props.has(ownerSymbol.id))) next(callee.expression);
      if (immediate.has(callee.name.text)) {
        for (const argument of node.arguments) {
          if (isFunction(argument) && argument.body) scan(argument.body, state);
          else next(argument);
        }
        return;
      }
    } else if (!ast.isIdentifier(callee)) next(callee);
    node.arguments.forEach(next);
  }

  for (const [file, source] of files) {
    const setup = (fn: FunctionNode, kind: string, name: string, props: ReadonlySet<number>) => {
      if (!fn.body) return;
      const seen = new Set<ast.Node>();
      const state: Scan = {
        props, hookArguments: false,
        found: (what, node) => {
          if (seen.has(node)) return;
          seen.add(node);
          problems.push({ file, node, message:
            `${what} is read once here: ${kind} ${name} runs its body one time, so the value never updates ` +
            "(Solid warns STRICT_READ_UNTRACKED). Hint: read it in markup, wrap it in createMemo(() => …) or a function; " +
            "for a deliberate one-time value write untrack(() => …)." });
        },
      };
      scan(fn.body, state);
    };
    /** Пропсы компонента и их копии: `const p = props`, `omit`, `merge`. */
    const propsOf = (fn: FunctionNode): Set<number> => {
      const parameter = fn.parameters[0];
      const symbol = parameter && ast.isIdentifier(parameter.name) ? checker.getSymbolAtLocation(parameter.name) : undefined;
      const props = new Set(symbol ? [symbol.id] : []);
      if (!props.size) return props;
      const walk = (node: ast.Node): void => {
        if (ast.isVariableDeclaration(node) && ast.isIdentifier(node.name) && node.initializer) {
          let init = unwrap(node.initializer);
          if (ast.isCallExpression(init) && /^(?:omit|merge)$/.test(kilnName(init.expression) ?? "")) {
            const source = init.arguments.find(argument => {
              const value = unwrap(argument as ast.Expression);
              return ast.isIdentifier(value) && props.has(resolve(value)?.id ?? -1);
            });
            if (source) init = unwrap(source as ast.Expression);
          }
          if (ast.isIdentifier(init) && props.has(resolve(init)?.id ?? -1)) {
            const alias = checker.getSymbolAtLocation(node.name);
            if (alias) props.add(alias.id);
          }
        }
        node.forEachChild(walk);
      };
      walk(fn);
      return props;
    };
    const visit = (node: ast.Node, owner: { name: string; props: ReadonlySet<number> } | undefined): void => {
      let inner = owner;
      if (isFunction(node) && node.body) {
        const name = ast.isFunctionDeclaration(node) && node.name ? node.name.text
          : ast.isVariableDeclaration(node.parent) && ast.isIdentifier(node.parent.name) ? node.parent.name.text : "default";
        const topLevel = ast.isSourceFile(node.parent) || ast.isExportAssignment(node.parent) ||
          ast.isVariableDeclaration(node.parent) && ast.isSourceFile(node.parent.parent.parent.parent);
        if (hooks.hooks.has(node)) {
          inner = { name, props: new Set() };
          setup(node, "the hook", name, inner.props);
        } else if (topLevel && hasJsx(node.body)) {
          inner = { name, props: propsOf(node) };
          setup(node, "the component", name, inner.props);
        } else if (owner && isSlot(node)) {
          setup(node, "a slot of", owner.name, owner.props);
        }
      }
      node.forEachChild(child => visit(child, inner));
    };
    visit(source, undefined);
  }
  return problems;
}
