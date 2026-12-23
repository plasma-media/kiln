import {
  InfiniteQueryObserver,
  QueryObserver,
  type InfiniteData,
  type QueryFunctionContext,
} from "@tanstack/solid-query";
import { KilnQueryClient } from "./query.ts";
import { withActiveKilnSignal } from "./data.ts";
import type { Destination, PageContext, RouteEntry } from "./router.ts";

export type UiQueryKey = readonly (string | number | boolean | null)[];

export interface UiQueryObserverOptions<T> {
  queryKey: UiQueryKey;
  queryFn: (signal: AbortSignal) => Promise<T>;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  retry?: number;
  retryDelay?: number;
}

export interface UiQuerySnapshot<T> {
  readonly status: "pending" | "success" | "error";
  readonly data: T | null;
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  refetch(): void;
}

export interface UiInfiniteQueryObserverOptions<T, P> {
  queryKey: UiQueryKey;
  initialPageParam: P;
  queryFn: (pageParam: P, signal: AbortSignal) => Promise<T>;
  getNextPageParam: (lastPage: T, allPages: readonly T[], lastPageParam: P, allPageParams: readonly P[]) => P | null;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  retry?: number;
  retryDelay?: number;
}

export interface UiInfiniteQuerySnapshot<T, P> {
  readonly status: "pending" | "success" | "error";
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

let sharedQueryClient: KilnQueryClient | undefined;

export function setKilnQueryClient(client: KilnQueryClient | undefined): void {
  sharedQueryClient = client;
}

/** Общий клиент приложения: экран его не закрывает, `close()` лишь отпускает ключи без читателей. */
class SharedKilnQueryClient extends KilnQueryClient {
  close(): void {
    this.removeQueries({ type: "inactive" });
  }
}

export function getKilnQueryClient(): KilnQueryClient {
  if (!sharedQueryClient) sharedQueryClient = new SharedKilnQueryClient();
  return sharedQueryClient;
}

export function createKilnQuerySubscription<T>(
  options: UiQueryObserverOptions<T>,
  onUpdate: (snapshot: UiQuerySnapshot<T>) => void,
  client: KilnQueryClient = getKilnQueryClient(),
): { initial: UiQuerySnapshot<T>; unsubscribe: () => void } {
  const observer = new QueryObserver<T, Error, T, T, UiQueryKey>(client, {
    queryKey: [...options.queryKey],
    queryFn: (ctx: QueryFunctionContext<UiQueryKey>) =>
      withActiveKilnSignal(ctx.signal, () => options.queryFn(ctx.signal)),
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    enabled: options.enabled ?? true,
    retry: options.retry ?? 0,
    retryDelay: options.retryDelay,
  });

  const toSnapshot = (result: ReturnType<typeof observer.getCurrentResult>): UiQuerySnapshot<T> => ({
    status: result.status,
    data: result.data ?? null,
    error: result.error ? result.error.message : null,
    isLoading: result.isPending && result.isFetching,
    isFetching: result.isFetching,
    refetch: () => { void observer.refetch(); },
  });

  const unsubscribe = observer.subscribe(result => onUpdate(toSnapshot(result)));
  return {
    initial: toSnapshot(observer.getCurrentResult()),
    unsubscribe: () => {
      unsubscribe();
      observer.destroy();
    },
  };
}

export function createKilnInfiniteQuerySubscription<T, P>(
  options: UiInfiniteQueryObserverOptions<T, P>,
  onUpdate: (snapshot: UiInfiniteQuerySnapshot<T, P>) => void,
  client: KilnQueryClient = getKilnQueryClient(),
): { initial: UiInfiniteQuerySnapshot<T, P>; unsubscribe: () => void } {
  const observer = new InfiniteQueryObserver<T, Error, InfiniteData<T, P>, UiQueryKey, P>(client, {
    queryKey: [...options.queryKey],
    initialPageParam: options.initialPageParam,
    queryFn: (ctx: QueryFunctionContext<UiQueryKey, P>) =>
      withActiveKilnSignal(ctx.signal, () => options.queryFn(ctx.pageParam as P, ctx.signal)),
    getNextPageParam: (lastPage, allPages, lastPageParam, allPageParams) => {
      const next = options.getNextPageParam(lastPage, allPages, lastPageParam, allPageParams);
      return next === null ? undefined : next;
    },
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    enabled: options.enabled ?? true,
    retry: options.retry ?? 0,
    retryDelay: options.retryDelay,
  });

  const toSnapshot = (result: ReturnType<typeof observer.getCurrentResult>): UiInfiniteQuerySnapshot<T, P> => ({
    status: result.status,
    pages: result.data?.pages ?? [],
    pageParams: result.data?.pageParams ?? [],
    error: result.error ? result.error.message : null,
    isLoading: result.isPending && result.isFetching,
    isFetching: result.isFetching,
    isFetchingNextPage: result.isFetchingNextPage,
    hasNextPage: result.hasNextPage,
    fetchNextPage: () => {
      if (observer.getCurrentResult().hasNextPage && !observer.getCurrentResult().isFetchingNextPage) {
        void observer.fetchNextPage({ cancelRefetch: false });
      }
    },
    refetch: () => { void observer.refetch(); },
  });

  const unsubscribe = observer.subscribe(result => onUpdate(toSnapshot(result)));
  return {
    initial: toSnapshot(observer.getCurrentResult()),
    unsubscribe: () => {
      unsubscribe();
      observer.destroy();
    },
  };
}

export interface KilnUiRouterHost {
  readonly current: RouteEntry;
  navigate(destination: Destination): void;
  back(): boolean;
  saveContext(context: PageContext): void;
  useBackHandler(handler: () => boolean, depth?: number): (() => void) | void;
  subscribe(listener: (entry: RouteEntry) => void): () => void;
}

let activeRouter: KilnUiRouterHost | undefined;

export function setKilnActiveRouter(router: KilnUiRouterHost | undefined): void {
  activeRouter = router;
}

export function getKilnActiveRouter(): KilnUiRouterHost | undefined {
  return activeRouter;
}
