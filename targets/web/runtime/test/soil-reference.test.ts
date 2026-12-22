import assert from "node:assert/strict";
import { test } from "node:test";
import { InfiniteQueryObserver, QueryClient, QueryObserver } from "@tanstack/solid-query";

test("TanStack reference for catalog rows and continue-watching", async () => {
  const client = new QueryClient();
  try {
    const queryKey = ["catalog", "trending"];
    let calls = 0;
    const options = { queryKey, queryFn: async () => ++calls, staleTime: 60_000, gcTime: 0 };
    assert.deepEqual(await Promise.all([client.fetchQuery(options), client.fetchQuery(options)]), [1, 1]);
    const observer = new QueryObserver(client, { ...options, gcTime: Infinity, enabled: false });
    const stop = observer.subscribe(() => {});
    try {
      assert.equal(await client.fetchQuery(options), 1);
      await client.invalidateQueries({ queryKey: ["catalog"] });
      assert.equal(calls, 1);
      assert.equal(await client.fetchQuery(options), 2);
    } finally {
      stop();
    }

    const history = ["history", "continue-watching"];
    client.setQueryData(history, "episode 2");
    assert.equal(client.getQueryData(history), "episode 2");
    let attempts = 0;
    await assert.rejects(client.fetchQuery({
      queryKey: history,
      retry: 2,
      retryDelay: 0,
      queryFn: async () => { attempts++; throw new Error("offline"); },
    }), /offline/);
    assert.equal(attempts, 3);
    assert.equal(client.getQueryState(history)?.status, "error");
    assert.equal(client.getQueryData(history), "episode 2");

    const pages = new InfiniteQueryObserver(client, {
      queryKey: ["catalog", "paged"],
      queryFn: async ({ pageParam }) => pageParam,
      initialPageParam: 1,
      getNextPageParam: (page: number) => page === 1 ? 2 : undefined,
    });
    assert.deepEqual((await pages.refetch()).data?.pages, [1]);
    assert.deepEqual((await pages.fetchNextPage()).data?.pages, [1, 2]);

    const started = Promise.withResolvers<void>();
    const cancelled = Promise.withResolvers<void>();
    const pending = new QueryObserver(client, {
      queryKey: ["catalog", "slow"],
      queryFn: ({ signal }) => new Promise<string>((_, reject) => {
        signal.addEventListener("abort", () => {
          cancelled.resolve();
          reject(signal.reason);
        }, { once: true });
        started.resolve();
      }),
    });
    const leave = pending.subscribe(() => {});
    await started.promise;
    leave();
    await cancelled.promise;

    const ephemeral = { queryKey: ["catalog", "ephemeral"], queryFn: async () => 1, gcTime: 0 };
    await client.fetchQuery(ephemeral);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(client.getQueryData(ephemeral.queryKey), undefined);
  } finally {
    client.clear();
  }
});
