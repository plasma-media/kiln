# Data

Network and cache go through `@plasma-media/kiln`. Query data lives in one app-wide cache.

## useQuery

<!-- gen:type-UiQueryOptions -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `queryKey` * | `readonly KilnQueryKeyPart[]` | — | cache key; include everything the answer depends on |
| `queryFn` * | `() => Promise<T>` | — | loads the data |
| `staleTime` | `number` | 0 | ms during which data is fresh |
| `gcTime` | `number` | 300000 | ms an unused entry stays in the cache |
| `enabled` | `boolean` | `true` | `false`: do not load |
| `retry` | `number` | 0 | number of retries |
| `retryDelay` | `number` | library default | ms between retries |
<!-- /gen -->

Result: call it, `query().data`. **Always write the type arguments**: `useQuery<Movie>({…})`, `useInfiniteQuery<Page, number>({…})`. Without them an inline options object gives untyped data on Android: reading a field passes Kiln and fails in Gradle (`K401`).

<!-- gen:type-UiQueryResult -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `status` * | `string` | — | `"pending"`, `"error"` or `"success"` |
| `data` * | `T \| null` | — | last answer or `null` |
| `error` * | `string \| null` | — | message or `null` |
| `isLoading` * | `boolean` | — | first load is running |
| `isFetching` * | `boolean` | — | any load is running |
| `refetch` * | `() => void` | — | load again |
<!-- /gen -->

`queryFn` must be an `async` arrow that awaits (`async () => await load()`): a plain arrow returning a promise passes Kiln but the generated Kotlin does not compile (`K401`). The options are read once per component instance: a new key needs a remount (`<Show keyed>`, route change). Readers of one key share one load.

```ts file=api.ts
import { fetch } from "@plasma-media/kiln";

export type Movie = { id: string; title: string };
export type Page = { items: Movie[]; next: number | null };

export async function loadPage(page: number): Promise<Page> {
  const response = await fetch("https://example.org/movies?page=" + String(page));
  if (!response.ok) throw "HTTP " + String(response.status);
  const decoded = await response.json<Page>();
  if (!decoded.ok) throw decoded.error;
  return decoded.value;
}
```

## useInfiniteQuery

<!-- gen:type-UiInfiniteQueryOptions -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `queryKey` * | `readonly KilnQueryKeyPart[]` | — | cache key; include everything the answer depends on |
| `initialPageParam` * | `P` | — | parameter of the first page |
| `queryFn` * | `(pageParam: P) => Promise<T>` | — | loads the data |
| `getNextPageParam` * | `(lastPage: T, allPages: readonly T[], lastPageParam: P, allPageParams: readonly P[]) => P \| null` | — | next parameter, or `null` at the end |
| `staleTime` | `number` | 0 | ms during which data is fresh |
| `gcTime` | `number` | 300000 | ms an unused entry stays in the cache |
| `enabled` | `boolean` | `true` | `false`: do not load |
| `retry` | `number` | 0 | number of retries |
| `retryDelay` | `number` | library default | ms between retries |
<!-- /gen -->

<!-- gen:type-UiInfiniteQueryResult -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `status` * | `string` | — | `"pending"`, `"error"` or `"success"` |
| `pages` * | `readonly T[]` | — | answers, one per page |
| `pageParams` * | `readonly P[]` | — | parameters of those pages |
| `error` * | `string \| null` | — | message or `null` |
| `isLoading` * | `boolean` | — | first load is running |
| `isFetching` * | `boolean` | — | any load is running |
| `isFetchingNextPage` * | `boolean` | — | the next page is loading |
| `hasNextPage` * | `boolean` | — | `getNextPageParam` did not return `null` |
| `fetchNextPage` * | `() => void` | — | load the next page |
| `refetch` * | `() => void` | — | load again |
<!-- /gen -->

```tsx
import { For, useInfiniteQuery } from "@plasma-media/kiln";
import { loadPage, type Movie, type Page } from "./api";

export function Example() {
  const query = useInfiniteQuery<Page, number>({
    queryKey: ["movies"], initialPageParam: 1,
    queryFn: async (page: number) => await loadPage(page),
    getNextPageParam: (last: Page) => last.next,
    staleTime: 60000, retry: 2,
  });
  return <div>
    <For each={query().pages}>{page =>
      <For each={page.items}>{(movie: Movie) => <span>{movie.title}</span>}</For>
    }</For>
    <button disabled={!query().hasNextPage} onClick={() => query().fetchNextPage()}
      aria-label={query().status} />
  </div>;
}
```

```ts file=api.ts
export type Movie = { id: string; title: string };
export type Page = { items: Movie[]; next: number | null };
export async function loadPage(page: number): Promise<Page> {
  return { items: [], next: page > 3 ? null : page + 1 };
}
```

## HTTP

`fetch(url, { method, headers, body })`: absolute `http(s)` URL, `body` a string. Response: `status`, `ok`, `headers.get/has`, `text()`, `json<T>()` → `{ ok: true, value } | { ok: false, error }` (validated against `T`). No cookies on Android, CORS rules on web. No `signal`, `credentials`, streams (`KLOG0020`): cancellation is automatic with the owner. A non-2xx status does not reject.

## QueryClient

`useQueryClient()` in a component; `new QueryClient()` for your own (close it). Methods: `fetchQuery`, `prefetchQuery`, `getQueryData`, `setQueryData`, `invalidateQueries({ queryKey, exact })` (prefix match), `fetchInfiniteQuery`, `prefetchInfiniteQuery`, `fetchNextPage`, `executeMutation`, `close`. Builders: `queryOptions`, `infiniteQueryOptions`, `mutationOptions`. Related types: `KilnQueryOptions`, `KilnInfiniteOptions`, `KilnMutationOptions`, `KilnQueryFilter`, `KilnQueryKeyPart`, `KilnQueryContext`, `KilnPageContext`, `KilnInfiniteData`, `KilnFetchInit`, `KilnFetchResponse`, `KilnFetchHeaders`, `JsonResult`. No persistence, optimistic updates or refetch on focus. Keys are flat arrays of strings, numbers, booleans, `null`.

```ts
import { QueryClient, mutationOptions } from "@plasma-media/kiln";

const client = new QueryClient();

export async function save(title: string): Promise<string> {
  const mutation = mutationOptions<string, string>({
    mutationFn: async value => value,
    onSuccess: async saved => {
      client.setQueryData(["title"], saved);
      await client.invalidateQueries({ queryKey: ["movies"] });
    },
  });
  return await client.executeMutation(mutation, title);
}
```

## Native commands

`invoke<Args, Result, Error>(command, args)` → `{ tag: "ok", value } | { tag: "error", error } | { tag: "bridge-error", error: { code, message } }`. Three explicit JSON types (`KLOG0021`). Host registers the handler (`KilnCommands.register` on Android, `registerKilnCommand` on web). Types: `KilnInvokeResult`, `KilnInvokeBridgeError`.

```ts
import { invoke } from "@plasma-media/kiln";

type Args = { row: string };
type Count = { count: number };
type Failure = { code: string };

export async function rowCount(row: string): Promise<string> {
  const reply = await invoke<Args, Count, Failure>("rows.count", { row });
  switch (reply.tag) {
    case "ok": return String(reply.value.count);
    case "error": return reply.error.code;
    case "bridge-error": return reply.error.code;
  }
}
```
