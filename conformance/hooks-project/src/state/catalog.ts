import { createSignal, delay, useQuery, useQueryClient } from "@plasma-media/kiln";
import type { Accessor, UiQueryResult } from "@plasma-media/kiln";
import { note } from "./log";

// What the «server» holds.
export const [server, setServer] = createSignal(1);

export function useCatalog(): Accessor<UiQueryResult<string>> {
  return useQuery<string>({
    queryKey: ["catalog"],
    staleTime: 60000,
    queryFn: async () => {
      note("request");
      await delay(10);
      return "items " + String(server());
    },
  });
}

export function useCatalogActions() {
  const client = useQueryClient();
  return {
    publish: async () => {
      setServer(value => value + 1);
      await delay(1);
      await client.invalidateQueries({ queryKey: ["catalog"] });
    },
    patch: () => client.setQueryData(["catalog"], "patched"),
    cached: () => client.getQueryData<string>(["catalog"]) ?? "none",
    missing: () => client.getQueryData<string>(["absent"]) === null,
    fetch: async () => await client.fetchQuery<string>({ queryKey: ["extra"], queryFn: async () => "fetched" }),
    prefetch: async () => await client.prefetchQuery<string>({ queryKey: ["ahead"], queryFn: async () => "prefetched" }),
    ahead: () => client.getQueryData<string>(["ahead"]) ?? "none",
    close: () => client.close(),
  };
}
