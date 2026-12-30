/**
 * KILN-94: which places of the markup deserve an update boundary of their own. A signal written to
 * must run only the place which reads it; this says, for every place which reads something that
 * changes, what would be run with it were it to have no boundary. What a boundary is, and whether it is
 * worth its price where an element is created many times, is for the target to decide.
 */
import type { LogicExpr } from "../logic/index.ts";
import type { UiComponent, UiModule, UiNode } from "./ui.ts";

export type ReadKind = "content" | "class" | "attribute";

export interface UpdateBoundary {
  /** What the place reads. */
  reads: ReadKind[];
  /** Other places run by the same code, outside of this one: a read here would run them again. */
  siblings: boolean;
  /** Places inside this one which have work of their own. */
  children: boolean;
  /**
   * The place is a part of an item of a list which holds no list of its own: it is created once per
   * item, so whatever a boundary costs on creation is paid once per item.
   */
  repeated: boolean;
  /**
   * The place deserves a boundary around it: something beside it would be run by its read. Never inside
   * a repeated item, where it would be paid for by every item and by every such place of it.
   */
  own: boolean;
  /**
   * What is inside deserves to run apart from the read of the place. Inside a repeated item only the
   * element at the root of the item may ask for it, so that an item pays for one boundary at most.
   */
  within: boolean;
}

type Tag = Extract<UiNode, { kind: "tag" }>;

const lists = new Set(["For", "VirtualList"]);

/** Whether evaluating the expression may read what changes: it calls a function of the program. */
export function readsLive(expression: LogicExpr): boolean {
  let live = false;
  const walk = (value: unknown): void => {
    if (live || !value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(walk);
    const node = value as { kind?: string; builtin?: unknown; receiverKind?: string };
    // A function which is only made reads nothing until it is called.
    if (node.kind === "arrowFn") return;
    if (node.kind === "call" && !node.builtin ||
        node.kind === "methodCall" && !node.builtin && (node.receiverKind === "record" || node.receiverKind === "dict")) {
      live = true;
      return;
    }
    // Callbacks of the methods of collections run at once.
    if (node.kind === "methodCall") {
      for (const argument of (value as { args: LogicExpr[] }).args) {
        if (argument.kind === "arrowFn") walk((argument as { body: unknown }).body);
      }
    }
    for (const [key, child] of Object.entries(value)) if (key !== "type" && key !== "span") walk(child);
  };
  walk(expression);
  return live;
}

const componentKey = (file: string, name: string) => `${file}::${name}`;

/** Methods of collections which change the collection itself. */
const mutating = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin",
  "set", "add", "delete", "clear"]);

/** The variable at the bottom of `a.b[i].c`. */
function rootName(expression: LogicExpr): string | undefined {
  if (expression.kind === "ident") return expression.name;
  if (expression.kind === "member" || expression.kind === "index") return rootName(expression.object);
  return undefined;
}

/**
 * Whether the markup of a component shows a variable which the component changes without a signal.
 * Nothing says when such a value changed: it is read again when the code around runs for any other
 * reason, so that code is left whole.
 */
function showsPlainState(component: UiComponent): boolean {
  const changed = new Set<string>(), shown = new Set<string>();
  const walk = (value: unknown, markup: boolean): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(item => walk(item, markup));
    const node = value as { kind?: string; [key: string]: unknown };
    const name = node.kind === "assign" ? rootName(node.target as LogicExpr)
      : node.kind === "update" ? rootName(node.operand as LogicExpr)
      : node.kind === "methodCall" && node.builtin && mutating.has(node.method as string)
        ? rootName(node.object as LogicExpr) : undefined;
    if (name) changed.add(name);
    if (markup && node.kind === "ident") shown.add(node.name as string);
    // What a function does when it is called later is not shown by the markup.
    const shows = markup && node.kind !== "arrowFn";
    for (const [key, child] of Object.entries(node)) if (key !== "type" && key !== "span") walk(child, shows);
  };
  walk(component.setup, false);
  walk(component.body, true);
  return [...changed].some(name => shown.has(name));
}

/** The nodes directly inside a node, whether children or given by an attribute. */
function inside(node: UiNode): UiNode[] {
  switch (node.kind) {
    case "fragment": return node.children;
    case "conditional": return [node.yes, node.no];
    case "callback": return [node.body];
    case "tag": return [...node.children,
      ...Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : [])];
    default: return [];
  }
}

/** A value, or a choice between values: no element of its own. */
const plain = (node: UiNode): boolean => node.kind === "value" || node.kind === "conditional" && plain(node.yes) && plain(node.no);

/** Whether the node shows only values, so that they are its own content and not places of their own. */
const textual = (node: Tag) => (node.name === "Text" || node.name === "Button") && node.children.length > 0 &&
  node.children.every(plain);

function valueLive(node: UiNode): boolean {
  if (node.kind === "value") return readsLive(node.expression);
  return node.kind === "conditional" && (readsLive(node.test) || valueLive(node.yes) || valueLive(node.no));
}

function tagReads(node: Tag): ReadKind[] {
  if (node.category !== "primitive") return [];
  const reads = new Set<ReadKind>();
  if (textual(node) && node.children.some(valueLive)) reads.add("content");
  for (const [name, attribute] of Object.entries(node.attributes)) {
    if (attribute.kind === "classes") {
      if (attribute.entries.some(entry => entry.test && readsLive(entry.test))) reads.add("class");
    } else if (attribute.kind === "value" && !/^on[A-Z]/.test(name) && name !== "ref" && name !== "keyed" &&
        readsLive(attribute.expression)) {
      reads.add("attribute");
    }
  }
  return [...reads];
}

export function updateBoundaries(views: UiModule[]): Map<UiNode, UpdateBoundary> {
  const components = new Map(views.flatMap(module => module.components.map(component =>
    [componentKey(module.file, component.name), component] as const)));
  const calledBy = (node: Tag) => node.category === "component"
    ? components.get(componentKey(node.componentFile ?? "", node.name)) : undefined;

  const holding = new Map<UiNode, boolean>();
  /** Whether there is a list in the node or in the components it calls. */
  const holdsList = (node: UiNode): boolean => {
    let found = holding.get(node);
    if (found !== undefined) return found;
    holding.set(node, false);
    found = node.kind === "tag" && (lists.has(node.name) ||
      Boolean(calledBy(node) && holdsList(calledBy(node)!.body))) || inside(node).some(holdsList);
    holding.set(node, found);
    return found;
  };

  /** Components which are created once per item and hold no list, and those of them which are the item. */
  const repeated = new Set<UiNode>(), items = new Set<UiNode>();
  /** `direct`: nothing of the item is around the node, so that what it shows is the item itself. */
  const reach = (node: UiNode, item: boolean, direct: boolean, seen: Set<string>): void => {
    if (node.kind === "tag") {
      const called = calledBy(node);
      const key = `${node.componentFile}::${node.name}::${item}::${direct}`;
      if (called && !seen.has(key)) {
        seen.add(key);
        if (item && !holdsList(called.body)) {
          repeated.add(called.body);
          if (direct) items.add(called.body);
        }
        reach(called.body, item, direct, seen);
      }
      const list = lists.has(node.name);
      for (const child of inside(node)) {
        // A condition around the item adds no element of its own.
        reach(child, item || list, list || direct && node.category === "flow", seen);
      }
      return;
    }
    for (const child of inside(node)) reach(child, item, direct, seen);
  };
  const seen = new Set<string>();
  for (const component of components.values()) reach(component.body, false, false, seen);

  const result = new Map<UiNode, UpdateBoundary>();
  /** `value`: a value which is a place of its own, not the content of a text. */
  const readsOf = (node: UiNode, value: boolean): ReadKind[] => node.kind === "tag" ? tagReads(node)
    : value && valueLive(node) ? ["content"] : [];

  /** A region is what one run of code evaluates: the body of a component, of a branch or of an item. */
  const region = (root: UiNode, item: boolean, top: boolean): void => {
    const places: { node: UiNode; reads: ReadKind[] }[] = [];
    const work: UiNode[][] = [];
    const walk = (node: UiNode, path: UiNode[], value: boolean): void => {
      const here = [...path, node];
      const flow = node.kind === "tag" && node.category === "flow";
      const reads = readsOf(node, value);
      if (reads.length) places.push({ node, reads });
      if (reads.length || node.kind === "tag" && node.category !== "primitive") work.push(here);
      if (node.kind === "tag" && flow) {
        // A branch and an item run apart; what lists and conditions are given is read by the flow itself.
        for (const child of inside(node)) {
          const list = lists.has(node.name);
          if (child.kind === "callback") {
            region(child.body, item || list && !holdsList(child.body), list);
          } else region(child, item, false);
        }
        return;
      }
      if (node.kind === "callback") return region(node.body, item || !holdsList(node.body), false);
      const text = node.kind === "tag" && textual(node);
      // The content of a text and the arms of a choice between values are parts of their place.
      if (text || node.kind === "conditional" && plain(node)) return;
      for (const child of inside(node)) walk(child, here, node.kind === "tag" || node.kind === "fragment" ? true : value);
    };
    walk(root, [], root.kind !== "tag");
    for (const place of places) {
      // Whatever else the same run evaluates, what is above the place included.
      const siblings = place.node !== root && work.some(path => !path.includes(place.node));
      const children = work.some(path => path.includes(place.node) && path.at(-1) !== place.node);
      result.set(place.node, {
        reads: place.reads, siblings, children, repeated: item,
        own: siblings && !item,
        within: children && (!item || top && place.node === root),
      });
    }
  };
  for (const component of components.values()) {
    if (!showsPlainState(component)) region(component.body, repeated.has(component.body), items.has(component.body));
  }
  return result;
}
