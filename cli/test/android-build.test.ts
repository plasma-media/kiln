/** KILN-28: what Kiln accepts must compile on Android. The Kotlin of these forms is compiled by `fixtures/eval28`. */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

/** Builds a project of the given `src` files; returns the diagnostics and the Kotlin of a file. */
function compile(context: TestContext, files: Record<string, string>, target = "compose") {
  const root = mkdtempSync(join(tmpdir(), "kiln-android-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  rmSync(join(root, "src"), { force: true, recursive: true });
  cpSync(join(fixture, "src"), join(root, "src"), { recursive: true, filter: source => !/\.(?:tsx?|css)$/.test(source) });
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src" }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const result = build({ config: join(root, "kiln.config.json"), target, out });
  const kotlin = () => readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".kt"))
    .map(file => readFileSync(join(out, file), "utf8")).join("\n");
  return { errors: result.diagnostics.filter(d => d.level === "error"), kotlin };
}

const screen = (setup: string, body: string, head = "") => `${head}
export function Home() {
  ${setup}
  return ${body};
}
`;

test("a field of a union variant from another file is read through its class", context => {
  const result = compile(context, {
    "types.ts": "export type Outcome = { ok: true; id: string } | { ok: false; message: string };\n",
    "make.ts": `import type { Outcome } from "./types";
export function make(ok: boolean): Outcome {
  if (ok) return { ok: true, id: "1" };
  return { ok: false, message: "no" };
}
`,
    "use.ts": `import { make } from "./make";
export function read(flag: boolean): string {
  const outcome = make(flag);
  if (!outcome.ok) return outcome.message;
  return outcome.id;
}
`,
    "Home.tsx": screen("", "<p>{read(true)}</p>", `import { read } from "./use";`),
  });
  assert.deepEqual(result.errors, []);
  const kotlin = result.kotlin();
  assert.match(kotlin, /as T_Outcome_false\)\.message/);
  assert.match(kotlin, /as T_Outcome_true\)\.id/);
  // The file of types only is in the output, and the module that only infers the type imports it.
  assert.match(kotlin, /sealed interface T_Outcome/);
  assert.match(kotlin, /^import .*\.m_types\.T_Outcome_true$/m);
});

test("a named async function on a button click takes no signal it does not declare", context => {
  const result = compile(context, {
    "Home.tsx": screen("const save = async () => {};", "<button onClick={save}><span>{1}</span></button>"),
  });
  assert.deepEqual(result.errors, []);
  assert.doesNotMatch(result.kotlin(), /\{ signal -> save\(\) \}/);
});

test("an async function where the handler is synchronous is a Kiln error", context => {
  for (const [body, head] of [
    ["<input value=\"\" onInput={save} aria-label={\"x\"} />", ""],
    ["<input value=\"\" onInput={() => {}} onSubmit={async () => {}} aria-label={\"x\"} />", ""],
    ["<Row pick={save} />", "function Row(props: { pick: () => void }) { return <button onClick={props.pick}><span>{1}</span></button>; }"],
  ]) {
    for (const target of ["compose", "dom"]) {
      const result = compile(context, { "Home.tsx": screen("const save = async () => {};", body, head) }, target);
      assert.ok(result.errors.some(d => d.code === "KLOG0022"), `${target} ${body}: ${JSON.stringify(result.errors)}`);
    }
  }
});

const api = `export type Page = { next: string | null };
export async function load(): Promise<Page> {
  return { next: null };
}
export function forwarded(): Promise<Page> {
  return load();
}
`;

test("useQuery without type arguments takes the inferred type", context => {
  const result = compile(context, {
    "api.ts": api,
    "Home.tsx": screen(`const query = useQuery({ queryKey: ["a"], queryFn: async () => await load() });
  const feed = useInfiniteQuery({ queryKey: ["b"], initialPageParam: "", queryFn: async () => await load(), getNextPageParam: page => page.next });`,
      "<p>{query().data?.next ?? feed().pages[0].next}</p>",
      `import { useInfiniteQuery, useQuery } from "@plasma-media/kiln";\nimport { load } from "./api";`),
  });
  assert.deepEqual(result.errors, []);
  assert.doesNotMatch(result.kotlin(), /QueryResult<Any\?/);
  assert.match(result.kotlin(), /KilnUiQueryResult<T_Page>/);
});

test("useQuery whose data type cannot be inferred is a Kiln error with a hint", context => {
  const result = compile(context, {
    "Home.tsx": screen(`const query = useQuery({ queryKey: ["a"], queryFn: async () => { throw new Error("no"); } });`,
      "<p>{query().status}</p>", `import { useQuery } from "@plasma-media/kiln";`),
  });
  assert.ok(result.errors.some(d => d.code === "KLOG0014" && d.message.includes("useQuery<")), JSON.stringify(result.errors));
});

test("a function that returns a promise waits for it, with or without `async`", context => {
  const result = compile(context, {
    "api.ts": api,
    "Home.tsx": screen(`const query = useQuery<Page>({ queryKey: ["a"], queryFn: () => forwarded() });`,
      "<p>{query().status}</p>", `import { useQuery } from "@plasma-media/kiln";\nimport { forwarded, type Page } from "./api";`),
  });
  assert.deepEqual(result.errors, []);
  const kotlin = result.kotlin();
  assert.match(kotlin, /suspend fun forwarded\(\): T_Page/);
  assert.doesNotMatch(kotlin, /kilnLaunch(?:Detached|Deferred) \{ (?:load|forwarded)\(\)/);
});
