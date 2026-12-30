import assert from "node:assert/strict";
import test from "node:test";
import { KilnQueryClient } from "../src/query.ts";
import { createKilnQuerySubscription } from "../src/ui-hooks.ts";

// KILN-98: without `retry` a query is loaded once, as on Compose (KilnQueryRetryTest).
test("a query without retry is loaded once, observed or invalidated", async () => {
  const client = new KilnQueryClient();
  let loads = 0;
  let seen: (status: string) => void = () => {};
  const failed = () => new Promise<void>(resolve => { seen = status => { if (status === "error") resolve(); }; });
  const first = failed();
  const subscription = createKilnQuerySubscription({
    queryKey: ["retry"],
    queryFn: async () => { loads++; throw new Error("no"); },
    retryDelay: 0,
  }, state => { if (!state.isFetching) seen(state.status); }, client);
  await first;
  assert.equal(loads, 1);
  await client.invalidateQueries({ queryKey: ["retry"] });
  assert.equal(loads, 2);
  subscription.unsubscribe();
  client.close();
});
