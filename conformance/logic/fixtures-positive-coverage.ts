import type { PositiveFixture } from "./fixtures-positive.ts";

export const POSITIVE_FIXTURES_COVERAGE: PositiveFixture[] = [
  {
    id: "cov_300_setInterval_clearInterval",
    source: "export function run(): string {\n  const id = setInterval(() => {}, 100);\n  clearInterval(id);\n  return \"ok\";\n}",
    expected: "ok",
  },
  {
    id: "cov_301_json_stringify",
    source: "export function run(): string {\n  const obj: { a: number; b: string } = { a: 1, b: \"x\" };\n  return JSON.stringify(obj);\n}",
    expected: "{\"a\":1,\"b\":\"x\"}",
  },
  {
    id: "cov_302_math_log",
    source: "export function run(): string {\n  return String(Math.log(Math.E));\n}",
    expected: "1",
  },
  {
    id: "cov_303_math_exp",
    source: "export function run(): string {\n  return String(Math.exp(0));\n}",
    expected: "1",
  },
  {
    id: "cov_304_math_E",
    source: "export function run(): string {\n  return String(Math.E);\n}",
    expected: "2.718281828459045",
  },
  {
    id: "cov_305_math_LN2",
    source: "export function run(): string {\n  return String(Math.LN2);\n}",
    expected: "0.6931471805599453",
  },
  {
    id: "cov_306_math_LN10",
    source: "export function run(): string {\n  return String(Math.LN10);\n}",
    expected: "2.302585092994046",
  },
  {
    id: "cov_307_math_SQRT2",
    source: "export function run(): string {\n  return String(Math.SQRT2);\n}",
    expected: "1.4142135623730951",
  },
  {
    id: "cov_308_number_neg_inf",
    source: "export function run(): string {\n  return String(Number.NEGATIVE_INFINITY);\n}",
    expected: "-Infinity",
  },
  {
    id: "cov_309_error_message",
    source: "export function run(): string {\n  const e = new Error(\"boom\");\n  return e.message;\n}",
    expected: "boom",
  },
  {
    id: "cov_310_array_forEach",
    source: "export function run(): string {\n  const a = [1, 2, 3];\n  const out: string[] = [];\n  a.forEach(x => out.push(String(x)));\n  return out.join(\",\");\n}",
    expected: "1,2,3",
  },
  {
    id: "cov_311_abort_throwIfAborted_ok",
    source: "export function run(): string {\n  const ac = new AbortController();\n  ac.signal.throwIfAborted();\n  return \"ok\";\n}",
    expected: "ok",
  },
];
