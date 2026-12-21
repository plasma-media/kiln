export interface Element { readonly __kilnElement?: never }
export type Children = Element | string | number | boolean | null | undefined | readonly Children[];
export type Class = string | false | null | undefined | Readonly<Record<string, boolean>> | readonly Class[];
export interface ElementRef { focus(): void }
export interface Common {
  id?: string;
  class?: Class;
  title?: string;
  ref?: (element: ElementRef) => void;
  children?: Children;
  onFocus?: () => void;
  onBlur?: () => void;
}
export function Box(props: Common): Element;
export function Text(props: Common & { heading?: 1 | 2 | 3 | 4 | 5 | 6 }): Element;
export function Image(props: Omit<Common, "children"> & { src: string; alt?: string }): Element;
export function Button(props: Common & { disabled?: boolean; onClick?: (() => void) | ((signal: AbortSignal) => Promise<void>) }): Element;
export function Input(props: Omit<Common, "children"> & {
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onInput?: (value: string) => void;
  onSubmit?: (value: string) => void;
}): Element;
export function Scroll(props: Common & { direction?: "horizontal" | "vertical" }): Element;
export function Overlay(props: Common & { modal?: boolean }): Element;
export function FocusGroup(props: Common): Element;
export type Accessor<T> = () => T;
export type Setter<T> = (value: T | ((previous: T) => T)) => void;
export function createSignal<T>(value: T): [Accessor<T>, Setter<T>];
export function createMemo<T>(compute: () => T): Accessor<T>;
export function untrack<T>(compute: () => T): T;
export function flush(): void;
export function createEffect<T>(compute: () => T, apply: (value: T) => void | (() => void)): void;
export function onCleanup(cleanup: () => void): void;
export function omit<T, K extends keyof T>(props: T, ...keys: K[]): Omit<T, K>;
export function merge<T, U>(defaults: T, props: U): Omit<T, keyof U> & Omit<U, keyof T> &
  { [K in keyof T & keyof U]-?: T[K] | Exclude<U[K], undefined> };
export function Show<T>(props: { when: T; fallback?: Children; keyed: true; children?: Children | ((value: NonNullable<T>) => Children) }): Element;
export function Show<T>(props: { when: T; fallback?: Children; keyed?: false; children?: Children | ((value: Accessor<NonNullable<T>>) => Children) }): Element;
export function Switch(props: { fallback?: Children; children?: Children }): Element;
export function Match<T>(props: { when: T; children?: Children }): Element;
export function For<T>(props: {
  each: readonly T[] | null | undefined | false;
  keyed: (item: T) => string | number;
  fallback?: Children;
  children: (item: Accessor<T>, index: Accessor<number>) => Children;
}): Element;
export function For<T>(props: {
  each: readonly T[] | null | undefined | false;
  keyed: false;
  fallback?: Children;
  children: (item: Accessor<T>, index: number) => Children;
}): Element;
export function For<T>(props: {
  each: readonly T[] | null | undefined | false;
  keyed?: true;
  fallback?: Children;
  children: (item: T, index: Accessor<number>) => Children;
}): Element;
type KilnElement = Element;
declare global {
  namespace JSX {
    interface Element extends KilnElement {}
    interface ElementChildrenAttribute { children: {} }
  }
}
