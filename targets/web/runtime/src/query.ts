import {
  InfiniteQueryObserver,
  QueryClient,
  infiniteQueryOptions,
  mutationOptions,
  queryOptions,
  type FetchInfiniteQueryOptions,
  type FetchQueryOptions,
  type QueryFunctionContext,
} from "@tanstack/solid-query";
import { kilnCheckAbort, kilnThrowIfAborted, withAbort } from "./logic.ts";

export class KilnQueryClient extends QueryClient {
  constructor() {
    super({ defaultOptions: { queries: { gcTime: 300_000 } } });
    // Типы Kiln обещают `null`, а не `undefined`, — и коду, который веб копирует из исходника.
    const read = this.getQueryData.bind(this);
    this.getQueryData = ((...args: Parameters<typeof read>) => read(...args) ?? null) as typeof read;
  }

  /** `close()` клиента Kiln: свой клиент очищается целиком. */
  close(): void {
    this.clear();
  }
}

type Key = (string | number | boolean | null)[];
type Context = QueryFunctionContext<Key>;
type PageContext<P> = QueryFunctionContext<Key, P>;
type KilnOptions<T> = Pick<FetchQueryOptions<T, Error, T, Key>, "queryKey" | "staleTime" | "gcTime" | "retry" | "retryDelay"> & { enabled?: boolean } & {
  queryFn: (context: Context, signal: AbortSignal) => Promise<T>;
};
type KilnInfiniteOptions<T, P> = Omit<FetchInfiniteQueryOptions<T, Error, T, Key, P>, "queryFn"> & {
  queryFn: (context: PageContext<P>, signal: AbortSignal) => Promise<T>;
};

export function kilnQueryOptions<T>(options: KilnOptions<T>) {
  return queryOptions({ ...options, queryFn: (context: Context) => options.queryFn(context, context.signal) });
}

export function kilnInfiniteQueryOptions<T, P>(options: KilnInfiniteOptions<T, P>) {
  return infiniteQueryOptions({
    ...options,
    queryFn: (context: PageContext<P>) => options.queryFn(context, context.signal),
  });
}

export function kilnMutationOptions<V, T>(options: {
  mutationFn: (value: V, signal?: AbortSignal | null) => Promise<T>;
  onSuccess?: (data: T, value: V, signal?: AbortSignal | null) => Promise<void>;
}) {
  return options;
}

export async function kilnExecuteMutation<V, T>(
  client: QueryClient,
  options: ReturnType<typeof kilnMutationOptions<V, T>>,
  value: V,
  signal?: AbortSignal | null,
): Promise<T> {
  kilnThrowIfAborted(signal);
  const mutation = client.getMutationCache().build(client, mutationOptions<T, Error, V>({
    mutationFn: async value => kilnCheckAbort(await options.mutationFn(value, signal), signal),
    onSuccess: async (data, value) => {
      kilnThrowIfAborted(signal);
      await options.onSuccess?.(data, value, signal);
      kilnThrowIfAborted(signal);
    },
  }));
  const promise = mutation.execute(value);
  return signal ? withAbort(signal, () => promise) : promise;
}

type QueryOwners = { count: number };
const owners = new WeakMap<QueryClient, Map<string, QueryOwners>>();

export async function kilnRunQuery<T>(
  client: QueryClient,
  queryKey: Key,
  run: () => Promise<T>,
  signal?: AbortSignal | null,
): Promise<T> {
  kilnThrowIfAborted(signal);
  let clientOwners = owners.get(client);
  if (!clientOwners) {
    clientOwners = new Map();
    owners.set(client, clientOwners);
  }
  const hash = JSON.stringify(queryKey);
  const owner = clientOwners.get(hash) ?? { count: 0 };
  clientOwners.set(hash, owner);
  owner.count++;
  try {
    return signal ? await withAbort(signal, run) : await run();
  } finally {
    if (--owner.count === 0) {
      clientOwners.delete(hash);
      const query = client.getQueryCache().find({ queryKey, exact: true });
      if (signal?.aborted && query?.getObserversCount() === 0) {
        await client.cancelQueries({ queryKey, exact: true });
      }
    }
  }
}

export async function kilnFetchNextPage<T, P>(
  client: QueryClient,
  options: ReturnType<typeof kilnInfiniteQueryOptions<T, P>>,
) {
  const observer = new InfiniteQueryObserver(client, options);
  try {
    const result = await observer.fetchNextPage({ cancelRefetch: false, throwOnError: true });
    if (!result.data) throw new Error("Infinite query did not return a page");
    return result.data;
  } finally {
    observer.destroy();
  }
}
