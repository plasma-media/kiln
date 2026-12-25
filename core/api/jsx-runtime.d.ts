/**
 * Types of the JSX of Kiln, taken by TypeScript through `jsxImportSource: "@plasma-media/kiln"`.
 * Types only: the compiler reads the screens, no JSX factory exists at run time.
 */
import type { Children, Class, Element as KilnElement, ElementRef } from "./index.d.ts";

/** Attributes of every tag. */
export interface Common {
  id?: string;
  class?: Class;
  "aria-label"?: string;
  ref?: (element: ElementRef) => void;
  children?: Children;
}
/** What only the elements which take focus have. */
export interface Focusable {
  onFocus?: () => void;
  onBlur?: () => void;
}
export interface ImgAttributes extends Omit<Common, "children"> {
  src: string;
  alt?: string;
  onLoad?: () => void;
  onError?: () => void;
}
export interface ButtonAttributes extends Common, Focusable {
  disabled?: boolean;
  onClick?: (() => void) | ((signal: AbortSignal) => Promise<void>);
}
export interface InputAttributes extends Omit<Common, "children">, Focusable {
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onInput?: (value: string) => void;
  onSubmit?: (value: string) => void;
}

export namespace JSX {
  interface Element extends KilnElement {}
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicElements {
    div: Common; section: Common; nav: Common; header: Common; main: Common;
    span: Common; p: Common; h1: Common; h2: Common; h3: Common; h4: Common; h5: Common; h6: Common;
    img: ImgAttributes;
    button: ButtonAttributes;
    input: InputAttributes;
    dialog: Common;
  }
}
