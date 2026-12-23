/**
 * KILN-26: what an element is depends on its CSS. A `div` whose class scrolls becomes `Scroll`; a `div`
 * without `display` is a block container, and Kiln builds it as a column of full-width children. Where
 * a browser would lay the children out differently, it is an error here.
 */
import type { CssIr, CssModule, CssValue } from "../style/index.ts";
import { elementStyles } from "./index.ts";
import type { UiModule, UiNode } from "./ui.ts";

type Tag = Extract<UiNode, { kind: "tag" }>;
type Styles = NonNullable<ReturnType<typeof elementStyles>>;
export type ElementReport = (code: "KCSS0026" | "KCSS0027", reason: string, file: string,
  value: { span: { start: number; end: number } }) => void;

interface Info { node: Tag; view: UiModule; sheets: CssModule[]; styles: Styles | undefined }
interface Child {
  /** `undefined`: a text value written directly in the parent. */
  info: Info | undefined;
  /** Rendered by `<For>`: it is a sibling of its own copies. */
  repeated: boolean;
  /** The root of a component, which other containers may place too. */
  viaComponent: boolean;
  span: { start: number; end: number };
}

const flexOnly = ["flex-direction", "flex-wrap", "justify-content", "align-items", "align-content", "row-gap", "column-gap"];
const itemOnly = ["flex-grow", "flex-shrink", "flex-basis", "align-self", "order"];
/** What makes a lone `span` in a block container look different from a block. */
const boxProperty = /^(width|height|min-|max-|padding|margin|border|background|font-size|line-height|text-align|transform|translate|scale|rotate|aspect-ratio|box-shadow|outline|overflow)/;
const inlineKinds = new Set(["span", "img", "input"]);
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
      failAt("KCSS0026", `${element} cannot scroll: put overflow-${axis[0]}: auto on a <div> around it`, found, cause);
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

  /** The elements and texts which end up as direct children of an element with these nodes. */
  function childrenOf(nodes: UiNode[], view: UiModule, repeated = false, viaComponent = false,
    visited: ReadonlySet<string> = new Set<string>()): Child[] {
    return nodes.flatMap((node): Child[] => {
      if (node.kind === "fragment") return childrenOf(node.children, view, repeated, viaComponent, visited);
      if (node.kind === "conditional") return childrenOf([node.yes, node.no], view, repeated, viaComponent, visited);
      if (node.kind === "callback") return childrenOf([node.body], view, repeated, viaComponent, visited);
      if (node.kind === "value") {
        const type = node.expression.type.kind === "nullable" ? node.expression.type.inner : node.expression.type;
        return type.kind === "string" || type.kind === "number" || node.expression.kind === "stringLiteral"
          ? [{ info: undefined, repeated, viaComponent, span: node.span }] : [];
      }
      if (node.kind !== "tag") return [];
      if (node.category === "primitive") return [{ info: info(node, view), repeated, viaComponent, span: node.span }];
      if (node.category === "flow") {
        const fallback = Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : []);
        return childrenOf([...node.children, ...fallback], view, repeated || node.name === "For", viaComponent, visited);
      }
      const key = `${node.componentFile}::${node.name}`;
      const found = components.get(key);
      return found && !visited.has(key)
        ? childrenOf([found.body], found.view, repeated, true, new Set([...visited, key])) : [];
    });
  }

  function layout(parent: Info, flexItem: boolean) {
    const { node, styles, view } = parent;
    const list = childrenOf(node.children, view);
    const worlds = styles?.worlds ?? [{ declarations: {} as Styles["worlds"][number]["declarations"] }];
    const shown = worlds.filter(({ declarations }) => displayOf(declarations) !== "none");
    const blocks = shown.filter(({ declarations }) => (displayOf(declarations) ?? "block") === "block");
    if (!containerKinds.has(node.name) || !blocks.length) return;
    const element = `<${node.tag}>`;
    for (const { declarations } of blocks) for (const property of flexOnly) {
      if (declarations[property]) {
        failAt("KCSS0027", `${property} does nothing on a block container: add display: flex to ${element}`,
          parent, declarations[property]);
      }
    }
    const always = blocks.length === shown.length;
    const flow = list.filter(child => {
      const own = child.info?.styles?.worlds;
      return !own || !own.every(({ declarations }) =>
        declarations.position?.css === "absolute" || displayOf(declarations) === "none") && child.info!.node.name !== "Overlay";
    });
    const inline = (child: Child) => {
      if (!child.info) return true;
      const tag = child.info.node.tag;
      const displays = child.info.styles?.worlds.map(({ declarations }) => displayOf(declarations)) ?? [undefined];
      return displays.some(display => display === "inline-flex" || display === "inline-block" ||
        display === undefined && tag !== undefined && inlineKinds.has(tag));
    };
    const several = flow.length > 1 || flow.some(child => child.repeated);
    const hint = `give ${element} display: flex (with flex-direction: column for a column), or the child display: block`;
    for (const child of flow) {
      const own = child.info;
      const at = (code: "KCSS0026" | "KCSS0027", reason: string, value?: CssValue) => own && value
        ? failAt(code, reason, own, value) : fail(code, reason, node.span.file, { span: child.span });
      if (!own) {
        if (several && flow.some(other => other !== child && inline(other) || other === child && child.repeated)) {
          at("KCSS0027", `text next to inline content in a block container: a browser puts them on one line. Wrap the text ` +
            `in a <span> and give ${element} display: flex`);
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
        else if (several) at("KCSS0027", `several inline elements in a block container flow in one line in a browser: ${hint}`);
        else if (box) at("KCSS0027", `${box[0]} of the inline ${name} differs from a block: ${hint}`, box[1]);
      }
      const kind = own.node.name;
      const sized = own.styles?.worlds.every(({ declarations }) => declarations.width) ?? false;
      if ((kind === "Button" || kind === "Image" || kind === "Input") && !sized && (child.viaComponent || !always)) {
        at("KCSS0027", `${name} without width is as wide as its content in a block container, ` +
          `${child.viaComponent ? "which a component root cannot say for every place of the component" : "which cannot depend on a condition"}` +
          `: give ${element} display: flex`);
      } else if (always && !child.viaComponent) own.node.inBlock = true;
    }
    collapsing(parent, flow, flexItem);
  }

  /** Adjacent vertical margins collapse in a block container, and nothing in Kiln collapses them. */
  function collapsing(parent: Info, flow: Child[], flexItem: boolean) {
    const margin = (child: Child, side: "top" | "bottom") => child.info?.styles?.worlds
      .map(({ declarations }) => declarations[`margin-${side}`]).find(given);
    const report = (child: Child, value: CssValue, reason: string) =>
      failAt("KCSS0027", `margins would collapse: ${reason}. Use padding, gap or display: flex`, child.info!, value);
    flow.forEach((child, index) => {
      const top = margin(child, "top"), bottom = margin(child, "bottom");
      const next = flow[index + 1];
      if (bottom && next && margin(next, "top")) report(child, bottom, "the bottom margin of a block and the top margin of the next one");
      if (child.repeated && top && bottom) report(child, bottom, "the margins of repeated blocks");
    });
    if (flexItem) return;
    const worlds = parent.styles?.worlds ?? [];
    const holds = (side: "top" | "bottom") => worlds.some(({ declarations }) =>
      given(declarations[`padding-${side}`]) || given(declarations[`border-${side}-width`]) ||
      declarations.overflow?.css === "hidden" || declarations.position?.css === "absolute") ||
      parent.node.name !== "Box";
    for (const [side, child] of [["top", flow[0]], ["bottom", flow.at(-1)]] as const) {
      const value = child && margin(child, side);
      if (value && !holds(side)) {
        report(child, value, `the ${side} margin of the ${side === "top" ? "first" : "last"} child moves out of <${parent.node.tag}>`);
      }
    }
  }

  const visited = new Set<Tag>();
  function walk(node: UiNode, view: UiModule, flexItem: boolean) {
    if (node.kind === "fragment") node.children.forEach(child => walk(child, view, flexItem));
    else if (node.kind === "conditional") [node.yes, node.no].forEach(child => walk(child, view, flexItem));
    else if (node.kind === "callback") walk(node.body, view, flexItem);
    else if (node.kind === "tag") {
      if (node.category === "primitive" && !visited.has(node)) {
        visited.add(node);
        const own = info(node, view);
        scroller(own);
        layout(own, flexItem);
        const flex = node.name === "FocusGroup" || node.name === "VirtualList" ||
          Boolean(own.styles?.worlds.every(({ declarations }) => /flex$/.test(displayOf(declarations) ?? "")));
        node.children.forEach(child => walk(child, view, flex));
      } else if (node.category !== "primitive") node.children.forEach(child => walk(child, view, flexItem));
      for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, view, false);
    }
  }
  // Scrollers first: the layout of a parent asks what its children are.
  for (const view of views) for (const component of view.components) walk(component.body, view, false);
}

