// KILN-41 R1: named unions with common members declare and compile independently;
// only use-site flows between distinct union types report a diagnostic with a hint at that site.
// Also covers AB | null next to ABC, two aliases with identical members in different files, and generic unions.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-r1-"));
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

test("KILN-41 R1: declaring AB = Xa|Xb and ABC = Xa|Xb|Xc (same/different files) + AB|null builds cleanly", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "base.ts": `
export interface Xa { kind: "a"; a: number }
export interface Xb { kind: "b"; b: number }
export interface Xc { kind: "c"; c: number }
export type AB = Xa | Xb;
`,
    "wide.ts": `
import type { Xa, Xb, Xc, AB } from "./base";
export type ABC = Xa | Xb | Xc;
export function readAB(v: AB | null): number {
  if (v === null) return -1;
  return v.kind === "a" ? v.a : v.b;
}
export function readABC(v: ABC | null): number {
  if (v === null) return -1;
  return v.kind === "c" ? v.c : v.kind === "a" ? v.a : v.b;
}
`,
    "Home.tsx": `
import { readAB, readABC } from "./wide";
import type { AB } from "./base";
import type { ABC } from "./wide";
export function Home() {
  const ab: AB = { kind: "a", a: 1 };
  const abc: ABC = { kind: "c", c: 2 };
  return <div>{String(readAB(ab) + readABC(abc))}</div>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  assert.doesNotMatch(code, /\bUnion_\d+\b/, `unexpected anonymous union:\n${code}`);
  assert.match(code, /fun readAB\(v: T_AB\?\): Double/);
  assert.match(code, /fun readABC\(v: T_ABC\?\): Double/);
});

test("KILN-41 R1: two aliases with the same members in different files each resolve to their imported alias", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "items.ts": `
export interface Xa { kind: "a"; a: number }
export interface Xb { kind: "b"; b: number }
`,
    "a.ts": `
import type { Xa, Xb } from "./items";
export type Alpha = Xa | Xb;
export function readAlpha(v: Alpha | null): number {
  if (v === null) return 0;
  return v.kind === "a" ? v.a : v.b;
}
`,
    "b.ts": `
import type { Xa, Xb } from "./items";
export type Beta = Xa | Xb;
export function readBeta(v: Beta | null): number {
  if (v === null) return 0;
  return v.kind === "a" ? v.a : v.b;
}
`,
    "useBeta.ts": `
import { readBeta, type Beta } from "./b";
export function callBeta(v: Beta | null): number {
  return readBeta(v);
}
`,
    "Home.tsx": `
import { readAlpha, type Alpha } from "./a";
import { callBeta } from "./useBeta";
import type { Beta } from "./b";
export function Home() {
  const a: Alpha = { kind: "a", a: 1 };
  const b: Beta = { kind: "b", b: 2 };
  return <div>{String(readAlpha(a) + callBeta(b))}</div>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  assert.doesNotMatch(code, /\bUnion_\d+\b/);
  assert.match(code, /fun readAlpha\(v: T_Alpha\?\): Double/);
  assert.match(code, /fun readBeta\(v: T_Beta\?\): Double/);
  assert.match(code, /fun callBeta\(v: T_Beta\?\): Double/);
});

test("KILN-41 R1: generic union Res<T> | null reuses Res<T> and casts with type arguments", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "types.ts": `export type Res<T> = { ok: true; value: T } | { ok: false; err: string };`,
    "api.ts": `
import type { Res } from "./types";
export function readRes(r: Res<string> | null): string {
  if (r === null) return "-";
  return r.ok ? r.value : r.err;
}
`,
    "Home.tsx": `
import { readRes } from "./api";
import type { Res } from "./types";
export function Home() {
  const r: Res<string> = { ok: true, value: "hi" };
  return <div>{readRes(r)}</div>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  assert.doesNotMatch(code, /\bUnion_\d+\b/, `anonymous Union_N for generic union:\n${code}`);
  assert.match(code, /fun readRes\(r: T_Res<String>\?\): String/);
  assert.match(code, /as T_Res_true<String>/);
});

const FLOW_CASES: Record<string, string> = {
  "argument": `export function run(ab: AB): number { return takeABC(ab); }`,
  "assignment": `export function run(ab: AB): number { let w: ABC = { kind: "c", c: 0 }; w = ab; return takeABC(w); }`,
  "return": `export function run(ab: AB): ABC { return ab; }`,
  "field": `export function run(ab: AB): number { const h: { v: ABC } = { v: ab }; return takeABC(h.v); }`,
  "array element": `export function run(ab: AB): number { const xs: ABC[] = [ab]; return takeABC(xs[0]); }`,
  "conditional joining both": `export function run(flag: boolean, ab: AB, abc: ABC): string { const x = flag ? ab : abc; return x.kind; }`,
  "narrowed ABC passed as AB": `export function run(abc: ABC): number { if (abc.kind !== "c") return takeAB(abc); return 0; }`,
};

for (const [label, body] of Object.entries(FLOW_CASES)) {
  test(`KILN-41 R1: cross-union flow (${label}) reports KLOG0014 with hint at the use site`, context => {
    const { composeErrors, domErrors } = compile(context, {
      "m.ts": `
export interface Xa { kind: "a"; a: number }
export interface Xb { kind: "b"; b: number }
export interface Xc { kind: "c"; c: number }
export type AB = Xa | Xb;
export type ABC = Xa | Xb | Xc;
function takeAB(v: AB): number { return v.kind === "a" ? v.a : v.b; }
function takeABC(v: ABC): number { return v.kind === "c" ? v.c : 0; }
${body}
`,
      "Home.tsx": `import { run } from "./m";\nexport function Home() { return <div>{String(run !== null)}</div>; }\n`,
    });
    for (const [name, errs] of [["compose", composeErrors], ["dom", domErrors]] as const) {
      assert.ok(errs.some(d => d.code === "KLOG0014" && d.line === 9 && /Hint:/.test(d.message)),
        `${label} (${name}): expected KLOG0014 with Hint on line 9, got ${JSON.stringify(errs)}`);
    }
  });
}
