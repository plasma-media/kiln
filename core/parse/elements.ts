/**
 * KILN-26: what an element is depends on its CSS. A `div` whose class scrolls becomes `Scroll`; a `div`
 * without `display` is a block container, and Kiln builds it as a column of full-width children. Where
 * a browser would lay the children out differently, it is an error here.
 */
import { cascade, type CssIr, type CssModule, type CssValue } from "../style/index.ts";
import { elementStyles } from "./index.ts";
import type { UiModule, UiNode, UiSvgSpec } from "./ui.ts";

type Tag = Extract<UiNode, { kind: "tag" }>;
type Styles = NonNullable<ReturnType<typeof elementStyles>>;
export type ElementReport = (code: "KCSS0026" | "KCSS0027", reason: string, file: string,
  value: { span: { start: number; end: number } }) => void;

interface Info { node: Tag; view: UiModule; sheets: CssModule[]; styles: Styles | undefined }
/** The component call whose children an element is. */
interface Call { component: string; file: string; span: { start: number; end: number } }
/** What `{props.children}` of a component body stands for in one call of it. */
interface Slot { id: number; nodes: UiNode[]; view: UiModule; outer: Slot | undefined; call: Call; around?: Tag }
interface Child {
  /** `undefined`: a text value. */
  info: Info | undefined;
  /** The root of a component, which other containers may place too. */
  viaComponent: boolean;
  span: { start: number; end: number };
  /** Set when a slot put the child here: errors about it belong to the call. */
  call?: Call;
}
/** The children of an element as its variants may show them. */
type Tree = { leaf: Child; empty: boolean } | { seq: Tree[] } | { alt: Tree[] } | { repeat: Tree };
/** Which children may come first and last, and which may be neighbours. */
interface Order { empty: boolean; first: Set<Child>; last: Set<Child>; pairs: [Child, Child][]; all: Child[] }

const nothing: Tree = { seq: [] };
const union = <T>(a: Set<T>, b: Set<T>) => new Set([...a, ...b]);

function orderOf(tree: Tree): Order {
  if ("leaf" in tree) {
    const own = new Set([tree.leaf]);
    return { empty: tree.empty, first: own, last: own, pairs: [], all: [tree.leaf] };
  }
  const meet = (a: Set<Child>, b: Set<Child>) => [...a].flatMap(one => [...b].map(two => [one, two] as [Child, Child]));
  if ("repeat" in tree) {
    const item = orderOf(tree.repeat);
    return { ...item, empty: true, pairs: [...item.pairs, ...meet(item.last, item.first)] };
  }
  const parts = ("seq" in tree ? tree.seq : tree.alt).map(orderOf);
  if ("alt" in tree) {
    return parts.reduce((a, b) => ({ empty: a.empty || b.empty, first: union(a.first, b.first), last: union(a.last, b.last),
      pairs: [...a.pairs, ...b.pairs], all: [...a.all, ...b.all] }));
  }
  return parts.reduce((a, b) => ({
    empty: a.empty && b.empty,
    first: a.empty ? union(a.first, b.first) : a.first,
    last: b.empty ? union(a.last, b.last) : b.last,
    pairs: [...a.pairs, ...b.pairs, ...meet(a.last, b.first)],
    all: [...a.all, ...b.all],
  }), { empty: true, first: new Set<Child>(), last: new Set<Child>(), pairs: [], all: [] } as Order);
}

const stopProperties = new Set(["stop-color", "stop-opacity"]);
const flexOnly = ["flex-direction", "flex-wrap", "justify-content", "align-items", "align-content", "row-gap", "column-gap"];
const itemOnly = ["flex-grow", "flex-shrink", "flex-basis", "align-self", "order"];
/** What makes a lone `span` in a block container look different from a block. */
const boxProperty = /^(width|height|min-|max-|padding|margin|border|background|font-size|line-height|text-align|transform|translate|scale|rotate|aspect-ratio|box-shadow|outline|overflow)/;
const inlineKinds = new Set(["span", "img", "input", "svg"]);
const containerKinds = new Set(["Box", "Scroll", "Overlay"]);

const given = (value: CssValue | undefined) => value !== undefined && !/^(?:0[a-z%]*|auto|initial|unset|none|normal)$/.test(value.css);
const displayOf = (declarations: Styles["worlds"][number]["declarations"]) => declarations.display?.css;

/**
 * Marks `Scroll` elements and children of block containers in `views`; `renamed` hears about every
 * element which became a `Scroll`.
 */
export function resolveElements(views: UiModule[], css: CssIr, report: ElementReport, renamed: (file: string, start: number) => void) {
  const sheetsOf = new Map(views.map(view => {
    const imported = new Set(view.imports.flatMap(entry => entry.css ? [entry.css] : []));
    return [view, css.modules.filter(sheet => imported.has(sheet.file))];
  }));
  const components = new Map<string, { view: UiModule; body: UiNode }>(views.flatMap(view => view.components.map(component =>
    [`${view.file}::${component.name}`, { view, body: component.body }] as [string, { view: UiModule; body: UiNode }])));
  const infos = new Map<Tag, Info>();
  const info = (node: Tag, view: UiModule) => {
    let found = infos.get(node);
    if (!found) {
      const sheets = sheetsOf.get(view)!;
      infos.set(node, found = { node, view, sheets, styles: elementStyles(node, css, sheets) });
    }
    return found;
  };
  const seen = new Set<string>();
  const fail = (code: "KCSS0026" | "KCSS0027", reason: string, file: string, at: { span: { start: number; end: number } }) => {
    const key = `${code}:${reason}:${file}:${at.span.start}`;
    if (seen.has(key)) return;
    seen.add(key);
    report(code, reason, file, at);
  };
  /** The rule which declares `value`, for the position of a diagnostic. */
  const origin = (from: Info, value: CssValue) =>
    from.styles!.own.find(({ rule }) => Object.values(rule.declarations).includes(value))?.file;
  const failAt = (code: "KCSS0026" | "KCSS0027", reason: string, from: Info, value: CssValue | undefined) => {
    const file = value && origin(from, value);
    if (file) fail(code, reason, file, value!);
    else fail(code, reason, from.node.span.file, { span: from.node.span });
  };

  function scroller(found: Info) {
    const { node, styles } = found;
    if (!styles) return;
    const worlds = styles.worlds.filter(({ declarations }) => displayOf(declarations) !== "none");
    const axes = worlds.map(({ declarations }) => ["x", "y"].filter(axis => declarations[`overflow-${axis}`]?.css === "auto").join(""));
    const at = axes.findIndex(value => value !== "");
    if (at < 0) return;
    const axis = axes[at];
    const cause = worlds[at].declarations[`overflow-${axis[0]}`];
    const element = node.tag ? `<${node.tag}>` : node.name;
    if (node.name !== "Box" && node.name !== "Scroll" || !node.tag) {
      const advice = node.name === "FocusGroup"
        ? 'make the row a <VirtualList direction="horizontal"> and keep the FocusGroup as an empty declaration next to it; ' +
          'recipe "Rows of focusable cards" in docs/guide/reference/lists.md'
        : `put overflow-${axis[0]}: auto on a <div> around it`;
      failAt("KCSS0026", `${element} cannot scroll: ${advice}`, found, cause);
    } else if (axes.includes("xy")) {
      failAt("KCSS0026", "an element scrolls along one axis: keep overflow-x: auto or overflow-y: auto", found,
        worlds[axes.indexOf("xy")].declarations["overflow-y"]);
    } else if (axes.some(value => value !== axis)) {
      failAt("KCSS0026", "scrolling cannot depend on a condition: declare the same overflow-x or overflow-y in the class " +
        "which the element always has", found, cause);
    } else if (worlds.some(({ declarations }) => declarations.overflow)) {
      failAt("KCSS0026", `overflow together with overflow-${axis}: auto: remove overflow`, found,
        worlds.find(({ declarations }) => declarations.overflow)!.declarations.overflow);
    } else if (node.name === "Box") {
      node.name = "Scroll";
      node.attributes.direction = { kind: "value", expression: { kind: "stringLiteral", type: { kind: "string" },
        value: axis === "x" ? "horizontal" : "vertical", span: node.span } };
      renamed(node.span.file, node.span.start);
    }
  }

  let slots = 0;
  const slotOf = (node: Tag, view: UiModule, outer: Slot | undefined): Slot => ({ id: ++slots, nodes: node.children, view, outer,
    call: outer?.call ?? { component: node.name, file: node.span.file, span: node.span } });

  /** The elements and texts which end up as direct children of an element with these nodes. */
  function childrenOf(nodes: UiNode[], view: UiModule, slot: Slot | undefined, viaComponent = false,
    call?: Call, visited: ReadonlySet<string> = new Set<string>()): Tree {
    const of = (node: UiNode): Tree => {
      const more = (list: UiNode[]) => childrenOf(list, view, slot, viaComponent, call, visited);
      if (node.kind === "fragment") return more(node.children);
      if (node.kind === "conditional") return { alt: [of(node.yes), of(node.no)] };
      if (node.kind === "callback") return of(node.body);
      if (node.kind === "slot") {
        // A slot inside the content of a slot is the slot of the caller.
        return slot ? childrenOf(slot.nodes, slot.view, slot.outer, false, slot.call, visited) : nothing;
      }
      if (node.kind === "value") {
        const type = node.expression.type.kind === "nullable" ? node.expression.type.inner : node.expression.type;
        if (type.kind !== "string" && type.kind !== "number" && node.expression.kind !== "stringLiteral") return nothing;
        // Only a literal is sure to draw a line: a browser collapses margins around an empty string.
        const sure = node.expression.kind === "stringLiteral" && node.expression.value !== "";
        return { leaf: { info: undefined, viaComponent, span: node.span, call }, empty: !sure };
      }
      if (node.category === "primitive") {
        const leaf = { info: info(node, view), viaComponent, span: node.span, call };
        return { leaf, empty: false };
      }
      if (node.category === "flow") {
        const fallback = node.attributes.fallback;
        const other = fallback?.kind === "node" ? of(fallback.node) : nothing;
        if (node.name === "For") return { alt: [{ repeat: more(node.children) }, other] };
        if (node.name === "Switch") {
          const matches = node.children.flatMap(function cases(child): UiNode[] {
            return child.kind === "fragment" ? child.children.flatMap(cases) : [child];
          });
          return { alt: [...matches.map(of), other] };
        }
        return { alt: [more(node.children), other] };
      }
      const key = `${node.componentFile}::${node.name}`;
      const found = components.get(key);
      return found && !visited.has(key)
        ? childrenOf([found.body], found.view, slotOf(node, view, slot), true, call, new Set([...visited, key])) : nothing;
    };
    return { seq: nodes.map(of) };
  }

  /** Where an element is placed: in a block container it does not shrink. */
  const placed = new Map<Tag, { block?: boolean; other?: Call }>();
  const place = (node: Tag) => {
    let found = placed.get(node);
    if (!found) placed.set(node, found = {});
    return found;
  };
  const unsized = (info: Info) => ["Button", "Image", "Input", "Svg"].includes(info.node.name) &&
    !(info.styles?.worlds.every(({ declarations }) => declarations.width) ?? false);

  /** `at` the element or, for what a slot put there, at the call. */
  const complain = (code: "KCSS0026" | "KCSS0027", reason: string, parent: Info, child: Child, value?: CssValue,
    other?: Child) => {
    const call = child.call ?? other?.call;
    if (call) fail(code, `${reason} (in the children of <${call.component}>)`, call.file, call);
    else if (child.info && value) failAt(code, reason, child.info, value);
    else fail(code, reason, parent.node.span.file, { span: child.span });
  };

  function layout(parent: Info, flexItem: boolean, slot: Slot | undefined) {
    const { node, styles, view } = parent;
    const container = containerKinds.has(node.name);
    // A button of text alone is one label; with anything else it lays its children out.
    const button = node.name === "Button" && !node.children.every(function text(child): boolean {
      return child.kind === "value" || child.kind === "conditional" && text(child.yes) && text(child.no) ||
        child.kind === "fragment" && child.children.every(text);
    });
    if (!container && !button) return;
    const tree = childrenOf(node.children, view, slot);
    const worlds = styles?.worlds ?? [{ declarations: {} as Styles["worlds"][number]["declarations"] }];
    const shown = worlds.filter(({ declarations }) => displayOf(declarations) !== "none");
    const blocks = container ? shown.filter(({ declarations }) => (displayOf(declarations) ?? "block") === "block") : [];
    const element = `<${node.tag}>`;
    const inFlow = (child: Child, pick: "some" | "every") => {
      const own = child.info?.styles?.worlds;
      if (child.info?.node.name === "Overlay") return false;
      return !own?.length || own[pick](({ declarations }) =>
        declarations.position?.css !== "absolute" && displayOf(declarations) !== "none");
    };
    const flowing = (part: Tree): Tree => "leaf" in part
      ? !inFlow(part.leaf, "some") ? nothing : { leaf: part.leaf, empty: part.empty || !inFlow(part.leaf, "every") }
      : "seq" in part ? { seq: part.seq.map(flowing) } : "alt" in part ? { alt: part.alt.map(flowing) }
        : { repeat: flowing(part.repeat) };
    const order = orderOf(flowing(tree));

    if (blocks.length < shown.length || !container) {
      for (const child of orderOf(tree).all) if (child.info && child.call) place(child.info.node).other = child.call;
    }
    if (!blocks.length) {
      // A browser makes one item of neighbouring texts, Kiln one of each.
      for (const [first, second] of order.pairs) if (!first.info && !second.info) {
        complain("KCSS0027", `two texts next to each other in ${element} are one text in a browser: wrap them in one <span>`,
          parent, second, undefined, first);
      }
      return;
    }
    for (const { declarations } of blocks) for (const property of flexOnly) {
      if (declarations[property]) {
        failAt("KCSS0027", `${property} does nothing on a block container: add display: flex to ${element}`,
          parent, declarations[property]);
      }
    }
    const always = blocks.length === shown.length;
    const inline = (child: Child) => {
      if (!child.info) return true;
      const tag = child.info.node.tag;
      const displays = child.info.styles?.worlds.map(({ declarations }) => displayOf(declarations)) ?? [undefined];
      return displays.some(display => display === "inline-flex" || display === "inline-block" ||
        display === undefined && tag !== undefined && inlineKinds.has(tag));
    };
    /** Inline content which may get an inline neighbour, mapped to that neighbour. */
    const joined = new Map<Child, Child>();
    for (const [first, second] of order.pairs) if (inline(first) && inline(second)) {
      joined.set(first, second);
      joined.set(second, first);
    }
    const hint = `give ${element} display: flex (with flex-direction: column for a column), or the child display: block`;
    for (const child of order.all) {
      const own = child.info;
      const beside = joined.get(child);
      const at = (code: "KCSS0026" | "KCSS0027", reason: string, value?: CssValue, other?: Child) =>
        complain(code, reason, parent, child, value, other);
      if (!own) {
        if (beside) {
          at("KCSS0027", `text next to inline content in a block container: a browser puts them on one line. Wrap the text ` +
            `in a <span> and give ${element} display: flex`, undefined, beside);
        }
        continue;
      }
      const name = `<${own.node.tag ?? own.node.name}>`;
      const declared = own.styles?.worlds.flatMap(world => Object.entries(world.declarations)) ?? [];
      for (const [property, value] of declared) {
        if (itemOnly.includes(property)) at("KCSS0027", `${property} of ${name} does nothing in a block container: add display: flex to ${element}`, value);
      }
      for (const { declarations } of own.styles?.worlds ?? []) {
        const sides = [declarations["margin-left"], declarations["margin-right"]];
        const auto = sides.find(value => value?.css === "auto");
        if (auto && !declarations.width) at("KCSS0027", `margin auto without width of ${name}: add a width or display: flex to ${element}`, auto);
        const vertical = [declarations["margin-top"], declarations["margin-bottom"]].find(value => value?.css === "auto");
        if (vertical) at("KCSS0027", `vertical margin auto of ${name} is zero in a block container: add display: flex to ${element}`, vertical);
      }
      if (inline(child)) {
        const span = own.node.tag === "span" && !declared.some(([property]) => property === "display");
        const box = declared.find(([property]) => boxProperty.test(property));
        if (!span) at("KCSS0027", `${name} is inline in a block container: ${hint}`);
        else if (beside) at("KCSS0027", `several inline elements in a block container flow in one line in a browser: ${hint}`, undefined, beside);
        else if (box) at("KCSS0027", `${box[0]} of the inline ${name} differs from a block: ${hint}`, box[1]);
      }
      if (unsized(own) && (child.viaComponent || !always)) {
        at("KCSS0027", `${name} without width is as wide as its content in a block container, ` +
          `${child.viaComponent ? "which a component root cannot say for every place of the component" : "which cannot depend on a condition"}` +
          `: give ${element} display: flex`);
      } else if (always && !child.viaComponent) place(own.node).block = true;
    }
    collapsing(parent, order, flexItem);
  }

  /** Adjacent vertical margins collapse in a block container, and nothing in Kiln collapses them. */
  function collapsing(parent: Info, order: Order, flexItem: boolean) {
    const margin = (child: Child, side: "top" | "bottom") => child.info?.styles?.worlds
      .map(({ declarations }) => declarations[`margin-${side}`]).find(given);
    const report = (child: Child, value: CssValue, reason: string, other?: Child) =>
      complain("KCSS0027", `margins would collapse: ${reason}. Use padding, gap or display: flex`, parent, child, value, other);
    for (const [first, second] of order.pairs) {
      const bottom = margin(first, "bottom"), top = margin(second, "top");
      if (!bottom || !top) continue;
      report(first, bottom, first === second ? "the margins of repeated blocks"
        : "the bottom margin of a block and the top margin of the next one", second);
    }
    if (flexItem || parent.node.name !== "Box") return;
    const worlds = (parent.styles?.worlds ?? []).filter(({ declarations }) => displayOf(declarations) !== "none");
    // In every variant: a condition may take the padding away and leave the margin.
    const holds = (side: "top" | "bottom") => worlds.length > 0 && worlds.every(({ declarations }) =>
      given(declarations[`padding-${side}`]) || given(declarations[`border-${side}-width`]) ||
      declarations.overflow?.css === "hidden" || declarations.position?.css === "absolute");
    for (const [side, edge] of [["top", order.first], ["bottom", order.last]] as const) {
      if (holds(side)) continue;
      for (const child of edge) {
        const value = margin(child, side);
        if (value) report(child, value, `the ${side} margin of the ${side === "top" ? "first" : "last"} child moves out of <${parent.node.tag}>`);
      }
    }
  }

  /** A text tag is one `BasicText` on Android: whatever is not text there is lost. */
  function textOnly(owner: Tag, nodes: UiNode[]) {
    for (const child of nodes) {
      if (child.kind === "fragment") textOnly(owner, child.children);
      else if (child.kind === "conditional") textOnly(owner, [child.yes, child.no]);
      else if (child.kind !== "value") {
        const what = child.kind === "slot" ? "{props.children}" : child.kind === "tag" ? `<${child.tag ?? child.name}>` : "a function";
        fail("KCSS0027", `${what} inside <${owner.tag}> is lost on Android: a text tag holds only text. ` +
          `Put the parts next to each other in a <div> with display: flex`, child.span.file ?? owner.span.file, child);
      }
    }
  }

  /**
   * The CSS of a `<stop>`: its colour and opacity, over the attributes, as in a browser. A gradient has
   * no states of its own, so only a plain `.class` rule can style a stop: a theme and `currentColor`
   * change its colour.
   */
  function stopStyles(spec: UiSvgSpec, sheets: CssModule[]) {
    for (const stop of spec.gradients?.flatMap(gradient => gradient.stops) ?? []) {
      if (!stop.classes) continue;
      const names = stop.classes.flatMap(({ module, name }) =>
        sheets.filter(sheet => sheet.file === module).flatMap(sheet => sheet.classes[name] ?? []));
      let bad: { file: string; value: { span: { start: number; end: number } }; reason: string } | undefined;
      for (const sheet of sheets) for (const rule of sheet.rules) {
        for (const selector of rule.selectors) {
          if (!names.includes(selector.scoped)) continue;
          if (selector.state !== "base" || selector.ancestor || selector.pseudoElement || rule.media.length || rule.phase !== "normal") {
            bad ??= { file: sheet.file, value: rule, reason: "a <stop> takes a plain .class rule only: a theme (var()) or currentColor changes its colour" };
          }
          const other = Object.entries(rule.declarations).find(([property]) => !stopProperties.has(property));
          if (other) bad ??= { file: sheet.file, value: other[1], reason: `<stop> takes stop-color and stop-opacity only, not ${other[0]}` };
        }
      }
      if (bad) {
        fail("KCSS0027", bad.reason, bad.file, bad.value);
        continue;
      }
      const computed = cascade({ version: css.version, statePriority: css.statePriority, modules: sheets }, { classes: names });
      const value = (property: string) => {
        const text = computed[property]?.css;
        return text === "initial" || text === "unset" ? undefined : text;
      };
      const color = value("stop-color");
      if (computed["stop-color"]) stop.color = color === undefined ? "#000000" : color.toLowerCase() === "currentcolor" ? "currentColor" : color;
      if (computed["stop-opacity"]) stop.opacity = Math.max(0, Math.min(1, Number(value("stop-opacity") ?? 1)));
    }
  }

  /** Every element once, wherever it is written: what it is does not depend on its place. */
  const called = new Set<string>();
  function each(node: UiNode, view: UiModule) {
    if (node.kind === "fragment") node.children.forEach(child => each(child, view));
    else if (node.kind === "conditional") [node.yes, node.no].forEach(child => each(child, view));
    else if (node.kind === "callback") each(node.body, view);
    else if (node.kind === "tag") {
      if (node.category === "primitive") {
        const own = info(node, view);
        scroller(own);
        if (own.node.name === "Text") textOnly(node, node.children);
        const stopOnly = own.styles?.worlds.flatMap(world => Object.entries(world.declarations))
          .find(([property]) => stopProperties.has(property));
        if (stopOnly) failAt("KCSS0027", `${stopOnly[0]} applies to <stop> of an <svg> gradient only`, own, stopOnly[1]);
        if (own.node.name === "Svg") {
          const spec = own.node.attributes.__svg;
          if (spec?.kind === "svg") stopStyles(spec.spec, own.sheets);
          const inlineStyle = node.attributes.style?.kind === "style" ? node.attributes.style.style : undefined;
          const visible = (own.styles?.worlds ?? [{ declarations: {} as Styles["worlds"][number]["declarations"] }])
            .filter(({ declarations }) => displayOf(declarations) !== "none");
          const hasW = Boolean(inlineStyle?.width) || visible.every(({ declarations }) => Boolean(declarations.width));
          const hasH = Boolean(inlineStyle?.height) || visible.every(({ declarations }) => Boolean(declarations.height));
          if (!hasW || !hasH) {
            fail("KCSS0027", "<svg> requires width and height in CSS", node.span.file, { span: node.span });
          }
        }
      } else if (node.category === "component") called.add(`${node.componentFile}::${node.name}`);
      node.children.forEach(child => each(child, view));
      for (const value of Object.values(node.attributes)) if (value.kind === "node") each(value.node, view);
    }
  }

  /** What a `<dialog>` is inside of, through components: it decides where Android can put it. */
  interface Above {
    /** The nearest positioned element, unless it is a dialog which fills the screen. */
    anchor?: { frame: number; element: Tag };
    /** What is here was given as `children`: the element around it is of another component. */
    passed?: boolean;
    /** The element around this changes its `flex-direction` between states of its style. */
    turns?: boolean;
    /** An element which cuts what it holds. */
    clip?: boolean;
    parent?: Tag;
  }
  function under(own: Info, above: Above, frame: number): Above {
    const worlds = own.styles?.worlds.map(world => world.declarations) ?? [];
    const dialog = own.node.name === "Overlay" && Boolean(own.node.attributes.modal);
    if (dialog && !above.anchor && above.clip) {
      fail("KCSS0027", "<dialog> inside a scrolling or clipping element is cut by it on Android, and not in a browser: " +
        "write the <dialog> outside that element", own.node.span.file, own.node);
    } else if (dialog && above.anchor && (above.anchor.frame !== frame || above.anchor.element !== above.parent)) {
      fail("KCSS0027", "<dialog> inside a positioned element is placed by it in a browser, on Android only as its own " +
        "child in the same component: write the <dialog> directly inside that element, or outside it",
        own.node.span.file, own.node);
    }
    const positioned = worlds.some(declarations => /^(relative|absolute)$/.test(declarations.position?.css ?? ""));
    const screen = dialog && worlds.every(declarations =>
      ["top", "right", "bottom", "left"].every(side => /^0(px)?$/.test(declarations[side]?.css ?? "")) &&
      !declarations.width && !declarations.height);
    const clip = own.node.name === "VirtualList" || worlds.some(declarations =>
      ["x", "y"].some(axis => /^(auto|hidden|scroll)$/.test(declarations[`overflow-${axis}`]?.css ?? "")) ||
      declarations.overflow?.css === "hidden");
    return {
      anchor: positioned ? screen ? undefined : { frame, element: own.node } : above.anchor,
      parent: own.node,
      turns: new Set(worlds.map(declarations => /^column/.test(declarations["flex-direction"]?.css ?? ""))).size > 1,
      // Inside a dialog only what is between it and the next one matters: it is a layer of its own.
      clip: dialog ? clip : above.clip || clip,
    };
  }

  /** The layout of every element in every place: a component is read with the children of each call. */
  const visited = new Map<Tag, Set<string>>();
  const walked = new Set<string>();
  function walk(node: UiNode, view: UiModule, flexItem: boolean, slot: Slot | undefined, stack: ReadonlySet<string>,
    above: Above = {}) {
    const next = (child: UiNode, flex = flexItem, within = above) => walk(child, view, flex, slot, stack, within);
    if (node.kind === "fragment") node.children.forEach(child => next(child));
    else if (node.kind === "conditional") [node.yes, node.no].forEach(child => next(child));
    else if (node.kind === "callback") next(node.body);
    else if (node.kind === "slot") {
      // KILN-47: put there with no element of the component around, it is laid out as written at the call.
      if (slot) {
        const passed = above.passed || !slot.around || above.parent !== slot.around;
        for (const child of slot.nodes) walk(child, slot.view, flexItem, slot.outer, stack, { ...above, passed });
      }
    } else if (node.kind === "tag") {
      if (node.category === "component") {
        const key = `${node.componentFile}::${node.name}`;
        const found = components.get(key);
        if (found && !stack.has(key)) {
          walked.add(key);
          walk(found.body, found.view, flexItem, { ...slotOf(node, view, slot), around: above.parent },
            new Set([...stack, key]), above);
        }
      } else if (node.category === "flow") node.children.forEach(child => next(child));
      else {
        const place = `${above.passed}:${above.turns}:${slot?.id ?? 0}:${flexItem}:${above.anchor?.frame}:${above.anchor?.element.span.start}:${above.parent?.span.start}:${above.clip}`;
        const places = visited.get(node) ?? new Set<string>();
        if (places.has(place)) return;
        visited.set(node, places.add(place));
        const own = info(node, view);
        if (above.passed && node.name !== "Overlay" &&
            own.styles?.worlds.some(({ declarations }) => declarations.position?.css === "absolute")) {
          fail("KCSS0027", "`position: absolute` on what is passed as `children` is placed by the element around " +
            "`{props.children}` in a browser, on Android it is not: put it in an element with `position: relative` " +
            "and pass that one", node.span.file, node);
        }
        if (above.passed && above.turns && own.styles?.worlds.some(({ declarations }) =>
            ["width", "height", "min-width", "min-height", "max-width", "max-height", "flex-basis"]
              .some(property => declarations[property]?.css.includes("%")))) {
          fail("KCSS0027", "a percentage size on what is passed as `children` is lost on Android when the element " +
            "around `{props.children}` changes its `flex-direction`: pass an element which holds it", node.span.file, node);
        }
        const within = under(own, above, slot?.id ?? 0);
        layout(own, flexItem, slot);
        const flex = node.name === "FocusGroup" || node.name === "VirtualList" ||
          Boolean(own.styles?.worlds.every(({ declarations }) => /flex$/.test(displayOf(declarations) ?? "")));
        node.children.forEach(child => next(child, flex, within));
      }
      for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, view, false, slot, stack, above);
    }
  }

  // Scrollers first: the layout of a parent asks what its children are.
  for (const view of views) for (const component of view.components) each(component.body, view);
  const start = (uncalled: boolean) => {
    for (const view of views) for (const component of view.components) {
      const key = `${view.file}::${component.name}`;
      if (uncalled ? !called.has(key) : !walked.has(key)) {
        walked.add(key);
        walk(component.body, view, false, undefined, new Set([key]));
      }
    }
  };
  start(true);
  // Components which only call each other.
  start(false);
  for (const [node, { block, other }] of placed) {
    if (!block) continue;
    if (!other) node.inBlock = true;
    else if (unsized(infos.get(node)!)) {
      fail("KCSS0027", `<${node.tag}> without width lands both in a block container and in another one through ` +
        `<${other.component}>: give it a width`, other.file, other);
    }
  }
}
