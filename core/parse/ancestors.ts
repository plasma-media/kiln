/*
 * `.a:state .b`: which element above gives an element its condition. The browser matches any ancestor in
 * the DOM; a native build has only the elements of the same component around it. A rule for which the two differ
 * is refused, so the walk follows the tree of the DOM, through calls of components and their children.
 */
import type { JsxNode, Span } from "../ir/index.ts";
import { ancestorKey } from "../style/index.ts";
import type { CssIr, Selector } from "../style/index.ts";
import type { UiModule, UiNode } from "./ui.ts";

type Tag = Extract<UiNode, { kind: "tag" }>;

/** `.a:state` on one element, from the elements of its component around it: any of `from`. */
export interface AncestorCondition {
  /** `ancestorKey` of the selector. */
  key: string;
  /** Scoped name of `.a`. */
  scoped: string;
  state: string;
  from: Tag[];
}

export interface AncestorProblem { selector: string; reason: string; file: string; span: { start: number; end: number } }

/** Whether an element of this kind can be in the state at all. */
function possible(node: Tag, state: string): boolean {
  const control = node.name === "Button" || node.name === "Input";
  if (state === "focus" || state === "focus-visible") return control;
  if (state === "disabled") return control && Boolean(node.attributes.disabled);
  return true;
}

export function findAncestors(views: UiModule[], css: CssIr, calls: JsxNode[] = []) {
  const conditions = new Map<Tag, AncestorCondition[]>();
  /** The conditions which the elements below ask of an element, by `ancestorKey`. */
  const needs = new Map<Tag, Map<string, { scoped: string; state: string }>>();
  const problems: AncestorProblem[] = [];
  const rules = css.modules.flatMap(module => module.rules.flatMap(rule => rule.selectors.flatMap(selector =>
    selector.ancestor ? [{ file: module.file, span: rule.span, selector: selector as Selector & { ancestor: NonNullable<Selector["ancestor"]> } }] : [])));
  if (!rules.length) return { conditions, needs, problems };
  const text = ({ selector }: typeof rules[number]) =>
    `.${selector.ancestor.className}:${selector.ancestor.state} .${selector.className}`;
  const idOf = (rule: typeof rules[number]) => `${rule.file}\0${text(rule)}`;
  const linked = new Set<string>(), refused = new Set<string>();
  const refuse = (rule: typeof rules[number], reason: string) => {
    if (refused.has(idOf(rule))) return;
    refused.add(idOf(rule));
    problems.push({ selector: text(rule), reason, file: rule.file, span: rule.span });
  };

  for (const node of calls) {
    if (node.kind === "primitive") continue;
    const classes = new Set(node.attributes.flatMap(attribute => attribute.cssClasses ?? []).map(item => item.scoped));
    for (const rule of rules) {
      const scoped = [rule.selector.ancestor.scoped, rule.selector.scoped].find(name => classes.has(name));
      if (scoped) refuse(rule, `a class of the selector is on <${node.name}>, which is a component and not an element`);
    }
  }

  const sheets = new Map(views.map(view => [view, new Set(view.imports.flatMap(entry => entry.css ? [entry.css] : []))]));
  const classesOf = (node: Tag) => {
    const attribute = node.attributes.class;
    return new Set(attribute?.kind !== "classes" ? [] : attribute.entries.flatMap(entry =>
      css.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name] ?? []));
  };
  const components = new Map(views.flatMap(view => view.components.map(component =>
    [`${view.file}::${component.name}` as string, { view, component }] as const)));

  /** `frame` is one instance of a component: elements of one frame are one function of the output. */
  interface Above { node: Tag; classes: Set<string>; frame: number }
  interface Slot { nodes: UiNode[]; view: UiModule; frame: number; slot?: Slot }
  let frames = 0;
  const walk = (node: UiNode, view: UiModule, frame: number, above: Above[], slot: Slot | undefined, stack: readonly string[]): void => {
    const all = (nodes: UiNode[], next = above) => nodes.forEach(child => walk(child, view, frame, next, slot, stack));
    if (node.kind === "fragment") return all(node.children);
    if (node.kind === "conditional") return all([node.yes, node.no]);
    if (node.kind === "callback") return all([node.body]);
    if (node.kind === "slot") {
      slot?.nodes.forEach(child => walk(child, slot.view, slot.frame, above, slot.slot, stack));
      return;
    }
    if (node.kind !== "tag") return;
    const attributes = Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : []);
    if (node.category === "component") {
      const key = `${node.componentFile}::${node.name}`;
      const found = components.get(key);
      if (!found) return all([...node.children, ...attributes]);
      // A component inside itself shows every relation by its second instance.
      if (stack.filter(entry => entry === key).length < 2) {
        walk(found.component.body, found.view, ++frames, above, { nodes: node.children, view, frame, slot }, [...stack, key]);
      }
      return;
    }
    if (node.category === "flow") return all([...node.children, ...attributes]);
    const classes = classesOf(node);
    for (const rule of rules) {
      const { ancestor, scoped } = rule.selector;
      if (!classes.has(scoped)) continue;
      for (const entry of above) {
        if (!entry.classes.has(ancestor.scoped)) continue;
        if (entry.frame !== frame) {
          refuse(rule, `.${rule.selector.className} is inside .${ancestor.className} of another component`);
          continue;
        }
        linked.add(idOf(rule));
        if (!possible(entry.node, ancestor.state)) continue;
        const key = ancestorKey(ancestor);
        const list = conditions.get(node) ?? [];
        let found = list.find(item => item.key === key);
        if (!found) list.push(found = { key, scoped: ancestor.scoped, state: ancestor.state, from: [] });
        if (!found.from.includes(entry.node)) found.from.push(entry.node);
        conditions.set(node, list);
        needs.set(entry.node, (needs.get(entry.node) ?? new Map()).set(key, { scoped: ancestor.scoped, state: ancestor.state }));
      }
    }
    all([...node.children, ...attributes], [...above, { node, classes, frame }]);
  };
  for (const view of views) {
    for (const component of view.components) {
      walk(component.body, view, ++frames, [], undefined, [`${view.file}::${component.name}` as string]);
    }
  }

  // A rule of a sheet which no screen imports styles nothing, here or in a browser.
  const imported = new Set([...sheets.values()].flatMap(files => [...files]));
  for (const rule of rules) {
    if (!linked.has(idOf(rule)) && imported.has(rule.file)) {
      refuse(rule, `.${rule.selector.className} is never inside .${rule.selector.ancestor.className} in one component`);
    }
  }
  return { conditions, needs, problems };
}
