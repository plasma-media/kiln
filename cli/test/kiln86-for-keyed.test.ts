// KILN-86: `keyed` in For and VirtualList is decided by its value/type, not syntactic form.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-86-keyed-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const compose = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(out, "compose") });
  const dom = build({ config: join(root, "kiln.config.json"), target: "dom", out: join(out, "dom") });
  const kt = (pattern: RegExp) => readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => pattern.test(f)).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-86: For and VirtualList keyed by function name, prop, import, arity, and boolean constants", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "keys.ts": `
export interface Item { id: string; num: number; title: string }
export function impFn(item: Item): string { return item.id; }
export const impArrow = (item: Item): string => item.id;
export function impOpt(item: Item, prefix = "k"): string { return prefix + item.id; }
`,
    "re.ts": `
export { impFn, impArrow, impOpt, type Item } from "./keys";
export { impFn as aliasFn } from "./keys";
`,
    "App.tsx": `
import { For, VirtualList, createSignal } from "@plasma-media/kiln";
import { aliasFn, impArrow, impFn, impOpt, type Item } from "./re";

function modFn(item: Item): string { return item.id; }
const modArrow = (item: Item): string => item.id;
const zeroKey = (): string => "only";
const optIdx = (item: Item, idx?: number): string => item.id + String(idx ?? 0);
const K_FALSE = false;
const K_TRUE = true;

function Child(props: { items: Item[]; keyOf: (item: Item) => string }) {
  return <div>
    <For each={props.items} keyed={props.keyOf}>{item => <p>{item().title}</p>}</For>
    <VirtualList items={props.items} keyed={props.keyOf}>{item => <p>{item().title}</p>}</VirtualList>
  </div>;
}

export function App() {
  const [items] = createSignal<Item[]>([{ id: "a", num: 1, title: "A" }]);
  const localArrow = (item: Item): string => item.id;
  function localFn(item: Item): string { return item.id; }
  return <div>
    <For each={items()} keyed={modFn}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={modArrow}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={localArrow}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={localFn}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={impFn}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={aliasFn}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={impArrow}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={impOpt}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={optIdx}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={zeroKey}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={item => item.id}>{item => <p>{item().title}</p>}</For>
    <For each={items()} keyed={K_FALSE}>{(item, idx) => <p>{item().title + String(idx)}</p>}</For>
    <For each={items()} keyed={false}>{(item, idx) => <p>{item().title + String(idx)}</p>}</For>
    <For each={items()} keyed={K_TRUE}>{(item, idx) => <p>{item.title + String(idx())}</p>}</For>
    <For each={items()} keyed={true}>{(item, idx) => <p>{item.title + String(idx())}</p>}</For>
    <For each={items()} keyed>{(item, idx) => <p>{item.title + String(idx())}</p>}</For>
    <For each={items()}>{(item, idx) => <p>{item.title + String(idx())}</p>}</For>
    <For each={items()} keyed={undefined}>{(item, idx) => <p>{item.title + String(idx())}</p>}</For>
    <Child items={items()} keyOf={modFn} />
    <VirtualList items={items()} keyed={impOpt}>{item => <p>{item().title}</p>}</VirtualList>
    <VirtualList items={items()} keyed={zeroKey}>{item => <p>{item().title}</p>}</VirtualList>
  </div>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt(/Screen_App\.kt$/);
  // Only the 5 identity-keyed For calls (K_TRUE, true, bare keyed, omitted, undefined) should use kilnUiIdentity.
  const identityCalls = code.match(/kilnUiIdentity\(__item\)/g) ?? [];
  assert.equal(identityCalls.length, 5, `expected 5 kilnUiIdentity(__item) calls, got ${identityCalls.length}`);
  // Only the 2 positional For calls (K_FALSE, false) should use `-> __index }`.
  const positionalCalls = code.match(/selector = \{ __item, __index -> __index \}/g) ?? [];
  assert.equal(positionalCalls.length, 2, `expected 2 positional For calls, got ${positionalCalls.length}`);
  // Adapted optional-param and 0-arg selectors must pass null / drop arg instead of raw function ref (in both For and VirtualList).
  assert.match(code, /u_impOpt\(__p\d+_0, null\)/);
  assert.match(code, /u_optIdx\(__p\d+_0, null\)/);
  assert.match(code, /u_zeroKey\(\)/);
  assert.doesNotMatch(code, /::u_impOpt\b/, "VirtualList/For must adapt optional-param function instead of emitting raw ::u_impOpt");
  assert.doesNotMatch(code, /=\s*u_zeroKey\b/, "VirtualList/For must adapt 0-arg function instead of emitting raw u_zeroKey");
});

test("KILN-86: unsupported keyed forms fail build cleanly instead of emitting broken Kotlin", context => {
  // 1. Required 2nd parameter `(item, index)` is rejected by TS overload check.
  const twoReq = compile(context, {
    "App.tsx": `
import { For, createSignal } from "@plasma-media/kiln";
interface Item { id: string; title: string }
const withIdx = (item: Item, index: number) => item.id + String(index);
export function App() {
  const [items] = createSignal<Item[]>([]);
  return <For each={items()} keyed={withIdx}>{item => <p>{item().title}</p>}</For>;
}
`,
  });
  assert.ok(twoReq.composeErrors.length > 0, "required (item, index) must fail build");

  // 2. Non-literal boolean `props.flag` on For is rejected.
  const dynBool = compile(context, {
    "App.tsx": `
import { For, createSignal } from "@plasma-media/kiln";
interface Item { id: string; title: string }
export function App(props: { flag: boolean }) {
  const [items] = createSignal<Item[]>([]);
  return <For each={items()} keyed={props.flag}>{item => <p>{item.title}</p>}</For>;
}
`,
  });
  assert.ok(dynBool.composeErrors.length > 0, "dynamic boolean keyed must fail build");

  // 3. Static duplicate key check respects forKeyMode (positional const K = false allows duplicates, identity catches them).
  const dupPos = compile(context, {
    "App.tsx": `
import { For } from "@plasma-media/kiln";
const POS = false;
export function App() {
  return <For each={["a", "a"]} keyed={POS}>{(item, idx) => <p>{item() + String(idx)}</p>}</For>;
}
`,
  });
  assert.deepEqual(dupPos.composeErrors, []);

  const dupId = compile(context, {
    "App.tsx": `
import { For } from "@plasma-media/kiln";
const ID = true;
export function App() {
  return <For each={["a", "a"]} keyed={ID}>{item => <p>{item}</p>}</For>;
}
`,
  });
  assert.ok(dupId.composeErrors.some(d => d.code === "K201"), "const ID = true with duplicate static keys must report K201");
});
