import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/solid-query";
import {
  KilnQueryClient,
  createKilnQuerySubscription,
  isKilnAbortError,
  kilnExecuteMutation,
  kilnFetch,
  kilnInvoke,
  kilnMutationOptions,
  kilnQueryOptions,
  kilnRunQuery,
  registerKilnCommand,
  withAbort,
  withActiveKilnSignal,
} from "../src/index.ts";

test("last query owner cancels the body read and closes the response", { timeout: 5000 }, async () => {
  const started = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let requests = 0;
  const server = createServer((_, response) => {
    requests++;
    response.writeHead(200, { "content-length": 16384 });
    response.write("x");
    started.resolve();
    response.once("close", () => released.resolve());
  });
  const client = new QueryClient();
  const first = new AbortController();
  const second = new AbortController();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const options = kilnQueryOptions({
      queryKey: ["catalog", "slow"],
      queryFn: async (_, signal) => (await kilnFetch(`http://127.0.0.1:${address.port}`, null, signal)).text(),
    });
    const left = kilnRunQuery(client, options.queryKey, () => client.fetchQuery(options), first.signal);
    const right = kilnRunQuery(client, options.queryKey, () => client.fetchQuery(options), second.signal);
    // Attach both rejection handlers before either signal is aborted.
    const cancelledLeft = assert.rejects(left, isKilnAbortError);
    const cancelledRight = assert.rejects(right, isKilnAbortError);
    await started.promise;
    first.abort();
    await cancelledLeft;
    second.abort();
    await cancelledRight;
    await withAbort(AbortSignal.timeout(2500), () => released.promise);
    assert.equal(requests, 1);
    assert.equal(client.getQueryData(options.queryKey), undefined);
  } finally {
    first.abort();
    second.abort();
    client.clear();
    server.closeAllConnections();
    server.close();
  }
});

test("invoke cancels even when a handler completes late", { timeout: 5000 }, async () => {
  const pending = Promise.withResolvers<{ tag: "ok"; value: string }>();
  const controller = new AbortController();
  let validations = 0;
  const unregister = registerKilnCommand("catalog.cancel", async () => pending.promise);
  try {
    const result = kilnInvoke("catalog.cancel", () => '"row"', value => {
      validations++;
      return value;
    }, error => error, controller.signal);
    controller.abort();
    await assert.rejects(result, isKilnAbortError);
    pending.resolve({ tag: "ok", value: "late value" });
    await pending.promise;
    assert.equal(validations, 0);
  } finally {
    unregister();
  }
});

test("invoke rejects if signal aborts after handler resolves before resumption", { timeout: 5000 }, async () => {
  const pending = Promise.withResolvers<{ tag: "ok"; value: string }>();
  const controller = new AbortController();
  let validations = 0;
  const unregister = registerKilnCommand("catalog.abort-post-resolve", () => pending.promise);
  try {
    const result = kilnInvoke("catalog.abort-post-resolve", () => "null", value => {
      validations++;
      return value;
    }, error => error, controller.signal);
    // Queue abort right after withAbort's .then() removes the abort listener, so kilnInvoke's
    // post-await kilnCheckAbort(null, signal) must catch the abort.
    pending.promise.then(() => controller.abort());
    pending.resolve({ tag: "ok", value: "stale" });
    await assert.rejects(result, isKilnAbortError);
    assert.equal(validations, 0);
  } finally {
    unregister();
  }
});

test("kilnFetch hides set-cookie headers and rejects second text() read", { timeout: 5000 }, async () => {
  const server = createServer((_, response) => {
    response.writeHead(200, {
      "X-Row": "trending",
      "Set-Cookie": "session=hidden",
      "Set-Cookie2": "legacy=hidden",
    });
    response.end("payload");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await kilnFetch(`http://127.0.0.1:${address.port}`, null, null);
    assert.equal(response.headers.get("x-row"), "trending");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.has("Set-Cookie"), false);
    assert.equal(response.headers.get("set-cookie2"), null);
    assert.equal(response.headers.has("Set-Cookie2"), false);
    assert.equal(await response.text(), "payload");
    await assert.rejects(() => response.text(), /already been consumed/);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("kilnExecuteMutation awaits async onSuccess before resolving", { timeout: 5000 }, async () => {
  const client = new KilnQueryClient();
  try {
    let finished = false;
    const mutation = kilnMutationOptions<string, string>({
      mutationFn: async value => value,
      onSuccess: async () => {
        await new Promise(resolve => setTimeout(resolve, 25));
        finished = true;
      },
    });
    const out = await kilnExecuteMutation(client, mutation, "saved");
    assert.equal(out, "saved");
    assert.equal(finished, true);
  } finally {
    client.clear();
  }
});

test("TanStack parity: error state refetches with staleTime, invalidateQueries resolves concurrent fetchQuery, sub-second gcTime retains entry", { timeout: 5000 }, async () => {
  const client = new KilnQueryClient();
  try {
    // F1: error state refetches even with staleTime > 0
    client.setQueryData(["history", "continue"], "ep2");
    await assert.rejects(
      client.fetchQuery(kilnQueryOptions({
        queryKey: ["history", "continue"],
        retry: 0,
        queryFn: async () => { throw new Error("offline"); },
      })),
      /offline/,
    );
    let recoveryCalls = 0;
    const recovered = await client.fetchQuery(kilnQueryOptions({
      queryKey: ["history", "continue"],
      staleTime: 60_000,
      queryFn: async () => { recoveryCalls++; return "ep3"; },
    }));
    assert.equal(recoveryCalls, 1);
    assert.equal(recovered, "ep3");
    assert.equal(client.getQueryState(["history", "continue"])?.status, "success");

    // F2: invalidateQueries during observer refetch resolves concurrent fetchQuery with new data
    client.setQueryData(["catalog", "race"], "v0");
    let n = 0;
    const first = Promise.withResolvers<void>();
    const raceOpts = kilnQueryOptions({
      queryKey: ["catalog", "race"],
      staleTime: 0,
      queryFn: async () => {
        const id = ++n;
        if (id === 1) await first.promise;
        return `v${id}`;
      },
    });
    const obs = new QueryObserver(client, raceOpts);
    const unsub = obs.subscribe(() => {});
    try {
      await new Promise(r => setTimeout(r, 10));
      const concurrent = client.fetchQuery(raceOpts);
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

    // F4: sub-second gcTime (500ms) retains entry immediately after fetchQuery
    await client.fetchQuery(kilnQueryOptions({
      queryKey: ["catalog", "short-ttl"],
      gcTime: 500,
      queryFn: async () => "cached",
    }));
    assert.equal(client.getQueryData(["catalog", "short-ttl"]), "cached");
  } finally {
    client.clear();
  }
});

test("R6: sequential await kilnFetch calls in one query callback all receive and observe AbortSignal", { timeout: 5000 }, async () => {
  const secondStarted = Promise.withResolvers<void>();
  const secondClosed = Promise.withResolvers<void>();
  const server = createServer((req, res) => {
    if (req.url === "/first") {
      res.writeHead(200);
      res.end("one");
      return;
    }
    res.writeHead(200, { "content-length": 16384 });
    res.write("partial");
    secondStarted.resolve();
    res.once("close", () => secondClosed.resolve());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const seenSignals: (AbortSignal | null)[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((input: any, init?: any) => {
    seenSignals.push(init?.signal ?? null);
    return origFetch(input, init);
  }) as typeof fetch;

  const client = new KilnQueryClient();
  try {
    const sub = createKilnQuerySubscription<string>(
      {
        queryKey: ["r6", "sequential"],
        queryFn: async () => {
          const r1 = await kilnFetch(`${base}/first`, null);
          const t1 = await r1.text();
          const r2 = await kilnFetch(`${base}/second`, null);
          return `${t1}:${await r2.text()}`;
        },
      },
      () => {},
      client,
    );
    await secondStarted.promise;
    assert.equal(seenSignals.length, 2);
    assert.ok(seenSignals[0] !== null, "first kilnFetch must receive AbortSignal");
    assert.ok(seenSignals[1] !== null, "second kilnFetch after await must receive AbortSignal");
    assert.equal(seenSignals[0], seenSignals[1], "both sequential kilnFetch calls share the query signal");
    assert.equal(seenSignals[1]!.aborted, false);
    sub.unsubscribe();
    await withAbort(AbortSignal.timeout(2500), () => secondClosed.promise);
    assert.equal(seenSignals[1]!.aborted, true, "second kilnFetch signal must abort on unsubscribe");

    // Also verify withActiveKilnSignal cleans up after async resolution
    const ctrl = new AbortController();
    const out = await withActiveKilnSignal(ctrl.signal, async () => {
      const r1 = await kilnFetch(`${base}/first`, null);
      const r2 = await kilnFetch(`${base}/first`, null);
      return `${await r1.text()}+${await r2.text()}`;
    });
    assert.equal(out, "one+one");
  } finally {
    globalThis.fetch = origFetch;
    client.clear();
    server.closeAllConnections();
    server.close();
  }
});
