export const irVersion = 1;

export const primitives = [
  "Box", "Text", "Image", "Button", "Input", "Scroll", "VirtualList", "Overlay", "FocusGroup",
] as const;

export interface Span {
  file: string;
  start: number;
  end: number;
}

export interface JsxNode {
  kind: "primitive" | "component" | "fragment";
  name: string;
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
