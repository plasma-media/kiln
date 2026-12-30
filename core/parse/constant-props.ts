/**
 * KILN-99: which props of a component never change. A component which is not exported is called only
 * from the project; where every call gives one and the same constant to a prop, or none passes it, the
 * value an instance reads is the one it was made with. What a target saves on such a prop is its own.
 */
import type { LogicExpr } from "../logic/index.ts";
import { evaluate, type Known, type Scope } from "./call-conditions.ts";
import type { UiComponent, UiModule, UiNode } from "./ui.ts";

const conversions: Record<string, (value: unknown) => string | number | boolean> = {
  "global.String": String, "global.Number": Number, "global.Boolean": Boolean,
};

/** The value of an expression which is written as a constant, also through `String`, `Number`, `Boolean`. */
function constant(expression: LogicExpr, scope: Scope): Known | null {
  if (expression.kind === "call" && expression.args.length === 1 && conversions[expression.builtin ?? ""]) {
    const argument = constant(expression.args[0], scope);
    return argument && { value: conversions[expression.builtin!](argument.value) };
  }
  // No props are given: whatever reads one of the caller is not known.
  return evaluate(expression, scope);
}

/** The names of the props of each component which no call can change; `children` is never one. */
export function constantProps(views: UiModule[]): Map<UiComponent, Set<string>> {
  const components = new Map(views.flatMap(view => view.components.map(component =>
    [`${view.file}::${component.name}`, component] as const)));
  /** By component and prop: the one value of the calls seen so far, `null` where they differ. */
  const found = new Map<UiComponent, Map<string, string | null>>();

  const call = (node: Extract<UiNode, { kind: "tag" }>, scope: Scope) => {
    const target = components.get(`${node.componentFile}::${node.name}`);
    // An exported component has a public entry, which takes whatever its host gives.
    if (!target || target.exported) return;
    let values = found.get(target);
    const first = !values;
    if (!values) found.set(target, values = new Map());
    for (const { name } of target.props) {
      if (name === "children") continue;
      const attribute = node.attributes[name];
      const known = attribute?.kind === "value" && !node.spreadProps?.includes(name)
        ? constant(attribute.expression, scope) : null;
      const signature = !attribute ? "absent"
        : known ? JSON.stringify([typeof known.value, String(known.value)]) : null;
      values.set(name, first || values.get(name) === signature ? signature : null);
    }
  };

  const walk = (node: UiNode, scope: Scope): void => {
    switch (node.kind) {
      case "fragment": return node.children.forEach(child => walk(child, scope));
      case "conditional": walk(node.yes, scope); return walk(node.no, scope);
      case "callback": return walk(node.body, scope);
      case "tag":
        if (node.category === "component") call(node, scope);
        node.children.forEach(child => walk(child, scope));
        for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, scope);
    }
  };
  for (const view of views) for (const component of view.components) walk(component.body, { view, component });

  return new Map([...found].map(([component, values]) =>
    [component, new Set([...values].filter(([, value]) => value !== null).map(([name]) => name))]));
}
