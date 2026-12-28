// KILN-81: a name of the author never collides with one which Kiln prints itself.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

const KILN = 'from "@plasma-media/kiln";\n';
const one = (id: string, source: string, expected: string, rest: Partial<Positive34Fixture> = {}): Positive34Fixture =>
  ({ id: `81_${id}`, source, expected, ...rest });

export const POSITIVE_FIXTURES_81: Positive34Fixture[] = [
  one("local_now", `let last = 0;
function pressedSoon(): boolean { const now = Date.now(); const soon = now - last < 150; last = now; return soon; }
export function run(): string { return String(pressedSoon()) + String(pressedSoon()); }`, "falsetrue"),
  one("function_now", `export function now(): number { return 2; }
export function run(): string { return String(now()) + "|" + String(Date.now()); }`, "2|1700000000000"),
  one("delay_parameter", `import { delay as wait } ${KILN}async function f(delay: number): Promise<number> { await wait(delay); return delay; }
export async function run(): Promise<string> { return String(await f(1)); }`, "1"),
  one("update_int", `import { int } ${KILN}export function run(): string { let intAdd = int(3); intAdd++; let int_ = int(1); int_ = int(intAdd + 1);
  let intSub = int(9); intSub--; return String(intAdd) + String(int_) + String(intSub); }`, "458"),
  one("import_alias", `import { now as clock } ${KILN}export function run(): string { const now = 5; return String(clock()) + "|" + String(now); }`,
    "1700000000000|5"),
  one("kiln_function", `let last = 0;
export function kilnNow(): number { return 4; }
export function run(): string { last = Date.now(); return String(kilnNow()) + "|" + String(last); }`, "4|1700000000000"),
  // A local of a function type wins over a function of the same name in Kotlin.
  one("function_values", `import { int, intAdd, type Int } ${KILN}export function run(): string {
  const kilnNow = (): number => 1;
  const listOf = (x: number): number => x + 1;
  const mutableListOf = (): number => 3;
  const run_ = (): number => 4;
  const error = (x: number): number => x;
  const kilnIntAdd = (a: Int, b: Int): Int => a;
  const list = [listOf(1), mutableListOf(), run_(), error(5), kilnNow()];
  let n = int(2);
  n = intAdd(n, int(3));
  list.push(Date.now() > 0 ? 1 : 0);
  return list.join() + "|" + String(n) + String(kilnIntAdd(int(7), int(1)));
}`, "2,3,4,5,1,1|57"),
  one("parameters", `function f(kilnNow: () => number, run: (x: number) => number): number { return run(kilnNow()) + Date.now() - Date.now(); }
export function run(): string { return String(f(() => 2, x => x * 3)); }`, "6"),
  one("top_level", `export function listOf(): string { return "a"; }
export function error(): string { return "b"; }
export function remember(): string { return "c"; }
export function Pair(): string { return "d"; }
export function coroutineScope(): string { return "e"; }
export function async_(): string { return "f"; }
export const setOf = (): string => "g";
export function kilnStringTrim(s: string): string { return s + "!"; }
export function run(): string { const t: [number, string] = [1, " x ".trim()]; return listOf() + error() + remember() + Pair() + coroutineScope() + async_() + setOf() + kilnStringTrim(t[1]); }`,
    "abcdefgx!"),
  one("catch_and_loops", `import { delay, int } ${KILN}export async function run(): Promise<string> {
  let out = "";
  try { throw new Error("x"); } catch (now) { out += "c"; }
  for (let now = 0; now < 2; now++) out += String(now);
  for (const kilnNow of [7]) out += String(kilnNow) + String(Date.now() > 0);
  const pair: [number, number] = [1, 2];
  const [now, delay_] = pair;
  const holder = { untrack: 3 };
  const { untrack } = holder;
  { const delay = async (x: number): Promise<number> => x; out += String(await delay(now + delay_ + untrack)); }
  await delay(1);
  return out + String([1].map(now => now + Date.now() - Date.now())[0]);
}`, "c017true61"),
  one("fields", `interface now { now: number; delay: string }
export function run(): string { const now = 3; const v: now = { now, delay: "d" }; const x: now = { ...v, now: v.now + 1 };
  return String(v.now) + v.delay + String(x.now) + String(Date.now() > 0); }`, "3d4true"),
  one("imported", `import { now, kilnNow, listOf as run_, kilnInt, run as go } from "./81_names";
export { kilnMonotonicNow } from "./81_names";
export function run(): string { return String(now()) + String(kilnNow()) + String(run_()) + String(kilnInt) + go() + "|" + String(Date.now()); }`,
    "12349r|1700000000000", { extraFiles: { "81_names.ts": `export function now(): number { return 1; }
export function kilnNow(): number { return 2; }
export function listOf(): number { return 3; }
export const kilnInt = 49;
export const run = (): string => "r";
export function kilnMonotonicNow(): number { return 5; }
` } }),
  // Globals which the web output names itself.
  one("globals", `export function run(): string {
  const Object = { a: 1 };
  const String_ = 0;
  const Math = 2.5;
  const Number = "7";
  const Array = [1];
  const Map = 1;
  const Set = 4;
  const Error = 5;
  return String(Math) + "," + String(Object.a) + "," + Number + "," + String(Array.length) + "," + String(Map) + "," + String(Set) + "," + String(Error) + "," + String(String_);
}
export function uses(): string { return ""; }`, "2.5,1,7,1,1,4,5,0"),
  // The generator writes a global the author did not: `String` of a log, `Number.parseInt`, `Array.from`.
  one("globals_printed", `export function run(): string {
  const String = "s";
  const Number = 2;
  const Array = 3;
  const m = new Map<string, number>([["a", 1]]);
  console.log(Number);
  let out = String + Number.toFixed(0) + Array.toFixed(0);
  out += parseInt("12", 10).toFixed(0);
  for (const [key, value] of m.entries()) out += key + value.toFixed(0);
  return out;
}`, "s2312a1|out:2\n|err:", { console: true }),
  one("globals_used", `function other(): string {
  const source: Record<string, number> = { k: 1 };
  const all = [Math.floor(2.5), Math.max(1, 3), Number.parseInt("12", 10), Array.from([1]).length];
  return all.join() + Object.keys(source).join();
}
export function run(): string { return other(); }`, "2,3,12,1k"),
];
