import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { QueryClient } from "@tanstack/solid-query";
import { isKilnAbortError, kilnFetch, kilnInvoke, kilnQueryOptions, kilnRunQuery, registerKilnCommand, withAbort } from "../src/index.ts";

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
