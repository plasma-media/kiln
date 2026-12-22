export interface Element { readonly __kilnElement?: never }
export type Children = Element | string | number | boolean | null | undefined | readonly Children[];
export type Class = string | Readonly<Record<string, boolean>> | readonly Class[];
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
export function Image(props: Omit<Common, "children"> & {
  src: string;
  alt?: string;
  onLoad?: () => void;
  onError?: () => void;
}): Element;
export function Button(props: Common & { disabled?: boolean; onClick?: (() => void) | ((signal: AbortSignal) => Promise<void>) }): Element;
export function Input(props: Omit<Common, "children"> & {
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onInput?: (value: string) => void;
  onSubmit?: (value: string) => void;
}): Element;
export function Scroll(props: Common & { direction?: "horizontal" | "vertical" }): Element;
export function VirtualList<T>(props: {
  id?: string;
  class?: Class;
  items: readonly T[] | null | undefined;
  keyed: (item: T) => string | number;
  contentType?: (item: T) => string;
  direction?: "horizontal" | "vertical";
  itemSize?: number;
  estimatedItemSize?: number;
  overscan?: number;
  prefetch?: number;
  anchorKey?: string | number;
  onAnchorChange?: (key: string, offset: number) => void;
  onReachEnd?: () => void;
  onVisibleKeys?: (keys: readonly string[]) => void;
  fallback?: Children;
  children: (item: Accessor<T>, index: Accessor<number>) => Children;
}): Element;
export function Overlay(props: Common & { modal?: boolean }): Element;
export function FocusGroup(props: Common & {
  kind?: "shelf" | "grid" | "rail" | "modal" | "anchor" | "spatial";
  targets?: readonly string[];
  left?: string;
  right?: string;
  up?: string;
  down?: string;
  entry?: string;
  initialFocus?: string;
  listId?: string;
  outerListId?: string;
  outerKey?: string;
}): Element;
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
  each: readonly T[] | null | undefined;
  keyed: (item: T) => string | number;
  fallback?: Children;
  children: (item: Accessor<T>, index: Accessor<number>) => Children;
}): Element;
export function For<T>(props: {
  each: readonly T[] | null | undefined;
  keyed: false;
  fallback?: Children;
  children: (item: Accessor<T>, index: number) => Children;
}): Element;
export function For<T>(props: {
  each: readonly T[] | null | undefined;
  keyed?: true;
  fallback?: Children;
  children: (item: T, index: Accessor<number>) => Children;
}): Element;
export function Loading(props: {
  when?: boolean;
  keepPrevious?: boolean;
  fallback?: Children;
  children?: Children;
}): Element;
export function Errored(props: {
  error?: string | null;
  onReset?: () => void;
  fallback: Children | ((error: string, reset: () => void) => Children);
  children?: Children;
}): Element;
export interface UiQueryOptions<T> {
  queryKey: readonly (string | number | boolean | null)[];
  queryFn: () => Promise<T>;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  retry?: number;
  retryDelay?: number;
}
export interface UiQueryResult<T> {
  readonly status: string;
  readonly data: T | null;
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  refetch(): void;
}
export interface UiInfiniteQueryOptions<T, P> {
  queryKey: readonly (string | number | boolean | null)[];
  initialPageParam: P;
  queryFn: (pageParam: P) => Promise<T>;
  getNextPageParam: (lastPage: T, allPages: readonly T[], lastPageParam: P, allPageParams: readonly P[]) => P | null;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  retry?: number;
  retryDelay?: number;
}
export interface UiInfiniteQueryResult<T, P> {
  readonly status: string;
  readonly pages: readonly T[];
  readonly pageParams: readonly P[];
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  readonly isFetchingNextPage: boolean;
  readonly hasNextPage: boolean;
  fetchNextPage(): void;
  refetch(): void;
}
export function useQuery<T>(options: UiQueryOptions<T>): Accessor<UiQueryResult<T>>;
export function useInfiniteQuery<T, P>(options: UiInfiniteQueryOptions<T, P>): Accessor<UiInfiniteQueryResult<T, P>>;
export interface Translator {
  t(key: string, args?: Readonly<Record<string, string | number>>): string;
}
export function useTranslation(namespace: string): Translator;
export interface RouteContextHandle {
  readonly scrollAnchor: Accessor<string | null>;
  readonly focusKey: Accessor<string | null>;
  save(scrollAnchor: string | null, focusKey: string | null): void;
}
export interface RouteDestinationInput {
  to: string;
  params?: Readonly<Record<string, string>>;
  search?: Readonly<Record<string, string | number | boolean>>;
  replace?: boolean;
}
export type RouteNavigateFn = (destination: RouteDestinationInput) => void;
export function useNavigate(): RouteNavigateFn;
export function useGoBack(): () => void;
export function useBackHandler(handler: () => boolean, depth?: number): void;
export function useRouteParams(): Accessor<Readonly<Record<string, string>>>;
export function useRouteContext(): RouteContextHandle;
export function logFrame(tag: string, message: string): void;
type KilnElement = Element;
declare global {
  namespace JSX {
    interface Element extends KilnElement {}
    interface ElementChildrenAttribute { children: {} }
  }
}
