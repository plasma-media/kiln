/**
 * Proving probes for KILN-07-R1 TanStack Query v5 parity references (F1, F2, F3).
 * Run with: node --test packages/runtime-web/test/review-kiln-07-r1.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/solid-query";

test("F1 (TanStack reference): fetchQuery with staleTime refetches when cached query is in error state", async () => {
  const client = new QueryClient();
  try {
    client.setQueryData(["history", "continue"], "ep2");
    await assert.rejects(
      client.fetchQuery({
        queryKey: ["history", "continue"],
        retry: 0,
        queryFn: async () => { throw new Error("offline"); },
      }),
      /offline/,
    );
    let calls = 0;
    const recovered = await client.fetchQuery({
      queryKey: ["history", "continue"],
      staleTime: 60_000,
      queryFn: async () => { calls++; return "ep3"; },
    });
    assert.equal(calls, 1);
    assert.equal(recovered, "ep3");
    assert.equal(client.getQueryState(["history", "continue"])?.status, "success");
  } finally {
    client.clear();
  }
});

test("F2 (TanStack reference): invalidateQueries during observer refetch resolves concurrent fetchQuery with new data", async () => {
  const client = new QueryClient();
  try {
    client.setQueryData(["catalog", "race"], "v0");
    let n = 0;
    const first = Promise.withResolvers<void>();
    const opts = {
      queryKey: ["catalog", "race"],
      staleTime: 0,
      queryFn: async () => {
        const id = ++n;
        if (id === 1) await first.promise;
        return `v${id}`;
      },
    };
    const obs = new QueryObserver(client, opts);
    const unsub = obs.subscribe(() => {});
    try {
      await new Promise(r => setTimeout(r, 10));
      const concurrent = client.fetchQuery(opts);
      const invalidation = client.invalidateQueries({ queryKey: ["catalog", "race"] });
      await new Promise(r => setTimeout(r, 10));
      first.resolve();
      const value = await concurrent;
      await invalidation;
      assert.equal(value, "v2");
      assert.equal(client.getQueryData(["catalog", "race"]), "v2");
    } finally {
      unsub();
    }
  } finally {
    client.clear();
  }
});

test("F3 (TanStack reference): sub-second gcTime (500ms) retains entry immediately after fetchQuery", async () => {
  const client = new QueryClient();
  try {
    await client.fetchQuery({
      queryKey: ["catalog", "short-ttl"],
      gcTime: 500,
      queryFn: async () => "cached",
    });
    assert.equal(client.getQueryData(["catalog", "short-ttl"]), "cached");
  } finally {
    client.clear();
  }
});
