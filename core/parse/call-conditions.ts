/*
 * What a call of a component says about its conditions: the props written as literals, or not passed at
 * all. A condition which they decide closes a branch for that call. The values are those of JavaScript;
 * whatever is not understood is unknown, and then both branches count.
 */
import type { LogicExpr, LogicStmt } from "../logic/index.ts";
import type { UiComponent, UiModule } from "./ui.ts";

/** `absent`: the call did not pass the prop, which a default of `merge` tells from a passed `undefined`. */
export interface Known { value: string | number | boolean | null | undefined; absent?: true }

/** What the names of one instance of a component stand for. */
export interface Scope {
  view: UiModule;
  component: UiComponent;
  /** The props of the call, `null` for one which is not known; no map at all without a call. */
  props?: ReadonlyMap<string, Known | null>;
}

const locals = new Map<UiComponent, Map<number, LogicExpr>>();

/** `const f = () => e` and `const m = createMemo(() => e)` of the setup, by symbol. */
export function accessors(component: UiComponent): Map<number, LogicExpr> {
  let found = locals.get(component);
  if (found) return found;
  locals.set(component, found = new Map());
  const visit = (statement: LogicStmt): void => {
    if (statement.kind === "block") return statement.statements.forEach(visit);
    if (statement.kind !== "varDecl" || statement.mutable) return;
    let made: LogicExpr | undefined = statement.init;
    if (made.kind === "call" && made.callee.kind === "ident" && made.callee.name === "kilnUi_createMemo") made = made.args[0];
    if (made?.kind !== "arrowFn" || made.params.length) return;
    const body = made.body.kind === "expr" ? made.body.expr
      : made.body.statements.length === 1 && made.body.statements[0].kind === "return" ? made.body.statements[0].value
      : undefined;
    if (body) found!.set(statement.symbolId, body);
  };
  component.setup.forEach(visit);
  return found;
}

/**
 * Whether a prop of the component takes part in the expression, also in a part which is never computed
 * and through the accessors it calls.
 */
function mentionsProp(expression: unknown, component: UiComponent, seen = new Set<number>()): boolean {
  if (!expression || typeof expression !== "object") return false;
  const node = expression as Partial<Extract<LogicExpr, { kind: "ident" }>>;
  if (node.kind === "ident") {
    if (node.name!.startsWith("__kiln_prop_")) return true;
    const body = node.symbolId === undefined || seen.has(node.symbolId) ? undefined
      : accessors(component).get(node.symbolId);
    if (body) return mentionsProp(body, component, seen.add(node.symbolId!));
  }
  return Object.entries(expression).some(([key, value]) => key !== "type" && mentionsProp(value, component, seen));
}

/** The value of an expression where it is known. */
export function evaluate(expression: LogicExpr, scope: Scope): Known | null {
  const open = new Set<number>();
  const run = (node: LogicExpr): Known | null => {
    switch (node.kind) {
      case "booleanLiteral": case "numberLiteral": case "stringLiteral": return { value: node.value };
      // `undefined` lowers to the same literal as `null`: only the source tells them apart.
      case "nullLiteral": {
        const written = scope.view.source.slice(node.span.start, node.span.end);
        return written === "null" ? { value: null } : written === "undefined" ? { value: undefined } : null;
      }
      case "unary": {
        const operand = run(node.operand);
        if (!operand) return null;
        if (node.op === "!") return { value: !operand.value };
        return node.op === "-" && typeof operand.value === "number" ? { value: -operand.value } : null;
      }
      case "binary": {
        const left = run(node.left), right = run(node.right);
        if (!left || !right || node.op !== "===" && node.op !== "!==") return null;
        return { value: (left.value === right.value) === (node.op === "===") };
      }
      case "logical": {
        const left = run(node.left);
        if (!left) return null;
        if (node.op === "&&") return left.value ? run(node.right) : left;
        if (node.op === "||") return left.value ? left : run(node.right);
        return null;
      }
      case "nullish": {
        const left = run(node.left);
        if (!left) return null;
        if (left.value !== null && left.value !== undefined) return left;
        // A default of `merge` is not `??`: in a browser a passed `undefined` or `null` stays.
        const written = scope.view.source.slice(node.span.start, node.span.end).includes("??");
        return written || left.absent ? run(node.right) : null;
      }
      case "conditional": {
        const test = run(node.condition);
        return test && run(test.value ? node.whenTrue : node.whenFalse);
      }
      case "call": {
        if (node.builtin === "nonNull") return run(node.args[0]);
        if (node.callee.kind !== "ident" || node.args.length) return null;
        if (node.callee.name.startsWith("__kiln_prop_")) {
          if (!scope.props) return null;
          const passed = scope.props.get(node.callee.name.slice("__kiln_prop_".length));
          return passed === undefined ? { value: undefined, absent: true } : passed;
        }
        const symbol = node.callee.symbolId;
        const body = symbol === undefined ? undefined : accessors(scope.component).get(symbol);
        if (!body || open.has(symbol!)) return null;
        open.add(symbol!);
        const value = run(body);
        open.delete(symbol!);
        return value;
      }
      default: return null;
    }
  };
  return run(expression);
}

/**
 * Whether the condition holds for this call: `undefined` when that is not known, and for a condition
 * which no prop takes part in.
 */
export function decides(expression: LogicExpr, scope: Scope): boolean | undefined {
  const known = evaluate(expression, scope);
  return known && mentionsProp(expression, scope.component) ? Boolean(known.value) : undefined;
}
