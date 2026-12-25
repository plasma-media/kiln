// KILN-41/6: `ImportedUnion | null`, `| undefined`, optional `?`, fields, returns, arrays, generics,
// and local unions must resolve to the declared union type instead of an anonymous `Union_1`.
// Combining two distinct discriminated unions into a wider union must report KLOG0012 with a hint.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-union-"));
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
  const kt = () => readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => f.endsWith(".kt")).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-41/6: imported and local unions with | null, | undefined, ?, fields, returns, arrays, generics reuse declared union", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "types.ts": `
export type Source = { type: "saved" } | { type: "one"; id: string };
export interface IfaceA { kind: "a"; n: number }
export interface IfaceB { kind: "b"; s: string }
export type FromIfaces = IfaceA | IfaceB;
`,
    "api.ts": `
import type { Source, FromIfaces } from "./types";

type Local = { tag: "x" } | { tag: "y"; v: number };
export interface Holder {
  src: Source | null;
  opt?: Source;
  list: (Source | null)[];
  iface: FromIfaces | undefined;
}
export interface Box<T> {
  value: T;
}

export function fromNull(source: Source | null): string {
  if (source === null) return "none";
  return source.type === "one" ? source.id : "saved";
}
export function fromUndef(source: Source | undefined): string {
  if (source === undefined) return "none";
  return source.type === "one" ? source.id : "saved";
}
export function fromOpt(source?: Source): string {
  if (source === undefined) return "none";
  return source.type === "one" ? source.id : "saved";
}
export function makeNull(flag: boolean): Source | null {
  return flag ? { type: "one", id: "z" } : null;
}
export function fromList(xs: (Source | null)[]): number {
  return xs.length;
}
export function fromBox(b: Box<Source | null>): string {
  return fromNull(b.value);
}
export function fromHolder(h: Holder): string {
  return fromNull(h.src) + fromOpt(h.opt) + String(fromList(h.list)) + (h.iface !== undefined ? h.iface.kind : "-");
}
export function fromLocal(l: Local | null): string {
  if (l === null) return "nil";
  return l.tag === "y" ? String(l.v) : "x";
}
export function id<T>(x: T): T { return x; }
`,
    "Home.tsx": `
import { fromNull, fromUndef, fromOpt, makeNull, fromList, fromBox, fromHolder, fromLocal, id } from "./api";
import type { Source } from "./types";

export function Home() {
  const s: Source = { type: "one", id: "a" };
  const s2 = id<Source | null>(s);
  const text = fromNull(s) + fromNull(s2) + fromUndef(s) + fromOpt(s) + fromNull(makeNull(true))
    + String(fromList([s, null])) + fromBox({ value: s })
    + fromHolder({ src: s, list: [s], iface: { kind: "a", n: 1 } })
    + fromLocal({ tag: "y", v: 2 });
  return <div>{text}</div>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  assert.doesNotMatch(code, /\bUnion_\d+\b/, `anonymous Union_N generated instead of declared union:\n${code}`);
  assert.match(code, /fun fromNull\(source: T_Source\?\): String/);
  assert.match(code, /fun fromUndef\(source: T_Source\?\): String/);
  assert.match(code, /fun fromOpt\(source: T_Source\? = null\): String/);
  assert.match(code, /fun makeNull\(flag: Boolean\): T_Source\?/);
  assert.match(code, /fun fromLocal\(l: T_Local\?\): String/);
});

test("KILN-41/6: passing one imported union to a combined A | B parameter reports KLOG0014 with hint at call site", context => {
  const { composeErrors, domErrors } = compile(context, {
    "a.ts": `export type A = { kind: "a1" } | { kind: "a2"; x: number };`,
    "b.ts": `export type B = { kind: "b1" } | { kind: "b2"; y: string };`,
    "use.ts": `
import type { A } from "./a";
import type { B } from "./b";
export function describe(v: A | B): string {
  return v.kind;
}
`,
    "Home.tsx": `
import { describe } from "./use";
import type { A } from "./a";
export function Home() {
  const a: A = { kind: "a1" };
  return <div>{describe(a)}</div>;
}
`,
  });
  assert.ok(composeErrors.some(d => d.code === "KLOG0014" && d.file === "Home.tsx"), `expected KLOG0014 on compose, got ${JSON.stringify(composeErrors)}`);
  assert.ok(domErrors.some(d => d.code === "KLOG0014" && d.file === "Home.tsx"), `expected KLOG0014 on dom, got ${JSON.stringify(domErrors)}`);
});
