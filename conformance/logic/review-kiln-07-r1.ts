/**
 * Proving probes for KILN-07-R1 compiler findings (F4, F7).
 * Run with: node --test conformance/logic/review-kiln-07-r1.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";

test("F4: unsupported DOM Headers methods (forEach/entries/append) escape KLOG0020 and emit invalid code", () => {
  const res = analyzeLogicSources({
    "test.ts": `export async function f(u: string) { const r = await fetch(u); r.headers.forEach(() => {}); return r.headers.get("x"); }`,
  });
  // Defect: analyzer produces 0 diagnostics instead of KLOG0020.
  assert.equal(res.diagnostics.length, 0);
  const kt = emitKotlinModule(res.ir.modules[0]).code;
  const js = emitJsModule(res.ir.modules[0]).code;
  assert.match(kt, /r\.headers\.forEach\(/);
  assert.match(js, /r\.headers\.forEach\(/);
});

test("F7: valid unannotated const fetch init object is falsely rejected with KLOG0020", () => {
  const res = analyzeLogicSources({
    "test.ts": `export async function f(u: string) { const opts = { method: "POST", body: "hi" }; return await fetch(u, opts); }`,
  });
  // Defect: structurally valid KilnFetchInit variable triggers KLOG0020.
  assert.equal(res.diagnostics.length, 1);
  assert.equal(res.diagnostics[0].code, "KLOG0020");
});
