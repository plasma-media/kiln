// KILN-35: a name used above its place. The source, the web output and Kotlin give one result.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

export const POSITIVE_FIXTURES_35_ORDER: Positive34Fixture[] = [
  { id: "35_order_function_above", source: `
function f(n: number): string { const r = h(n); function h(k: number): string { return k > 0 ? g(k) : "z"; } function g(k: number): string { return h(k - 1) + String(k); } return r; }
export function run(): string { return f(3); }`, expected: "z123" },
  { id: "35_order_mutual", source: `
export function run(): string {
  function even(n: number): boolean { return n === 0 ? true : odd(n - 1); }
  const first = even(4);
  function odd(n: number): boolean { return n === 0 ? false : even(n - 1); }
  return String(first) + String(odd(3));
}`, expected: "truetrue" },
  { id: "35_order_const_from_handler", source: `
export function run(): string {
  const press = (): string => later(2);
  const later = (n: number): string => "n" + String(n);
  return press();
}`, expected: "n2" },
  { id: "35_order_nested_blocks", source: `
function pick(n: number): string {
  let out = "";
  if (n > 0) {
    out += inIf();
    function inIf(): string { return "i" + String(n); }
  }
  for (let i = 0; i < 2; i += 1) {
    out += inLoop();
    function inLoop(): string { return "f" + String(i); }
  }
  let w = 0;
  while (w < 1) {
    w += 1;
    out += inWhile();
    function inWhile(): string { return "w" + String(w); }
  }
  switch (n) {
    case 1:
      out += inCase();
      function inCase(): string { return "c"; }
      break;
    default:
      out += inDefault();
      function inDefault(): string { return "d"; }
      break;
  }
  return out;
}
export function run(): string { return pick(1) + "|" + pick(2); }`, expected: "i1f0f1w1c|i2f0f1w1d" },
  { id: "35_order_async_defaults", source: `
export async function run(): Promise<string> {
  const all = await outer(2);
  async function outer(n: number, tail = "."): Promise<string> {
    if (n === 0) return tail;
    const rest = await outer(n - 1);
    return String(n) + rest + label();
  }
  function label(suffix?: string): string { return suffix ?? "!"; }
  return all;
}`, expected: "21.!!", async: true },
  { id: "35_order_generic", source: `
export function run(): string {
  const first = twice("g");
  function twice<T>(a: T): T[] { return [a, a]; }
  return first.join("");
}`, expected: "gg" },
];
