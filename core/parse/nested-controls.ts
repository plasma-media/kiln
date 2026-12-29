/*
 * K129: a `button` or an `input` below a `button` in the tree of the DOM, at any depth. HTML forbids it, and
 * the parser of a browser ends the outer button where the inner one starts, so the tree of a template
 * differs from the written one. The walk goes through calls of components and their children, and leaves
 * out what the props of a call close (`call-conditions.ts`).
 */
import type { Span } from "../ir/index.ts";
import { decides, evaluate, type Known, type Scope } from "./call-conditions.ts";
import type { UiComponent, UiModule, UiNode } from "./ui.ts";

type Tag = Extract<UiNode, { kind: "tag" }>;

export interface NestedControl {
  /** What the author changes: the inner element, or the call which brings it into the button. */
  view: UiModule;
  span: Span;
  /** HTML name of the inner element. */
  inner: "button" | "input";
  outer: { view: UiModule; span: Span };
  /** The components the way from the outer button to the inner element goes through. */
  through: string[];
}

interface At {
  /** The nearest button above. */
  outer?: { view: UiModule; span: Span };
  /** The first call of a component below `outer`, in the markup around the button. */
  call?: { view: UiModule; span: Span };
  through: string[];
}

/** One instance on the way; `props` is what its call said, to tell a recursion which goes on differently. */
interface Instance { component: UiComponent; props: string }

/** The content of one call: it is drawn where the component has `{props.children}`. */
interface Slot { nodes: UiNode[]; scope: Scope; at: At; stack: readonly Instance[]; slot?: Slot }

/** The name of the tag as the author wrote it: a default export has none of its own. */
const written = (view: UiModule, node: Tag) => /^<\s*([\w.$]+)/.exec(view.source.slice(node.span.start, node.span.end))?.[1] ?? node.name;

export function findNestedControls(views: UiModule[],
  /** Components which are opened by themselves too, whatever calls them: the screens of the routes. */
  screens: readonly { file: string; name: string }[] = []): NestedControl[] {
  const components = new Map(views.flatMap(view => view.components.map(component =>
    [`${view.file}::${component.name}`, { view, component }] as const)));
  const found = new Map<string, NestedControl>();
  const draws = new Map<UiComponent, boolean>();
  const hasSlot = (node: UiNode): boolean => node.kind === "slot" ||
    node.kind === "fragment" && node.children.some(hasSlot) ||
    node.kind === "conditional" && (hasSlot(node.yes) || hasSlot(node.no)) ||
    node.kind === "callback" && hasSlot(node.body) ||
    node.kind === "tag" && (Boolean(node.spreadsChildren) || inside(node).some(hasSlot));
  const inside = (node: Tag) => [...node.children,
    ...Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : [])];

  /** What the props of the call say: a prop which the map lacks was not passed. */
  const passed = (node: Tag, scope: Scope) => {
    const props = new Map<string, Known | null>();
    for (const [name, attribute] of Object.entries(node.attributes)) {
      const known = attribute.kind === "value" && !node.spreadProps?.includes(name)
        ? evaluate(attribute.expression, scope) : null;
      // What is passed on is passed, even when it was absent here.
      props.set(name, known && { value: known.value });
    }
    return props;
  };
  const signature = (props: ReadonlyMap<string, Known | null>) => JSON.stringify([...props]
    .map(([name, known]) => [name, known ? [typeof known.value, String(known.value)] : null])
    .sort(([a], [b]) => String(a) < String(b) ? -1 : 1));

  const visited = new Set<UiComponent>();
  const walk = (node: UiNode, scope: Scope, at: At, slot: Slot | undefined, stack: readonly Instance[]): void => {
    const view = scope.view;
    const all = (nodes: UiNode[], next = at) => nodes.forEach(child => walk(child, scope, next, slot, stack));
    if (node.kind === "fragment") return all(node.children);
    if (node.kind === "conditional") {
      const holds = decides(node.test, scope);
      return all(holds === undefined ? [node.yes, node.no] : [holds ? node.yes : node.no]);
    }
    if (node.kind === "callback") return all([node.body]);
    if (node.kind === "slot") {
      // The content is text of the caller: what brings it under the button is a call around that text, if any.
      slot?.nodes.forEach(child => walk(child, slot.scope, { ...at, call: slot.at.call }, slot.slot, slot.stack));
      return;
    }
    if (node.kind !== "tag") return;
    if (node.category === "component") {
      const target = components.get(`${node.componentFile}::${node.name}`);
      if (!target) return all(inside(node));
      // A spread of the props hands the children over, as a browser build does.
      const nodes: UiNode[] = node.spreadsChildren
        ? [...node.children, { kind: "slot", name: "children", span: node.span }] : node.children;
      let drawsChildren = draws.get(target.component);
      if (drawsChildren === undefined) draws.set(target.component, drawsChildren = hasSlot(target.component.body));
      const props = passed(node, scope);
      const instance = { component: target.component, props: signature(props) };
      // A component inside itself with the same props shows what is below it by its second instance.
      if (stack.filter(item => item.component === instance.component && item.props === instance.props).length >= 2) {
        if (drawsChildren) all(nodes);
        return;
      }
      const next: At = { ...at, call: at.call ?? (at.outer && { view, span: node.span }),
        through: at.outer ? [...at.through, written(view, node)] : at.through };
      visited.add(target.component);
      walk(target.component.body, { ...target, props }, next, { nodes, scope, at, stack, slot }, [...stack, instance]);
      return;
    }
    if (node.category === "flow" && (node.name === "Show" || node.name === "Switch")) {
      const fallback = node.attributes.fallback;
      const otherwise = fallback?.kind === "node" ? [fallback.node] : [];
      const when = (tag: Tag) => tag.attributes.when?.kind === "value"
        ? decides(tag.attributes.when.expression, scope) : undefined;
      if (node.name === "Show") {
        const holds = when(node);
        return all(holds === undefined ? inside(node) : holds ? node.children : otherwise);
      }
      // The first `Match` which holds is drawn, and nothing after it.
      const flat = (child: UiNode): UiNode[] => child.kind === "fragment" ? child.children.flatMap(flat) : [child];
      const matches = node.children.flatMap(flat);
      if (matches.every((child): child is Tag => child.kind === "tag" && child.category === "flow" && child.name === "Match")) {
        for (const match of matches) {
          const holds = when(match);
          if (holds === false) continue;
          all(inside(match));
          if (holds) return;
        }
        return all(otherwise);
      }
    }
    let next = at;
    if (node.category === "primitive" && (node.name === "Button" || node.name === "Input")) {
      const inner = node.name === "Button" ? "button" : "input";
      if (at.outer) {
        const where = at.call ?? { view, span: node.span };
        const key = `${where.view.file}:${where.span.start}`;
        if (!found.has(key)) found.set(key, { ...where, inner, outer: at.outer, through: at.through });
      }
      if (inner === "button") next = { outer: { view, span: node.span }, through: [] };
    }
    all(inside(node), next);
  };
  /** A walk of a component by itself: nothing is known about its props. */
  const open = ({ view, component }: { view: UiModule; component: UiComponent }) => {
    visited.add(component);
    walk(component.body, { view, component }, { through: [] }, undefined, [{ component, props: "" }]);
  };
  const called = new Set<UiComponent>();
  for (const { component } of components.values()) {
    const look = (node: UiNode): void => {
      if (node.kind === "fragment") node.children.forEach(look);
      else if (node.kind === "conditional") [node.yes, node.no].forEach(look);
      else if (node.kind === "callback") look(node.body);
      else if (node.kind === "tag") {
        const target = node.category === "component" && components.get(`${node.componentFile}::${node.name}`);
        if (target && target.component !== component) called.add(target.component);
        inside(node).forEach(look);
      }
    };
    look(component.body);
  }
  const screen = new Set(screens.map(item => `${item.file}::${item.name}`));
  // A component which others call is judged by their calls.
  for (const [key, item] of components) {
    if (!called.has(item.component) || screen.has(key)) open(item);
  }
  // What no such walk reached: components which only call each other, or only where a branch is closed.
  for (const item of components.values()) if (!visited.has(item.component)) open(item);
  return [...found.values()];
}
