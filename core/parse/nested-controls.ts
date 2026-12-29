/*
 * K129: a `button` or an `input` below a `button` in the tree of the DOM, at any depth. HTML forbids it, and
 * the parser of a browser ends the outer button where the inner one starts, so the tree of a template
 * differs from the written one. The walk goes through calls of components and their children.
 */
import type { Span } from "../ir/index.ts";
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

/** The content of one call: it is drawn where the component has `{props.children}`. */
interface Slot { nodes: UiNode[]; view: UiModule; at: At; stack: readonly UiComponent[]; slot?: Slot }

/** The name of the tag as the author wrote it: a default export has none of its own. */
const written = (view: UiModule, node: Tag) => /^<\s*([\w.$]+)/.exec(view.source.slice(node.span.start, node.span.end))?.[1] ?? node.name;

export function findNestedControls(views: UiModule[]): NestedControl[] {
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

  const walk = (node: UiNode, view: UiModule, at: At, slot: Slot | undefined, stack: readonly UiComponent[]): void => {
    const all = (nodes: UiNode[], next = at) => nodes.forEach(child => walk(child, view, next, slot, stack));
    if (node.kind === "fragment") return all(node.children);
    if (node.kind === "conditional") return all([node.yes, node.no]);
    if (node.kind === "callback") return all([node.body]);
    if (node.kind === "slot") {
      // The content is text of the caller: what brings it under the button is a call around that text, if any.
      slot?.nodes.forEach(child => walk(child, slot.view, { ...at, call: slot.at.call }, slot.slot, slot.stack));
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
      // A component inside itself shows what is below it by its second instance.
      if (stack.filter(item => item === target.component).length >= 2) {
        if (drawsChildren) all(nodes);
        return;
      }
      const next: At = { ...at, call: at.call ?? (at.outer && { view, span: node.span }),
        through: at.outer ? [...at.through, written(view, node)] : at.through };
      walk(target.component.body, target.view, next, { nodes, view, at, stack, slot }, [...stack, target.component]);
      return;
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
  for (const view of views) {
    for (const component of view.components) walk(component.body, view, { through: [] }, undefined, [component]);
  }
  return [...found.values()];
}
