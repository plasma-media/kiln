export interface NegativeFixture {
  id: string;
  source: string;
  code: string;
  line: number;
  column: number;
}

export const NEGATIVE_FIXTURES: NegativeFixture[] = [
  { id: "01_class_decl", source: `export class A { x = 1; }`, code: "KLOG0001", line: 1, column: 1 },
  { id: "02_class_expr", source: `export const A = class { x = 1; };`, code: "KLOG0001", line: 1, column: 18 },
  { id: "03_interface_extends", source: `interface A { x: number }\nexport interface B extends A { y: number }`, code: "KLOG0001", line: 2, column: 20 },
  { id: "04_this_keyword", source: `export function f() {\n  return this;\n}`, code: "KLOG0002", line: 2, column: 10 },
  { id: "05_getter", source: `export const obj = {\n  get x() { return 1; }\n};`, code: "KLOG0003", line: 2, column: 3 },
  { id: "06_setter", source: `export const obj = {\n  set x(v: number) {}\n};`, code: "KLOG0003", line: 2, column: 3 },
  { id: "07_eq_loose", source: `export function f(a: number, b: number) {\n  return a == b;\n}`, code: "KLOG0004", line: 2, column: 12 },
  { id: "08_neq_loose", source: `export function f(a: number, b: number) {\n  return a != b;\n}`, code: "KLOG0004", line: 2, column: 12 },
  { id: "09_coerce_str_num", source: `export function f(n: number) {\n  return "v=" + n;\n}`, code: "KLOG0005", line: 2, column: 10 },
  { id: "10_coerce_num_str", source: `export function f(n: number) {\n  return n + "px";\n}`, code: "KLOG0005", line: 2, column: 10 },
  { id: "11_coerce_truthy_if", source: `export function f(n: number) {\n  if (n) return 1;\n  return 0;\n}`, code: "KLOG0005", line: 2, column: 7 },
  { id: "12_coerce_truthy_while", source: `export function f(s: string) {\n  while (s) return 1;\n  return 0;\n}`, code: "KLOG0005", line: 2, column: 10 },
  { id: "13_coerce_truthy_not", source: `export function f(n: number) {\n  return !n;\n}`, code: "KLOG0005", line: 2, column: 11 },
  { id: "14_coerce_truthy_and", source: `export function f(a: string, b: boolean) {\n  return a && b;\n}`, code: "KLOG0005", line: 2, column: 10 },
  { id: "15_coerce_truthy_ternary", source: `export function f(x: string | null) {\n  return x ? 1 : 0;\n}`, code: "KLOG0005", line: 2, column: 10 },
  { id: "16_coerce_unary_plus_str", source: `export function f(s: string) {\n  return +s;\n}`, code: "KLOG0005", line: 2, column: 10 },
  { id: "17_any_param", source: `export function f(x: any) {\n  return 1;\n}`, code: "KLOG0006", line: 1, column: 22 },
  { id: "18_any_var", source: `export function f() {\n  const x: any = 1;\n  return x;\n}`, code: "KLOG0006", line: 2, column: 12 },
  { id: "19_as_assertion", source: `export function f(x: unknown) {\n  return x as number;\n}`, code: "KLOG0007", line: 2, column: 10 },
  { id: "20_non_null_bang", source: `export function f(x: string | null) {\n  return x!;\n}`, code: "KLOG0007", line: 2, column: 10 },
  { id: "21_proxy", source: `export function f() {\n  return new Proxy({}, {});\n}`, code: "KLOG0008", line: 2, column: 10 },
  { id: "22_eval", source: `export function f() {\n  return eval("1 + 1");\n}`, code: "KLOG0009", line: 2, column: 10 },
  { id: "23_new_function", source: `export function f() {\n  return new Function("return 1");\n}`, code: "KLOG0009", line: 2, column: 10 },
  { id: "24_dynamic_import", source: `export async function f() {\n  return await import("./other");\n}`, code: "KLOG0010", line: 2, column: 16 },
  { id: "25_npm_import", source: `import { map } from "lodash";\nexport const x = 1;`, code: "KLOG0011", line: 1, column: 21 },
  { id: "26_untagged_union_prim", source: `export type Bad = string | number;\nexport function f(x: Bad) { return 1; }`, code: "KLOG0012", line: 1, column: 1 },
  { id: "27_untagged_union_obj", source: `export type Bad = { a: number } | { b: string };\nexport function f(x: Bad) { return 1; }`, code: "KLOG0012", line: 1, column: 1 },
  { id: "28_date_new", source: `export function f() {\n  return new Date();\n}`, code: "KLOG0013", line: 2, column: 10 },
  { id: "29_date_parse", source: `export function f() {\n  return Date.parse("2026-12-21");\n}`, code: "KLOG0013", line: 2, column: 10 },
  { id: "30_var_decl", source: `export function f() {\n  var x = 1;\n  return x;\n}`, code: "KLOG0014", line: 2, column: 3 },
  { id: "31_for_in", source: `export function f(o: { a: number }) {\n  for (const k in o) { return k; }\n  return "";\n}`, code: "KLOG0014", line: 2, column: 3 },
  { id: "32_sort_no_cmp", source: `export function f(a: number[]) {\n  return a.sort();\n}`, code: "KLOG0015", line: 2, column: 10 },
  { id: "33_reduce_no_init", source: `export function f(a: number[]) {\n  return a.reduce((x, y) => x + y);\n}`, code: "KLOG0015", line: 2, column: 10 },
  { id: "34_non_exhaustive_switch", source: `type S = { kind: "a"; x: number } | { kind: "b"; y: string };\nexport function f(s: S): number {\n  switch (s.kind) {\n    case "a": return s.x;\n  }\n  return 0;\n}`, code: "KLOG0016", line: 3, column: 3 },
  { id: "35_return_in_finally", source: `export function f(): number {\n  try {\n    return 1;\n  } finally {\n    return 2;\n  }\n}`, code: "KLOG0017", line: 5, column: 5 },
  { id: "36_switch_fallthrough", source: `export function f(x: number): number {\n  let n = 0;\n  switch (x) {\n    case 1: n += 1;\n    case 2: n += 2; break;\n    default: break;\n  }\n  return n;\n}`, code: "KLOG0014", line: 4, column: 5 },
  { id: "37_stored_promise_r1_microtasks", source: `async function tick(): Promise<number> { return 1; }\nasync function step(log: string[]): Promise<void> { log.push("start"); await tick(); log.push("resume"); }\nexport async function run(): Promise<string> {\n  const a: string[] = [];\n  const p = step(a);\n  a.push("caller");\n  await p;\n  return a.join("|");\n}`, code: "KLOG0014", line: 5, column: 9 },
  { id: "38_missing_abort_signal_r1_late_abort", source: `import { delay, withAbort } from "@kiln/logic";\nexport async function work(s: AbortSignal): Promise<string> {\n  return await withAbort<string>(s, async (): Promise<string> => {\n    await delay(60);\n    return "late";\n  });\n}`, code: "KLOG0015", line: 4, column: 5 },
];
