/**
 * KILN-32, KILN-96: установка компонента, слота и своего хука в Solid выполняется один раз. Нативная
 * цель может выполнить это тело снова, поэтому всё, что тогда стало бы другим значением или прочитало
 * бы другое, помечается `once` и живёт, пока жив экземпляр. Не помечаются только значения, которые при
 * повторе остаются теми же самыми (`constant` ниже): литерал, выражение из постоянных, поле записи
 * (записи неизменяемы), другое имя постоянной и функция на месте. Функция на месте захватывает только
 * то, что живёт, поэтому цель, которая запоминает функции по захватам, держит её сама; такая функция
 * читает живое, когда её вызывают.
 */
import type { LogicExpr, LogicStmt } from "../logic/index.ts";

/** Вызовы, которые сами принадлежат перерисовке: внутрь запоминания их не помещают. */
const composables = new Set([
  "kilnUi_createSignal", "kilnUi_createMemo", "kilnUi_createEffect", "kilnUi_useContext",
  "kilnUi_useQuery", "kilnUi_useInfiniteQuery", "kilnUi_useQueryClient", "kilnUi_useNavigate", "kilnUi_useGoBack",
  "kilnUi_useBackHandler", "kilnUi_useKeyHandler", "kilnUi_useRouteParams", "kilnUi_useSearch", "kilnUi_useRouteContext", "kilnUi_useTvMode",
  "kilnUi_useWindowClass", "useTranslation",
]);

type Node = Record<string, unknown> & { kind?: string };
const isObject = (value: unknown): value is Node => typeof value === "object" && value !== null;

export function runSetupOnce(statements: LogicStmt[], hooks: ReadonlySet<string>,
  /** Цикл или `switch` с `return` в своём хуке запомнить нельзя. */
  refuse: (statement: LogicStmt) => void,
  /**
   * Имена, которые называют выше объявления (рекурсия): цель объявляет для них ячейку, и без `once`
   * ячейка и всё, что её захватывает, были бы новыми при повторе.
   */
  forward: (symbolId: number) => boolean = () => false): LogicStmt[] {
  let temps = 0;
  /** Символы, значение которых при повторе то же самое. */
  const kept = new Set<number>();
  const constant = (expr: LogicExpr): boolean => {
    switch (expr.kind) {
      case "numberLiteral": case "stringLiteral": case "booleanLiteral": case "nullLiteral": case "arrowFn": return true;
      case "ident": return expr.symbolId !== undefined && kept.has(expr.symbolId) || !!expr.topFunction;
      case "unary": return constant(expr.operand);
      case "binary": case "logical": case "nullish": return constant(expr.left) && constant(expr.right);
      case "conditional": return constant(expr.condition) && constant(expr.whenTrue) && constant(expr.whenFalse);
      case "template": return expr.expressions.every(constant);
      // Записи и кортежи неизменяемы: поле постоянной — постоянно.
      case "member": return ["record", "union", "error"].includes(expr.receiverKind) && constant(expr.object);
      case "index": return expr.object.type.kind === "tuple" && constant(expr.object);
      default: return false;
    }
  };
  const isComposable = (node: Node) => {
    if (node.kind !== "call") return false;
    const callee = node.callee as Node;
    return callee.kind === "ident" && (composables.has(callee.name as string) || hooks.has(callee.name as string));
  };
  /** Есть ли вне функций то, что нельзя повторить; значения самих composable-вызовов не в счёт. */
  const has = (value: unknown, test: (node: Node) => boolean): boolean => {
    if (Array.isArray(value)) return value.some(item => has(item, test));
    if (!isObject(value) || value.kind === "arrowFn" || isComposable(value)) return false;
    return test(value) || Object.entries(value).some(([key, item]) => key !== "type" && has(item, test));
  };
  /** Чтение или действие. */
  const reads = (value: unknown) => has(value, node => node.kind === "call" || node.kind === "methodCall");
  const containsComposable = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(containsComposable);
    if (!isObject(value) || value.kind === "arrowFn") return false;
    return isComposable(value) || Object.values(value).some(containsComposable);
  };

  /** Аргументы composable-вызова вычисляются на каждой перерисовке: читающие запоминаются. */
  const argumentsOnce = (call: LogicExpr & { kind: "call" }, before: LogicStmt[]): LogicExpr => ({
    ...call,
    args: call.args.map(arg => {
      const lifted = lift(arg, before) as LogicExpr;
      return reads(lifted) ? { ...lifted, once: true as const } : lifted;
    }),
  });
  /** Вложенные composable-вызовы выносятся перед оператором, чтобы остальное можно было запомнить. */
  function lift(value: unknown, before: LogicStmt[]): unknown {
    if (Array.isArray(value)) return value.map(item => lift(item, before));
    if (!isObject(value) || value.kind === "arrowFn") return value;
    if (isComposable(value)) {
      const call = argumentsOnce(value as unknown as LogicExpr & { kind: "call" }, before);
      const name = `__kiln_once_${++temps}`;
      before.push({ kind: "varDecl", name, symbolId: -1, mutable: false, type: call.type, init: call, span: call.span });
      return { kind: "ident", name, type: call.type, span: call.span };
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "type" ? item : lift(item, before)]));
  }
  /** Значение, которое берётся один раз. */
  function value(expr: LogicExpr, before: LogicStmt[], needed: (value: unknown) => boolean): LogicExpr {
    if (isComposable(expr as unknown as Node)) return argumentsOnce(expr as LogicExpr & { kind: "call" }, before);
    const need = needed(expr);
    if (need) return { ...(lift(expr, before) as LogicExpr), once: true };
    return containsComposable(expr) ? lift(expr, before) as LogicExpr : expr;
  }
  /** Постоянное берётся как есть, остальное один раз. */
  const changes = (expr: unknown) => !constant(expr as LogicExpr);
  const returns = (node: unknown): boolean => {
    if (Array.isArray(node)) return node.some(returns);
    if (!isObject(node) || node.kind === "arrowFn") return false;
    return node.kind === "return" || Object.values(node).some(returns);
  };

  function statement(stmt: LogicStmt): LogicStmt[] {
    const before: LogicStmt[] = [];
    let result: LogicStmt = stmt;
    switch (stmt.kind) {
      case "block":
        result = { ...stmt, statements: stmt.statements.flatMap(statement) };
        break;
      case "varDecl": {
        // `let` живёт в ссылке: присваивание из обработчика должно пережить перерисовку.
        const early = forward(stmt.symbolId);
        // Присваивается один раз, поэтому composable-вызов выносится: внутрь запоминания его не поместить.
        result = stmt.mutable
          ? { ...stmt, once: true, init: isComposable(stmt.init as unknown as Node)
            ? argumentsOnce(stmt.init as LogicExpr & { kind: "call" }, before) : lift(stmt.init, before) as LogicExpr }
          : early ? { ...stmt, once: true, init: lift(stmt.init, before) as LogicExpr }
          : { ...stmt, init: value(stmt.init, before, changes) };
        // Результат хука цель держит сама: хук отдаёт то, что запомнил.
        if (!stmt.mutable) kept.add(stmt.symbolId);
        break;
      }
      case "expr":
        // `onCleanup` различает регистрации по месту сам: повтор на перерисовке ничего не добавляет.
        result = isComposable(stmt.expr as unknown as Node) || isCleanup(stmt.expr)
          ? { ...stmt, expr: argumentsOnce(stmt.expr as LogicExpr & { kind: "call" }, before) }
          : { ...stmt, expr: lift(stmt.expr, before) as LogicExpr, once: true };
        break;
      case "return":
        if (stmt.value) result = { ...stmt, value: value(stmt.value, before, changes) };
        break;
      case "if":
        if (!returns(stmt)) return once(stmt);
        result = { ...stmt, condition: value(stmt.condition, before, reads),
          thenBranch: one(stmt.thenBranch), ...(stmt.elseBranch ? { elseBranch: one(stmt.elseBranch) } : {}) };
        break;
      default:
        if (returns(stmt)) { refuse(stmt); return [stmt]; }
        return once(stmt);
    }
    return [...before, result];
  }
  /** Оператор целиком, выполненный один раз. */
  const once = (stmt: LogicStmt): LogicStmt[] => {
    const before: LogicStmt[] = [];
    const inner = lift(stmt, before) as LogicStmt;
    return [...before, { kind: "block", scopeId: -1, span: stmt.span, statements: [inner], once: true }];
  };
  const isCleanup = (expr: LogicExpr) => expr.kind === "call" && expr.callee.kind === "ident" && expr.callee.name === "kilnUi_onCleanup";
  const one = (stmt: LogicStmt): LogicStmt => {
    const out = statement(stmt);
    return out.length === 1 ? out[0] : { kind: "block", scopeId: -1, transparent: true, span: stmt.span, statements: out };
  };

  return statements.flatMap(statement);
}
