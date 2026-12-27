/**
 * Types of the JSX of Kiln, taken by TypeScript through `jsxImportSource: "@plasma-media/kiln"`.
 * Types only: the compiler reads the screens, no JSX factory exists at run time.
 */
import type { Children, Class, Element as KilnElement, ElementRef, KilnKeyEvent } from "./index.d.ts";

/** Inline styles: only dynamic width and height (% or px); put everything else in CSS. */
export interface InlineStyle {
  width?: string;
  height?: string;
}

/** Attributes of every tag. */
export interface Common {
  id?: string | null;
  class?: Class;
  style?: InlineStyle;
  "aria-label"?: string | null;
  /**
   * The theme of this element and everything below it: the name of a `[data-theme="…"]` block.
   * A literal or a union of literals; `undefined` keeps the outer theme.
   */
  "data-theme"?: string | null;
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
  alt?: string | null;
  onLoad?: () => void;
  onError?: () => void;
}
export interface ButtonAttributes extends Common, Focusable {
  disabled?: boolean | null;
  onClick?: (() => void) | ((signal: AbortSignal) => Promise<void>);
  /** The second action: OK held, a long touch, the right button, the menu key, Shift+F10. Synchronous. */
  onContextMenu?: () => void;
  onKeyDown?: (event: KilnKeyEvent) => void;
  onKeyUp?: (event: KilnKeyEvent) => void;
}
export interface InputAttributes extends Omit<Common, "children">, Focusable {
  /**
   * What the field shows. With `onInput` it is shown again after the handler has run, so set it in the
   * handler itself: a text stored later (`setTimeout`, after `await`) is taken back. A rejected or
   * rewritten text ends the word the keyboard is composing.
   */
  value: string;
  placeholder?: string | null;
  disabled?: boolean | null;
  onInput?: (value: string) => void;
  onSubmit?: (value: string) => void;
}

export interface SvgPresentationAttributes {
  fill?: string;
  "fill-rule"?: "nonzero" | "evenodd";
  stroke?: string;
  "stroke-width"?: string | number;
  "stroke-linecap"?: "butt" | "round" | "square";
  "stroke-linejoin"?: "miter" | "round" | "bevel";
  "stroke-miterlimit"?: string | number;
  opacity?: string | number;
  "fill-opacity"?: string | number;
  "stroke-opacity"?: string | number;
}
export interface SvgAttributes extends Common, SvgPresentationAttributes {
  viewBox: string;
  preserveAspectRatio?: "xMidYMid meet";
  "aria-hidden"?: "true" | boolean;
  role?: "img";
}
export interface SvgGAttributes extends SvgPresentationAttributes { children?: Children }
export interface SvgPathAttributes extends SvgPresentationAttributes { d: string }
export interface SvgCircleAttributes extends SvgPresentationAttributes { cx?: string | number; cy?: string | number; r: string | number }
export interface SvgEllipseAttributes extends SvgPresentationAttributes { cx?: string | number; cy?: string | number; rx: string | number; ry: string | number }
export interface SvgRectAttributes extends SvgPresentationAttributes { x?: string | number; y?: string | number; width: string | number; height: string | number; rx?: string | number; ry?: string | number }
export interface SvgLineAttributes extends SvgPresentationAttributes { x1?: string | number; y1?: string | number; x2?: string | number; y2?: string | number }
export interface SvgPointsAttributes extends SvgPresentationAttributes { points: string }

export interface SvgDefsAttributes { children?: Children }
export interface SvgLinearGradientAttributes {
  id?: string;
  x1?: string | number; y1?: string | number; x2?: string | number; y2?: string | number;
  gradientUnits?: "objectBoundingBox" | "userSpaceOnUse";
  spreadMethod?: "pad";
  children?: Children;
}
export interface SvgStopAttributes {
  offset?: string | number;
  "stop-color"?: string;
  "stop-opacity"?: string | number;
  class?: Class;
}

export namespace JSX {
  interface Element extends KilnElement {}
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicElements {
    div: Common; section: Common; nav: Common; header: Common; main: Common;
    span: Common; p: Common; h1: Common; h2: Common; h3: Common; h4: Common; h5: Common; h6: Common;
    img: ImgAttributes;
    svg: SvgAttributes;
    g: SvgGAttributes;
    path: SvgPathAttributes;
    circle: SvgCircleAttributes;
    ellipse: SvgEllipseAttributes;
    rect: SvgRectAttributes;
    line: SvgLineAttributes;
    polyline: SvgPointsAttributes;
    polygon: SvgPointsAttributes;
    defs: SvgDefsAttributes;
    linearGradient: SvgLinearGradientAttributes;
    stop: SvgStopAttributes;
    button: ButtonAttributes;
    input: InputAttributes;
    dialog: Common;
  }
}
