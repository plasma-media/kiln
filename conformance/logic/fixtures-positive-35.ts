// KILN-35/1: a generic arrow which is only called is a Kotlin `fun`.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

export const POSITIVE_FIXTURES_35: Positive34Fixture[] = [
  { id: "35_generic_module", source: `
export const pair = <T>(a: T): T[] => [a, a];
export function run(): string { return early("z") + "|" + pair("x").join() + pair(2).join(); }
const early = <T,>(a: T): string => pair(a).length > 1 ? "two" : "one";`, expected: "two|x,x2,2" },
  { id: "35_generic_several_optional_bound", source: `
const pick = <A, B>(a: A, b?: B, n = 2): A => a;
const tag = <T extends string>(x: T): string => x;
export function run(): string {
  return pick("a") + pick("b", 1) + pick("c", true, 3) + tag("q") + ["r", "s"].map(tag).join();
}`, expected: "abcqr,s" },
  { id: "35_generic_async", source: `
const load = async <T,>(x: T): Promise<T> => x;
async function use(f: (x: string) => Promise<string>): Promise<string> { return await f("u"); }
export async function run(): Promise<string> {
  const all = await Promise.all(["b", "c"].map(load));
  return (await load("a")) + all.join() + (await use(load));
}`, expected: "ab,cu", async: true },
  { id: "35_generic_local", source: `
function twice(seed: string): string {
  let calls = 0;
  const self = <T,>(a: T, k: number): T => k > 0 ? self(a, k - 1) : a;
  const count = <T,>(a: T): T => { calls += 1; return a; };
  function inner<T>(a: T): T { return count(a); }
  return self(inner(seed), 2) + inner("!") + String(calls);
}
export function run(): string { return twice("s"); }`, expected: "s!2" },
  { id: "35_generic_as_value", source: `
const same = <T,>(a: T): T => a;
function apply(f: (n: number) => number): number { return f(1); }
const opt = <T,>(a: T, b?: number): T => a;
type Box = { f: (s: string) => string };
export function run(): string {
  const local = <T,>(a: T): T => a;
  function inner<T>(a: T): T { return a; }
  const g: (n: number) => number = same;
  const list: ((s: string) => string)[] = [same, local, inner];
  const box: Box = { f: same };
  const short: { same: (s: string) => string } = { same };
  const narrow: (s: string) => string = opt;
  return String(apply(same) + apply(inner) + g(2)) + [3, 4].map(same).join() + ["m"].map(local).join() + ["n"].map(inner).join() +
    list.map(f => f("k")).join("") + box.f("b") + short.same("h") + narrow("o");
}`, expected: "43,4mnkkkbho" },
  { id: "35_generic_other_file", source: `
import { pair, one as first } from "./35_generic_lib";
export function run(): string { return pair("x").join() + first("y") + ["z"].map(first).join(); }`, extraFiles: {
    "35_generic_lib.ts": "export const pair = <T,>(a: T): T[] => [a, a];\nconst one = <T,>(a: T): T => a;\nexport { one };",
  }, expected: "x,xyz" },
];
