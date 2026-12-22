import type { PositiveFixture } from "./fixtures-positive.ts";

export const POSITIVE_FIXTURES_07: PositiveFixture[] = [
  {
    id: "data_http",
    http: true,
    source: `
import { jsonEncode } from "@plasma-media/kiln";
type Request = { cursor: number };
type Row = { title: string; received: string };
export async function run(base: string): Promise<string> {
  const opts = {
    method: "POST",
    headers: { "content-type": "application/json", "x-fixture": "catalog" },
    body: jsonEncode<Request>({ cursor: 2 }),
  };
  const reply = await fetch(base + "/catalog", opts);
  const data = await reply.json<Row>();
  const cookieHidden = reply.headers.get("Set-Cookie") === null && !reply.headers.has("set-cookie") &&
    reply.headers.get("set-cookie2") === null && !reply.headers.has("Set-Cookie2");
  const missing = await fetch(base + "/missing");
  const body = await missing.text();
  let rereadFailed = false;
  try {
    await missing.text();
  } catch {
    rereadFailed = true;
  }
  const bad = await fetch(base + "/missing");
  const decoded = await bad.json<Row>();
  const result = data.ok ? data.value.title + ":" + data.value.received : "invalid";
  return [String(reply.status), String(reply.ok), reply.headers.get("X-ROW") ?? "",
    result, String(missing.status), String(missing.ok), body, String(decoded.ok),
    String(cookieHidden), String(rereadFailed)].join("|");
}
`,
    expected: '200|true|trending|catalog:catalog:{"cursor":2}|404|false|missing|false|true|true',
  },
  {
    id: "data_query",
    http: true,
    source: `
import { QueryClient, queryOptions, infiniteQueryOptions, mutationOptions, delay } from "@plasma-media/kiln";
export async function run(base: string): Promise<string> {
  const client = new QueryClient();
  try {
    let loads = 0;
    let attempts = 0;
    const rows = queryOptions({
      queryKey: ["catalog", "trending"], staleTime: 60000,
      queryFn: async () => {
        loads++;
        const response = await fetch(base + "/row");
        if (await response.text() !== "catalog data") throw new Error("missing row");
        return loads;
      },
    });
    const queryFn = async () => "episode 1";
    const history = queryOptions({ queryKey: ["history", "continue"], staleTime: 60000, queryFn });
    const left = client.fetchQuery(rows);
    const right = client.fetchQuery(rows);
    const a = await left;
    const b = await right;
    const fresh = await client.fetchQuery(rows);
    await client.prefetchQuery(history);
    const cached = client.getQueryData<string>(["history", "continue"]) ?? "";
    const changed = mutationOptions<string, string>({
      mutationFn: async episode => episode,
      onSuccess: async (episode) => {
        client.setQueryData(["history", "continue"], episode);
        await client.invalidateQueries({ queryKey: ["catalog"] });
      }
    });
    await client.executeMutation(changed, "episode 2");
    const after = await client.fetchQuery(rows);
    const updated = await client.fetchQuery(history);
    const pages = infiniteQueryOptions<string, number>({
      queryKey: ["catalog", "paged", 1, true, null], initialPageParam: 1,
      getNextPageParam: (last, pages, param) => param < 2 ? param + 1 : null,
      queryFn: async ctx => "p" + String(ctx.pageParam),
    });
    const first = await client.fetchInfiniteQuery(pages);
    const next = await client.fetchNextPage(pages);
    const end = await client.fetchNextPage(pages);
    const retry = queryOptions({
      queryKey: ["catalog", "retries"], retry: 2, retryDelay: 0,
      queryFn: async () => {
        attempts++;
        if (attempts < 3) throw new Error("unavailable");
        return attempts;
      },
    });
    const retried = await client.fetchQuery(retry);
    const expiring = async (): Promise<number> => 1;
    const expired = queryOptions({queryKey: ["catalog", "ephemeral"], gcTime: 0, queryFn: () => expiring()});
    await client.fetchQuery(expired);
    await delay(20);
    const absent = client.getQueryData<number>(["catalog", "ephemeral"]) ?? -1;
    return [String(a), String(b), String(fresh), cached, String(after), updated,
      first.pages.join(","), next.pages.join(","), end.pages.join(","), String(retried), String(absent)].join("|");
  } finally {
    client.close();
  }
}
`,
    expected: "1|1|1|episode 1|2|episode 2|p1|p1,p2|p1,p2|3|-1",
  },
  {
    id: "data_invoke",
    source: `
import { invoke } from "@plasma-media/kiln";
type Args = { row: string };
type Data = { title: string };
type Err = { code: string };
async function read(row: string): Promise<string> {
  const result = await invoke<Args, Data, Err>("catalog.rows", {row});
  switch (result.tag) {
    case "ok": return result.value.title;
    case "error": return result.error.code;
    case "bridge-error": return result.error.code;
  }
}
export async function run(): Promise<string> {
  const saved = await read("trending");
  const forbidden = await read("disabled");
  const invalid = await read("invalid");
  const crashed = await read("failure");
  const unsupported = await invoke<Args, Data, Err>("catalog.unknown", {row:"trending"});
  if (unsupported.tag === "bridge-error") {
    return [saved, forbidden, invalid, crashed, unsupported.error.code].join("|");
  }
  return "unexpected result";
}
`,
    expected: "Trending|disabled|invalid_result|handler_failed|unsupported",
  },
  {
    id: "data_query_parity",
    source: `
import { QueryClient, queryOptions, mutationOptions, delay } from "@plasma-media/kiln";
export async function run(): Promise<string> {
  const client = new QueryClient();
  try {
    // F1: error state with staleTime > 0 must refetch on next fetchQuery (TanStack v5 parity)
    client.setQueryData(["history", "continue"], "ep2");
    try {
      await client.fetchQuery(queryOptions<string>({
        queryKey: ["history", "continue"], retry: 0,
        queryFn: async () => { throw new Error("offline"); },
      }));
    } catch {
      // expected
    }
    let recoveryCalls = 0;
    const recovered = await client.fetchQuery(queryOptions({
      queryKey: ["history", "continue"], staleTime: 60000,
      queryFn: async () => { recoveryCalls++; return "ep3"; },
    }));

    // F4: sub-second gcTime (500ms) retains cached entry immediately after fetchQuery
    await client.fetchQuery(queryOptions({
      queryKey: ["catalog", "short-ttl"], gcTime: 500,
      queryFn: async () => "cached",
    }));
    const shortTtl = client.getQueryData<string>(["catalog", "short-ttl"]) ?? "missing";

    // M5: invalidateQueries with exact: true invalidates only the exact key, not children
    let parentLoads = 0;
    let childLoads = 0;
    const parentOpts = queryOptions({
      queryKey: ["exact"], staleTime: 60000,
      queryFn: async () => { parentLoads++; return "p" + String(parentLoads); },
    });
    const childOpts = queryOptions({
      queryKey: ["exact", "child"], staleTime: 60000,
      queryFn: async () => { childLoads++; return "c" + String(childLoads); },
    });
    await client.fetchQuery(parentOpts);
    await client.fetchQuery(childOpts);
    await client.invalidateQueries({ queryKey: ["exact"], exact: true });
    const parentAfter = await client.fetchQuery(parentOpts);
    const childAfter = await client.fetchQuery(childOpts);

    // M8: executeMutation awaits async onSuccess before resolving
    let onSuccessDone = false;
    const asyncMutation = mutationOptions<string, string>({
      mutationFn: async v => v,
      onSuccess: async () => {
        await delay(25);
        onSuccessDone = true;
      },
    });
    await client.executeMutation(asyncMutation, "ok");

    return [String(recoveryCalls), recovered, shortTtl, parentAfter, childAfter, String(onSuccessDone)].join("|");
  } finally {
    client.close();
  }
}
`,
    expected: "1|ep3|cached|p2|c1|true",
  },
];
