import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeLogicSources } from "../../logic/index.ts";

describe("logic profile analyzer", () => {
  it("accepts valid profile module with zero diagnostics and populates IR types, scopes, and effects", () => {
    const res = analyzeLogicSources({
      "sample.ts": `
import { int, intAdd, delay, now, type Int } from "@plasma-media/kiln";

export type Shape =
  | { kind: "circle"; radius: number }
  | { kind: "rect"; width: number; height: number };

export function area(s: Shape): number {
  switch (s.kind) {
    case "circle":
      return 3.14 * s.radius * s.radius;
    case "rect":
      return s.width * s.height;
  }
}

export async function waitAndCount(n: Int, signal: AbortSignal): Promise<Int> {
  let acc: Int = int(0);
  const step: Int = int(1);
  for (let i: Int = int(0); i < n; i = intAdd(i, step)) {
    await delay(1, signal);
    acc = intAdd(acc, step);
  }
  const t = now();
  return t >= 0 ? acc : int(0);
}
`,
    });
    assert.deepEqual(res.tsDiagnostics, []);
    assert.deepEqual(res.diagnostics, []);
    assert.equal(res.ir.modules.length, 1);
    const mod = res.ir.modules[0];
    assert.equal(mod.unions.length, 1);
    assert.equal(mod.unions[0].name, "Shape");
    assert.equal(mod.unions[0].discriminant, "kind");
    assert.equal(mod.unions[0].variants.length, 2);
    assert.equal(mod.functions.length, 2);
    const waitFn = mod.functions.find(f => f.name === "waitAndCount")!;
    assert.equal(waitFn.effects.async, true);
    assert.equal(waitFn.effects.cancellable, true);
    assert.equal(waitFn.effects.canThrow, true);
    assert.equal(waitFn.returnType.kind, "int");
  });

  it("rejects forbidden profile constructs with exact codes and positions", () => {
    const cases: [string, string, string][] = [
      ["class", `export class Foo { x = 1; }`, "KLOG0001"],
      ["this", `export function f() { return (this as unknown); }`, "KLOG0002"],
      ["getter", `export const o = { get x() { return 1; } };`, "KLOG0003"],
      ["loose eq", `export function f(a: number, b: number) { return a == b; }`, "KLOG0004"],
      ["string + number", `export function f(a: number) { return "x" + a; }`, "KLOG0005"],
      ["truthy number in if", `export function f(a: number) { if (a) return 1; return 0; }`, "KLOG0005"],
      ["any type", `export function f(x: any) { return x; }`, "KLOG0006"],
      ["as assertion", `export function f(x: unknown) { return x as number; }`, "KLOG0007"],
      ["non-null !", `export function f(x: number | null) { return x!; }`, "KLOG0007"],
      ["Proxy", `export function f() { return new Proxy({}, {}); }`, "KLOG0008"],
      ["eval", `export function f() { return eval("1+1"); }`, "KLOG0009"],
      ["dynamic import", `export async function f() { return await import("./x"); }`, "KLOG0010"],
      ["npm import", `import _ from "lodash"; export const x = 1;`, "KLOG0011"],
      ["untagged union", `export type Bad = string | number; export function f(x: Bad) { return 1; }`, "KLOG0012"],
      ["Date.parse", `export function f() { return Date.parse("2026-01-01"); }`, "KLOG0013"],
      ["var", `export function f() { var x = 1; return x; }`, "KLOG0014"],
      ["sort without cmp", `export function f(a: number[]) { return a.sort(); }`, "KLOG0015"],
      ["reduce without init", `export function f(a: number[]) { return a.reduce((x, y) => x + y); }`, "KLOG0015"],
      ["return in finally", `export function f() { try { return 1; } finally { return 2; } }`, "KLOG0017"],
    ];
    for (const [label, code, expectedCode] of cases) {
      const res = analyzeLogicSources({ "bad.ts": code });
      const found = res.diagnostics.find(d => d.code === expectedCode);
      assert.ok(found, `Expected ${expectedCode} for ${label}, got: ${JSON.stringify(res.diagnostics)}`);
      assert.equal(found.file, "bad.ts");
      assert.ok(found.line >= 1 && found.column >= 1);
    }
  });
});

describe("KILN-34: one class passed as another", () => {
  it("names every place which does it, not only the first of a pair of types", () => {
    const res = analyzeLogicSources({
      "m.ts": `interface Item { id: string }
interface Movie { id: string }
export function a(x: Item) { return x.id; }
export function one(m: Movie) { return a(m); }
export function two(m: Movie) { return a(m); }
export function three(ms: Movie[]): Item[] { return ms; }
`,
    });
    assert.deepEqual(res.diagnostics.map(d => `${d.code} ${d.line}`), ["KLOG0014 4", "KLOG0014 5", "KLOG0014 6"]);
  });
});
