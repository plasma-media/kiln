/// <reference path="./css.d.ts" />

// === UI Primitives & Control Flow ===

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

// === Signals & Effects ===

export type Accessor<T> = () => T;
export type Setter<T> = (value: T | ((previous: T) => T)) => void;
export function createSignal<T>(value: T): [Accessor<T>, Setter<T>];
/** A context of Solid 2.0: the context itself is its provider, `<Ctx value={…}>`. */
export interface Context<T> {
  (props: { value: T; children?: Children }): Element;
  readonly defaultValue: T | undefined;
}
export function createContext<T>(defaultValue?: T): Context<T>;
export function useContext<T>(context: Context<T>): T;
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

// === UI Queries, Translations, Routes, Diagnostics ===

export interface UiQueryOptions<T> {
  queryKey: readonly KilnQueryKeyPart[];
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
  queryKey: readonly KilnQueryKeyPart[];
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
/** The client which `useQuery` and `useInfiniteQuery` use: one for the application unless the host gives its own. */
export function useQueryClient(): QueryClient;
export function useQuery<T>(options: UiQueryOptions<T>): Accessor<UiQueryResult<T>>;
export function useInfiniteQuery<T, P>(options: UiInfiniteQueryOptions<T, P>): Accessor<UiInfiniteQueryResult<T, P>>;

export interface Translator {
  t(key: string, args?: Readonly<Record<string, string | number>>): string;
}
export function useTranslation(namespace: string): Translator;

export interface FileRouteConfig {
  component: unknown;
  search?: Readonly<Record<string, "string" | "string?" | "number" | "number?" | "boolean" | "boolean?">>;
  history?: boolean;
}
export interface FileRoute {
  readonly __kilnRoute?: never;
}
export function createFileRoute(path: string): (config: FileRouteConfig) => FileRoute;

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

// === Platform & Window ===

/** Names of the build platforms. Every target adds its own names; core declares none. */
export interface PlatformRegistry {}
export type Platform = keyof PlatformRegistry;
/** The platform of this build: a constant, branches for other platforms are removed. */
export function usePlatform(): Platform;
export function useTvMode(): Accessor<boolean>;
export type WindowClass = "compact" | "medium" | "expanded";
/** By window width in dp / CSS px: below 600, 600 to 839, from 840. */
export function useWindowClass(): Accessor<WindowClass>;
/** Overrides `useTvMode()` for the whole application until it quits; `null` returns to detection. */
export function setTvMode(value: boolean | null): void;

// === Portable Logic & Data ===

export type Int = number & { readonly __kilnBrand: "Int" };
export function int(value: number): Int;
export function intAdd(a: Int, b: Int): Int;
export function intSub(a: Int, b: Int): Int;
export function intMul(a: Int, b: Int): Int;
export function intDiv(a: Int, b: Int): Int;
export function intMod(a: Int, b: Int): Int;
export function intNeg(a: Int): Int;
export function intToNumber(a: Int): number;

export interface KilnClock {
  now(): number;
  monotonicNow(): number;
}
export function now(): number;
export function monotonicNow(): number;
export function delay(ms: number, signal?: AbortSignal): Promise<void>;
export function withAbort<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T>;
export function withScopeAbort<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T>;
export function errorMessage(value: unknown): string;

export type JsonResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
export function jsonDecode<T>(text: string): JsonResult<T>;
export function jsonEncode<T>(value: T): string;

export interface KilnInvokeBridgeError { code: string; message: string }
export type KilnInvokeResult<T, E> =
  | { tag: "ok"; value: T }
  | { tag: "error"; error: E }
  | { tag: "bridge-error"; error: KilnInvokeBridgeError };
export function invoke<TArgs, TResult, TError>(
  command: string, args: TArgs,
): Promise<KilnInvokeResult<TResult, TError>>;

export interface KilnFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
export interface KilnFetchHeaders {
  get(name: string): string | null;
  has(name: string): boolean;
}
export interface KilnFetchResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: KilnFetchHeaders;
  text(): Promise<string>;
  json<T>(): Promise<JsonResult<T>>;
}
export function fetch(url: string, init?: KilnFetchInit): Promise<KilnFetchResponse>;

export type KilnQueryKeyPart = string | number | boolean | null;
export interface KilnQueryContext { queryKey: KilnQueryKeyPart[] }
export interface KilnPageContext<P> { queryKey: KilnQueryKeyPart[]; pageParam: P }
export interface KilnQueryOptions<T> {
  queryKey: KilnQueryKeyPart[];
  queryFn: (context: KilnQueryContext) => Promise<T>;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  retry?: number;
  retryDelay?: number;
}
export interface KilnInfiniteOptions<T, P> {
  queryKey: KilnQueryKeyPart[];
  queryFn: (context: KilnPageContext<P>) => Promise<T>;
  initialPageParam: P;
  getNextPageParam: (last: T, pages: T[], lastParam: P, params: P[]) => P | null;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  retry?: number;
  retryDelay?: number;
}
export interface KilnInfiniteData<T, P> { pages: T[]; pageParams: P[] }
export interface KilnQueryFilter { queryKey?: KilnQueryKeyPart[]; exact?: boolean }
export interface KilnMutationOptions<V, T> {
  mutationFn: (value: V) => Promise<T>;
  onSuccess?: (result: T, value: V) => Promise<void>;
}
export function queryOptions<T>(options: KilnQueryOptions<T>): KilnQueryOptions<T>;
export function infiniteQueryOptions<T, P>(options: KilnInfiniteOptions<T, P>): KilnInfiniteOptions<T, P>;
export function mutationOptions<V, T>(options: KilnMutationOptions<V, T>): KilnMutationOptions<V, T>;
export class QueryClient {
  fetchQuery<T>(options: KilnQueryOptions<T>): Promise<T>;
  prefetchQuery<T>(options: KilnQueryOptions<T>): Promise<void>;
  fetchInfiniteQuery<T, P>(options: KilnInfiniteOptions<T, P>): Promise<KilnInfiniteData<T, P>>;
  prefetchInfiniteQuery<T, P>(options: KilnInfiniteOptions<T, P>): Promise<void>;
  fetchNextPage<T, P>(options: KilnInfiniteOptions<T, P>): Promise<KilnInfiniteData<T, P>>;
  close(): void;
  invalidateQueries(filter?: KilnQueryFilter): Promise<void>;
  getQueryData<T>(queryKey: KilnQueryKeyPart[]): T | null;
  setQueryData<T>(queryKey: KilnQueryKeyPart[], data: T): T;
  executeMutation<V, T>(options: KilnMutationOptions<V, T>, value: V): Promise<T>;
}

type KilnElement = Element;
declare global {
  namespace JSX {
    interface Element extends KilnElement {}
    interface ElementChildrenAttribute { children: {} }
  }
}
