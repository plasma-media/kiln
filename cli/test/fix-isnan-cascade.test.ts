import assert from "node:assert/strict";
import test from "node:test";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";

// KILN-19a пункт 4: одна причина — одна ошибка. Встроенная функция вне каталога в условии
// даёт KLOG0023, каскадный KLOG0005 (не-булево условие) не добавляется.
test("KILN-19a/4: isNaN в условии — только KLOG0023, без каскада KLOG0005", () => {
  const res = analyzeLogicSources({
    "isnan_cond.ts": `export function f(x: number): number { return isNaN(x) ? 1 : 0; }`,
  });
  assert.deepEqual(res.tsDiagnostics, []);
  const codes = res.diagnostics.map(d => d.code);
  assert.deepEqual(codes, ["KLOG0023"], `ожидался ровно один KLOG0023, получено: ${JSON.stringify(res.diagnostics)}`);
  assert.ok(!res.diagnostics.some(d => d.code === "KLOG0005"), "каскадный KLOG0005 не должен появляться");
});

test("KILN-19a/4: настоящее не-булево условие по-прежнему даёт KLOG0005 (каскад не подавлен зря)", () => {
  const res = analyzeLogicSources({
    "coerce_cond.ts": `export function f(x: number): number { return x ? 1 : 0; }`,
  });
  assert.deepEqual(res.tsDiagnostics, []);
  assert.ok(res.diagnostics.some(d => d.code === "KLOG0005"), "KLOG0005 для не-булевого условия сохраняется");
  assert.ok(!res.diagnostics.some(d => d.code === "KLOG0023"), "без встроенной функции KLOG0023 не появляется");
});

test("KILN-19a/4: встроенная функция вне каталога в условии if — только KLOG0023", () => {
  const res = analyzeLogicSources({
    "isnan_if.ts": `export function f(x: number): number { if (isNaN(x)) return 1; return 0; }`,
  });
  assert.deepEqual(res.tsDiagnostics, []);
  const codes = res.diagnostics.map(d => d.code);
  assert.deepEqual(codes, ["KLOG0023"]);
});