export const irVersion = 1;

/**
 * Kinds of elements inside the compiler. An author writes HTML tags (`htmlTags`) and the two
 * primitives which HTML has no tag for (`primitives`); the emitters see only the kind.
 */
export const elementKinds = [
  "Box", "Text", "Image", "Svg", "Button", "Input", "Scroll", "VirtualList", "Overlay", "FocusGroup",
] as const;

/** Primitives which are imported from `@plasma-media/kiln`: HTML has no tag for them. */
export const primitives = ["VirtualList", "FocusGroup"] as const;

/** The allowed HTML tags. `Box` becomes `Scroll` when its CSS scrolls (`overflow-x` or `-y: auto`). */
export const htmlTags: Readonly<Record<string, typeof elementKinds[number]>> = {
  div: "Box", section: "Box", nav: "Box", header: "Box", main: "Box",
  span: "Text", p: "Text", h1: "Text", h2: "Text", h3: "Text", h4: "Text", h5: "Text", h6: "Text",
  img: "Image", svg: "Svg", button: "Button", input: "Input", dialog: "Overlay",
};

/** Static vector tags allowed inside `<svg>`. */
export const svgShapeTags = ["g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"] as const;
/** Tags of a gradient: `<defs><linearGradient><stop /></linearGradient></defs>`. */
export const svgPaintTags = ["defs", "linearGradient", "stop"] as const;

/** Attributes of every tag, then of one tag. `core/api/jsx-runtime.d.ts` types the same lists. */
export const htmlAttributes = ["id", "class", "style", "aria-label", "data-theme", "ref", "children"] as const;
export const tagAttributes: Readonly<Record<string, readonly string[]>> = {
  img: ["src", "alt", "onLoad", "onError"],
  svg: [
    "viewBox", "preserveAspectRatio", "aria-hidden", "role",
    "fill", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
    "opacity", "fill-opacity", "stroke-opacity",
  ],
  button: ["disabled", "onClick", "onContextMenu", "onKeyDown", "onKeyUp", "onFocus", "onBlur"],
  input: ["value", "placeholder", "disabled", "onInput", "onSubmit", "onFocus", "onBlur"],
};

/** Names which were primitives before HTML tags, with what to write instead. */
export const removedPrimitives: Readonly<Record<string, string>> = {
  Box: "<div> (or <section>, <nav>, <header>, <main>)",
  Text: "<span> or <p>; a heading is <h1>…<h6>",
  Image: "<img>",
  Button: "<button>",
  Input: "<input>",
  Scroll: "<div> with overflow-x: auto or overflow-y: auto in its class",
  Overlay: "<dialog> for a modal one, otherwise <div> with position: absolute",
};

/** What to write instead of an attribute which the elements do not have. */
export const attributeHints: Record<string, string> = {
  title: "Hint: a label is aria-label; visible text is a child.",
  heading: "Hint: write <h1>…<h6>.",
  direction: "Hint: write overflow-x: auto or overflow-y: auto in the class.",
  modal: "Hint: a modal layer is <dialog> inside <Show>.",
  open: "Hint: a <dialog> is open while it is rendered; wrap it in <Show>.",
  style: "Hint: styles are CSS module classes.",
  onclick: "Hint: onClick, on <button>.",
  onClick: "Hint: only <button> takes onClick.",
  oncontextmenu: "Hint: onContextMenu, on <button>.",
  onKeyDown: "Hint: only <button> takes onKeyDown.",
  onKeyUp: "Hint: only <button> takes onKeyUp.",
  onContextMenu: "Hint: only <button> takes onContextMenu.",
  // As in the browser, the focus of anything else is never given and its events never fire.
  onFocus: "Hint: only <button> and <input> take focus; put onFocus on the control.",
  onBlur: "Hint: only <button> and <input> take focus; put onBlur on the control.",
};

/** Specifiers of former packages: `KFR0006`. */
export const deprecatedImports: ReadonlySet<string> = new Set([
  "@plasma-media/kiln-primitives",
  "@plasma-media/kiln-primitives/prelude",
  "@kiln/logic",
  "@plasma-media/kiln-runtime-web",
  "@plasma-media/kiln-runtime-web/logic",
]);

export interface Span {
  file: string;
  start: number;
  end: number;
}

export interface JsxNode {
  kind: "primitive" | "component" | "fragment";
  name: string;
  /** The authored HTML tag; `name` is then the kind of the element. */
  tag?: string;
  span: Span;
  attributes: {
    name: string;
    value: string | null;
    span: Span;
    cssClasses?: { module: string; name: string; scoped: string; span: Span }[];
  }[];
  children: JsxNode[];
}

export interface Component {
  name: string;
  span: Span;
  props: { name: string; type: string; optional: boolean }[];
  roots: JsxNode[];
}

export interface Module {
  file: string;
  imports: { specifier: string; file: string | null }[];
  cssModules: string[];
  components: Component[];
}

export interface ProjectIr {
  version: typeof irVersion;
  modules: Module[];
}

export function compareText(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

/** Кодировка идентификаторов сгенерированного кода: не-[A-Za-z0-9] символы экранируются. */
export function safeIdentifier(name: string): string {
  return Array.from(name, char => /^[A-Za-z0-9]$/.test(char)
    ? char : `_${char.codePointAt(0)!.toString(16)}_`).join("");
}

export function countNodes(roots: JsxNode[]): number {
  return roots.reduce((count, node) => count + 1 + countNodes(node.children), 0);
}

export function serialize(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => compareText(a, b)));
    }
    return item;
  }, 2) + "\n";
}

export { isExternalModule, outputName } from "./output-name.ts";
