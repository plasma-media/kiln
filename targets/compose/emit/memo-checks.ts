/**
 * KILN-70: what has to have had a value before a part of the markup is composed. Only a memo of the
 * component which the markup reads in this state may hide anything, or be computed ahead of its read.
 */
import type { UiComponent, UiNode, UiValue } from "@plasma-media/kiln-core/parse";
import type { LogicExpr, LogicStmt } from "@plasma-media/kiln-core/logic";

/** A read which the markup may make: an expression, or those evaluated only when `when` says so. */
export type Probe = { expr: LogicExpr } | { when: LogicExpr; is: boolean; then: Probe[] };

export interface MemoChecks {
  /** Memos which the part starting at this node always reads. */
  parts: Map<UiNode, string[]>;
  /** What a node reads on some condition: the expressions themselves tell whether they can be read. */
  probes: Map<UiNode, { memos: string[]; probes: Probe[] }>;
}

type Tag = Extract<UiNode, { kind: "tag" }>;
type Fields = Record<string, unknown>;

/**
 * Calls `seen` for every part of an expression which is evaluated whenever the expression is: not a
 * branch of `?:`, not the right of `&&`, `||` or `??`, not after `?.`, not the body of an arrow.
 */
function always(value: unknown, seen: (node: Fields) => void): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) { value.forEach(item => always(item, seen)); return; }
  const node = value as Fields;
  seen(node);
  switch (node.kind) {
    case "arrowFn": return;
    case "conditional": always(node.condition, seen); return;
    case "logical": case "nullish": always(node.left, seen); return;
    case "call": always(node.callee, seen); if (!node.optionalCall) always(node.args, seen); return;
    case "methodCall": always(node.object, seen); if (!node.optional && !node.optionalCall) always(node.args, seen); return;
    case "index": always(node.object, seen); if (!node.optional) always(node.index, seen); return;
    default: Object.values(node).forEach(item => always(item, seen));
  }
}

const PROP = "__kiln_prop_";
/** The property a call reads: `props.x`, or `props.x()` of a function property. */
function propRead(node: Fields, functions: ReadonlySet<string>): string | undefined {
  if (node.kind !== "call") return;
  let callee = node.callee as Fields;
  const twice = callee.kind === "call";
  if (twice) callee = callee.callee as Fields;
  if (callee?.kind !== "ident" || !String(callee.name).startsWith(PROP)) return;
  const name = String(callee.name).slice(PROP.length);
  return functions.has(name) === twice ? name : undefined;
}

const isHandler = (name: string) => /^on[A-Z]/.test(name);
/** `Overlay` composes its content only while open; `Switch` evaluates the `when` of every `Match` itself. */
const composesChildren = (node: Tag) => node.category === "primitive" && node.name !== "Overlay" || node.name === "Switch";

/** The properties which the markup of a component reads whenever it is composed. */
export function alwaysReadProps(find: (tag: Tag) => UiComponent | undefined) {
  const known = new Map<UiComponent, Set<string>>();
  const of = (component: UiComponent): Set<string> => {
    let found = known.get(component);
    if (found) return found;
    known.set(component, found = new Set());
    const functions = new Set(component.props.filter(prop => prop.type.kind === "function").map(prop => prop.name));
    const read = (expr: LogicExpr) => always(expr, node => { const name = propRead(node, functions); if (name) found.add(name); });
    const visit = (node: UiNode) => {
      for (const provided of node.provided ?? []) read(provided.value);
      if (node.kind === "value") read(node.expression);
      else if (node.kind === "conditional") read(node.test);
      else if (node.kind === "fragment") node.children.forEach(visit);
      else if (node.kind === "tag") {
        const child = node.category === "component" ? find(node) : undefined;
        for (const [name, value] of Object.entries(node.attributes)) {
          if (value.kind === "classes") value.entries.forEach(entry => entry.test && read(entry.test));
          else if (value.kind === "style") [value.style.width, value.style.height].forEach(size => size && read(size.expression));
          else if (value.kind !== "value" || isHandler(name)) continue;
          else if (node.category !== "component") { if (!(node.name === "Show" && name === "fallback")) read(value.expression); }
          else if (child && of(child).has(name)) {
            // Passed on: a function property which the child calls is read here.
            const passed = value.expression as unknown as Fields;
            const on = passed.kind === "call" && (passed.callee as Fields).kind === "ident" ? String((passed.callee as Fields).name) : "";
            if (on.startsWith(PROP)) found.add(on.slice(PROP.length));
            else read(value.expression);
          }
        }
        if (composesChildren(node)) node.children.forEach(visit);
      }
    };
    visit(component.body);
    return found;
  };
  return of;
}

export function memoChecks(component: UiComponent, find: (tag: Tag) => UiComponent | undefined,
  readProps: (component: UiComponent) => Set<string>): MemoChecks {
  const memos = new Map<number, string>();
  /** The memos each local function reads, itself or through another. */
  const through = new Map<number, string[]>();
  const reached = (value: unknown, into = new Set<string>()): Set<string> => {
    if (!value || typeof value !== "object") return into;
    const node = value as Fields;
    if (node.kind === "ident") {
      const memo = memos.get(node.symbolId as number);
      if (memo) into.add(memo);
      through.get(node.symbolId as number)?.forEach(name => into.add(name));
    }
    Object.values(node).forEach(item => reached(item, into));
    return into;
  };
  const declare = (setup: LogicStmt[]) => {
    for (const stmt of setup) {
      if (stmt.kind !== "varDecl") continue;
      if (stmt.init.kind === "call" && stmt.init.callee.kind === "ident" && stmt.init.callee.name === "kilnUi_createMemo") {
        memos.set(stmt.symbolId, stmt.name);
      } else if (stmt.init.kind === "arrowFn") {
        const read = reached(stmt.init);
        if (read.size) through.set(stmt.symbolId, [...read]);
      }
    }
  };
  declare(component.setup);

  const checks: MemoChecks = { parts: new Map(), probes: new Map() };
  const scope = (root: UiNode, above: ReadonlySet<string>) => {
    if (root.kind === "callback") {
      declare(root.setup);
      scope(root.body, above);
      return;
    }
    const own = new Set<string>();
    const parts: UiNode[] = [];
    const conditional = new Map<UiNode, { memos: Set<string>; probes: Probe[] }>();
    /** One expression which `node` evaluates, under the conditions of `under`. */
    const read = (node: UiNode, expr: LogicExpr, under: { when: LogicExpr; is: boolean }[] = [], bare = false) => {
      const sure = new Set<string>();
      always(expr, part => {
        const callee = part.kind === "call" ? part.callee as Fields : bare ? part : undefined;
        const memo = callee?.kind === "ident" ? memos.get(callee.symbolId as number) : undefined;
        if (memo) sure.add(memo);
      });
      if (!under.length) sure.forEach(name => own.add(name));
      const maybe = [...reached(expr)].filter(name => under.length || !sure.has(name));
      // An arrow is not called by evaluating it.
      if (!maybe.length || expr.kind === "arrowFn") return;
      let entry = conditional.get(node);
      if (!entry) conditional.set(node, entry = { memos: new Set(), probes: [] });
      maybe.forEach(name => entry.memos.add(name));
      let probe: Probe = { expr };
      for (const { when, is } of [...under].reverse()) probe = { when, is, then: [probe] };
      entry.probes.push(probe);
    };
    const attribute = (node: Tag, name: string, value: UiValue) => {
      if (value.kind === "node") return part(node, value.node);
      if (value.kind === "classes") value.entries.forEach(entry => entry.test && read(node, entry.test));
      else if (value.kind === "style") [value.style.width, value.style.height].forEach(size => size && read(node, size.expression));
      else if (value.kind !== "value" || isHandler(name)) return;
      else if (node.category === "component") {
        // A property is read by the component which gets it: one it may not read hides nothing.
        const child = find(node);
        if (child && readProps(child).has(name)) read(node, value.expression, [], true);
      } else {
        const when = node.attributes.when;
        read(node, value.expression, node.name === "Show" && name === "fallback" && when?.kind === "value"
          ? [{ when: when.expression, is: false }] : []);
      }
    };
    /** A node which composition may leave out. Its text is evaluated by the node which holds it. */
    const part = (holder: UiNode, node: UiNode) => node.kind === "value" ? read(holder, node.expression) : parts.push(node);
    /** Text which `holder` puts together itself, under a condition. */
    const text = (holder: UiNode, node: UiNode, under: { when: LogicExpr; is: boolean }[]) => {
      if (node.kind === "value") read(holder, node.expression, under);
      else if (node.kind === "conditional") {
        read(holder, node.test, under);
        text(holder, node.yes, [...under, { when: node.test, is: true }]);
        text(holder, node.no, [...under, { when: node.test, is: false }]);
      } else if (node.kind === "fragment") node.children.forEach(child => text(holder, child, under));
      else parts.push(node);
    };
    const textOnly = (node: UiNode): boolean => node.kind === "value" || node.kind === "conditional" && textOnly(node.yes) && textOnly(node.no) ||
      node.kind === "fragment" && node.children.every(textOnly);
    const visit = (node: UiNode, holder: UiNode = node) => {
      for (const provided of node.provided ?? []) read(node, provided.value);
      if (node.kind === "value") read(holder, node.expression);
      else if (node.kind === "conditional") {
        if (textOnly(node)) text(holder, node, []);
        else { read(node, node.test); part(node, node.yes); part(node, node.no); }
      } else if (node.kind === "fragment") node.children.forEach(child => visit(child, holder));
      else if (node.kind === "callback") parts.push(node);
      else if (node.kind === "tag") {
        for (const [name, value] of Object.entries(node.attributes)) if (node.name !== "Match") attribute(node, name, value);
        if (node.name === "Switch") {
          // The `when` of a `Match` is evaluated only after those before it were false.
          const earlier: { when: LogicExpr; is: boolean }[] = [];
          for (const match of node.children) {
            if (match.kind !== "tag" || match.name !== "Match") continue;
            const when = match.attributes.when;
            if (when?.kind === "value") {
              read(node, when.expression, [...earlier]);
              earlier.push({ when: when.expression, is: false });
            }
            match.children.forEach(child => child.kind === "callback" ? parts.push(child) : part(match, child));
          }
          return;
        }
        const inline = composesChildren(node);
        node.children.forEach(child => child.kind === "callback" ? parts.push(child) : inline ? visit(child, node) : part(node, child));
      }
    };
    visit(root);
    const fresh = [...own].filter(name => !above.has(name));
    if (fresh.length) checks.parts.set(root, fresh);
    const inner = new Set([...above, ...fresh]);
    for (const [node, { memos: read, probes }] of conditional) {
      const left = [...read].filter(name => !inner.has(name));
      if (left.length) checks.probes.set(node, { memos: left, probes });
    }
    parts.forEach(node => scope(node, inner));
  };
  scope(component.body, new Set());
  return checks;
}
