export const KILN_LOGIC_DTS = `declare module "@plasma-media/kiln" {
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
  export function untrack<T>(compute: () => T): T;
  export function flush(): void;
  export function logFrame(tag: string, message: string): void;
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
}
declare function fetch(url: string, init?: import("@plasma-media/kiln").KilnFetchInit): Promise<import("@plasma-media/kiln").KilnFetchResponse>;
`;
