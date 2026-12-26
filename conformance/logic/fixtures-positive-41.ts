// KILN-41: logical fixtures verifying TS, web JS, and Kotlin produce identical results.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

export const POSITIVE_FIXTURES_41: Positive34Fixture[] = [
  {
    id: "41_void_last_exprs",
    source: `
function num(): number { return 7; }
function runCb(fn: () => void): void { fn(); }
export function run(): string {
  const log: string[] = [];
  const callOpt = (cb?: () => void): void => {
    runCb(() => { log.push("a"); cb?.(); });
    runCb(() => cb?.());
  };
  let x = 0;
  const sideBool = (): boolean => { log.push("and"); return true; };
  callOpt(() => { log.push("opt"); });
  callOpt(undefined);
  runCb(() => { num(); });
  runCb(() => { true && sideBool(); });
  runCb(() => { true ? num() : 0; });
  runCb(() => { const s: string | undefined = undefined; s ?? String(num()); });
  runCb(() => { x = 3; });
  const retOpt = (cb?: () => void): void => { return cb?.(); };
  function fnRetOpt(cb?: () => void): void { return cb?.(); }
  retOpt(() => { log.push("ro"); });
  fnRetOpt(() => { log.push("fro"); });
  return log.join(",") + ":" + String(x);
}`,
    expected: "a,opt,opt,a,and,ro,fro:3",
  },
  {
    id: "41_void_async_await",
    source: `
async function fetchNum(): Promise<number> { return 9; }
export async function run(): Promise<string> {
  let seen = 0;
  const step = async (): Promise<void> => { seen += 1; await fetchNum(); };
  const retAwait = async (): Promise<void> => { seen += 1; return await (async () => { await fetchNum(); })(); };
  await step();
  await retAwait();
  return String(seen);
}`,
    expected: "2",
  },
  {
    id: "41_union_nullable_forms",
    source: `
type Src = { type: "saved" } | { type: "one"; id: string };
interface Holder { src: Src | null; opt?: Src; list: (Src | null)[]; }
interface Box<T> { value: T; }
function fromNull(s: Src | null): string { return s === null ? "nil" : s.type === "one" ? s.id : "saved"; }
function fromUndef(s: Src | undefined): string { return s === undefined ? "undef" : s.type === "one" ? s.id : "saved"; }
function fromOpt(s?: Src): string { return s === undefined ? "opt" : s.type === "one" ? s.id : "saved"; }
function fromBox(b: Box<Src | null>): string { return fromNull(b.value); }
function fromHolder(h: Holder): string { return fromNull(h.src) + fromOpt(h.opt) + String(h.list.length); }
function id<T>(x: T): T { return x; }
export function run(): string {
  const s: Src = { type: "one", id: "a" };
  return fromNull(s) + "|" + fromNull(null) + "|" + fromUndef(s) + "|" + fromOpt() + "|" + fromBox({ value: id<Src | null>(s) }) + "|" + fromHolder({ src: s, list: [s, null] });
}`,
    expected: "a|nil|a|opt|a|aopt2",
  },
  {
    id: "41_param_reassign",
    source: `
interface Box { a: number; b: string }
function plain(v: string | null): string {
  v = v ?? "def";
  return v;
}
function destructured({ a, b }: Box, [x, y]: [number, number]): string {
  a += 1;
  x = x * 2;
  return String(a + x + y) + b;
}
function withRest(...xs: number[]): number {
  xs = [9];
  return xs[0];
}
function withArrow(): string {
  const f = (n: number): number => { n += 10; return n; };
  const mapped = [1, 2].map((v, i) => { v += i; i += 1; return v + i; });
  return String(f(5)) + ":" + mapped.join(",");
}
function withForOf(): string {
  const m = new Map<string, number>([["a", 1], ["b", 2]]);
  let out = "";
  for (let [k, v] of m) {
    k = k.toUpperCase();
    v += 10;
    out += k + String(v);
  }
  return out;
}
function withCatch(): string {
  try {
    throw new Error("boom");
  } catch (e) {
    e = "caught";
    return String(e);
  }
}
function withClosure(v: number): number {
  const bump = (): void => { v += 3; };
  bump();
  bump();
  return v;
}
export function run(): string {
  return plain(null) + "|" + destructured({ a: 1, b: "q" }, [2, 3]) + "|" + String(withRest(1)) + "|" + withArrow() + "|" + withForOf() + "|" + withCatch() + "|" + String(withClosure(4));
}`,
    expected: "def|9q|9|15:2,5|A11B12|caught|10",
  },
  {
    id: "41_r1_unions",
    source: `
interface Xa { kind: "a"; a: number }
interface Xb { kind: "b"; b: number }
interface Xc { kind: "c"; c: number }
type AB = Xa | Xb;
type ABC = Xa | Xb | Xc;
type Res<T> = { ok: true; value: T } | { ok: false; err: string };
function readAB(v: AB | null): number { return v === null ? -1 : v.kind === "a" ? v.a : v.b; }
function readABC(v: ABC | null): number { return v === null ? -1 : v.kind === "c" ? v.c : v.kind === "a" ? v.a : v.b; }
function readRes(r: Res<string> | null): string { return r === null ? "-" : r.ok ? r.value : r.err; }
export function run(): string {
  const ab: AB = { kind: "a", a: 3 };
  const abc: ABC = { kind: "c", c: 5 };
  const r: Res<string> = { ok: true, value: "ok" };
  return String(readAB(ab)) + "|" + String(readAB(null)) + "|" + String(readABC(abc)) + "|" + readRes(r) + "|" + readRes(null);
}`,
    expected: "3|-1|5|ok|-",
  },
  {
    id: "41_r2_destr_assign",
    source: `
interface Obj { x: number; y?: number; label: string }
function swap(a: number, b: number): number {
  [a, b] = [b, a];
  return a - b;
}
function arrayTupleObj(obj: Obj): string {
  let a = 0;
  let b = 0;
  let rest: number[] = [];
  const src: number[] = [10];
  [a, b = 99] = src;
  const firstSum = a + b;
  [a, ...rest] = [1, 2, 3];
  const pair: [string, number] = ["ok", 7];
  let s = "";
  let n = 0;
  [s, n] = pair;
  const xs: number[] = [4, 5];
  [xs[0], xs[1]] = [xs[1], xs[0]];
  const d: Record<string, number> = { p: 1, q: 2 };
  [d["p"], d["q"]] = [d["q"], d["p"]];
  let x = 0;
  let y = 0;
  let label = "";
  ({ x, y = 5, label } = obj);
  let renamed = 0;
  ({ x: renamed } = obj);
  return s + ":" + String(firstSum) + ":" + String(a + n + rest.length + xs[0] + d["p"]) + ":" + label + String(x + y + renamed);
}
export function run(): string {
  return String(swap(1, 2)) + "|" + arrayTupleObj({ x: 3, label: "hi" });
}`,
    expected: "1|ok:109:17:hi11",
  },
  {
    // Program types named like Kotlin, Compose and Kiln types, two of one name from two modules,
    // imported under two paths and re-exported.
    id: "41_type_names",
    source: `
import type { Color, Modifier, Box, Dp, Pair, Alignment, KilnContext, KilnQueryOptions, List, Unit, Shape } from "./41_names_a";
import type { Color as Color2 } from "./41_names_a";
import type { Color as OtherColor, Box as OtherBox, KilnContext as OtherContext } from "./41_names_b";
import type { Paint, Box as ReBox } from "./41_names_re";
import { paint, other, area } from "./41_names_a";
import { tint } from "./41_names_b";

function box(b: Box): string { switch (b.kind) { case "full": return String(b.v); case "none": return "-"; } }
function otherBox(b: OtherBox): string { return b.kind === "full" ? b.s : "-"; }

export function run(): string {
  const color: Color = paint(2);
  const again: Color2 = color;
  const via: Paint = again;
  const second: OtherColor = tint("red");
  const mod: Modifier = { alpha: 1 };
  const full: ReBox = { kind: "full", v: 3 };
  const none: Box = other();
  const theirs: OtherBox = { kind: "full", s: "t" };
  const dp: Dp<number> = { value: 4 };
  const pair: Pair = { first: "p" };
  const align: Alignment = { kind: "left" };
  const context: KilnContext = { name: "n" };
  const theirContext: OtherContext = { n: 5 };
  const options: KilnQueryOptions = { v: "q" };
  const list: List<Color> = { items: [color, via] };
  const unit: Unit = { u: 6 };
  const shape: Shape = { kind: "circle", r: 7 };
  const first = \`\${color.size}|\${via.size}|\${second.name}|\${mod.alpha}|\${box(full)}|\${box(none)}|\${otherBox(theirs)}|\${dp.value}\`;
  return first + \`|\${pair.first}|\${align.kind}|\${context.name}|\${theirContext.n}|\${options.v}|\${list.items.length}|\${unit.u}|\${area(shape)}\`;
}`,
    expected: "2|2|red|1|3|-|t|4|p|left|n|5|q|2|6|7",
    extraFiles: {
      "41_names_a.ts": `
export interface Color { size: number }
export interface Modifier { alpha: number }
export type Box = { kind: "full"; v: number } | { kind: "none" };
export interface Dp<T> { value: T }
export type Pair = { first: string };
export type Alignment = { kind: "left" } | { kind: "right" };
export interface KilnContext { name: string }
export interface KilnQueryOptions { v: string }
export interface List<T> { items: T[] }
export interface Unit { u: number }
export type Shape = { kind: "circle"; r: number } | { kind: "rect" };
export function paint(n: number): Color { return { size: n }; }
export function other(): Box { return { kind: "none" }; }
export function area(s: Shape): number { return s.kind === "circle" ? s.r : 0; }
`,
      "41_names_b.ts": `
export interface Color { name: string }
export type Box = { kind: "full"; s: string } | { kind: "none" };
export interface KilnContext { n: number }
export function tint(name: string): Color { return { name }; }
`,
      "41_names_re.ts": `
export type { Color as Paint, Box } from "./41_names_a";
`,
    },
  },
];
