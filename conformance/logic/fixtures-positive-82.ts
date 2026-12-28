// KILN-82: optional / nullable function types whose return type is itself nullable.
import type { PositiveFixture } from "./fixtures-positive.ts";

const one = (id: string, source: string, expected: string, rest: Partial<PositiveFixture> = {}): PositiveFixture =>
  ({ id: `82_${id}`, source, expected, ...rest });

export const POSITIVE_FIXTURES_82: PositiveFixture[] = [
  one("optional_fn_param", `
function callOpt(fn?: () => string | undefined): string {
  const present = fn !== undefined ? "y" : "n";
  return present + ":" + (fn?.() ?? "empty");
}
function callNull(fn: (() => string | undefined) | null): string {
  return (fn !== null ? "y" : "n") + ":" + (fn?.() ?? "empty");
}
function callVoid(fn?: (s: string) => void): string {
  let seen = "none";
  fn?.("ok");
  return seen;
}
export function run(): string {
  let log = "";
  const record = (s: string): void => { log += s; };
  const r1 = callOpt();
  const r2 = callOpt(() => "a");
  const r3 = callOpt(() => undefined);
  const r4 = callNull(null);
  const r5 = callNull(() => "b");
  const r6 = callNull(() => undefined);
  callVoid();
  record("x");
  return [r1, r2, r3, r4, r5, r6, log].join("|");
}
`, "n:empty|y:a|y:empty|n:empty|y:b|y:empty|x"),

  one("default_fn_param", `
function withDefault(fn: () => string | undefined = () => "def"): string {
  return fn() ?? "nil";
}
export function run(): string {
  const lam = (fn: () => string | undefined = () => "ldef"): string => fn() ?? "lnil";
  return [
    withDefault(),
    withDefault(() => "x"),
    withDefault(() => undefined),
    lam(),
    lam(() => "y"),
    lam(() => undefined),
  ].join("|");
}
`, "def|x|nil|ldef|y|lnil"),

  one("imported_fn_param", `
import { useOpt, useDef } from "./82_imported_base";
export function run(): string {
  return [
    useOpt(),
    useOpt(() => "p"),
    useOpt(() => undefined),
    useDef(),
    useDef(() => "q"),
  ].join("|");
}
`, "none|p|none|d|q", {
    extraFiles: {
      "82_imported_base.ts": `
export function useOpt(fn?: () => string | undefined): string { return fn?.() ?? "none"; }
export function useDef(fn: () => string | undefined = () => "d"): string { return fn() ?? "none"; }
`,
    },
  }),

  one("record_fields", `
interface Holder {
  fn?: () => string | undefined;
  nul: (() => string | undefined) | null;
  voidFn?: (v: string) => void;
}
function read(h: Holder): string {
  let hit = "";
  h.voidFn?.("v");
  return (h.fn !== undefined ? "1" : "0") + ":" + (h.fn?.() ?? "-") + "," + (h.nul?.() ?? "-") + hit;
}
export function run(): string {
  let called = "";
  const a: Holder = { nul: null };
  const b: Holder = { fn: () => "hi", nul: () => undefined, voidFn: s => { called += s; } };
  const c: Holder = { fn: () => undefined, nul: () => "ok" };
  return [read(a), read(b), read(c), called].join("|");
}
`, "0:-,-|1:hi,-|1:-,ok|v"),

  one("containers", `
function pickArr(arr?: Array<() => string | undefined>): string {
  if (arr === undefined) return "noarr";
  return arr.map(f => f() ?? "-").join(",");
}
function pickMap(rec?: Record<string, () => string | undefined>): string {
  if (rec === undefined) return "norec";
  const a = rec["a"];
  const b = rec["b"];
  return (a?.() ?? "-") + ":" + (b?.() ?? "-");
}
export function run(): string {
  const items: Array<(() => string | undefined) | undefined> = [undefined, () => "x", () => undefined];
  const rItems = items.map(f => f?.() ?? "_").join(",");
  const dict: Record<string, (() => string | undefined) | undefined> = { k1: () => "v1", k2: undefined, k3: () => undefined };
  const rDict = [dict["k1"]?.() ?? "_", dict["k2"]?.() ?? "_", dict["k3"]?.() ?? "_"].join(",");
  const arr: Array<() => string | undefined> = [() => "a", () => undefined];
  const rec: Record<string, () => string | undefined> = { a: () => "m", b: () => undefined };
  const rArr = pickArr() + "/" + pickArr(arr);
  const rMap = pickMap() + "/" + pickMap(rec);
  return [rItems, rDict, rArr, rMap].join("|");
}
`, "_,x,_|v1,_,_|noarr/a,-|norec/m:-"),

  one("return_and_nested", `
function pick(mode: number): (() => string | undefined) | undefined {
  if (mode === 0) return undefined;
  if (mode === 1) return () => "one";
  return () => undefined;
}
function makeFactory(mode: number): (() => (() => string | undefined) | undefined) | undefined {
  if (mode === 0) return undefined;
  if (mode === 1) return () => undefined;
  if (mode === 2) return () => () => "deep";
  return () => () => undefined;
}
function applyHigher(
  cb: () => string | undefined,
  transform?: (f: () => string | undefined) => string | undefined,
): string {
  return transform !== undefined ? (transform(cb) ?? "tnil") : (cb() ?? "cnil");
}
export function run(): string {
  const p = [pick(0)?.() ?? "-", pick(1)?.() ?? "-", pick(2)?.() ?? "-"].join(",");
  const f = [
    makeFactory(0)?.()?.() ?? "-",
    makeFactory(1)?.()?.() ?? "-",
    makeFactory(2)?.()?.() ?? "-",
    makeFactory(3)?.()?.() ?? "-",
  ].join(",");
  const h = [
    applyHigher(() => "a"),
    applyHigher(() => undefined),
    applyHigher(() => "a", g => (g() ?? "") + "!"),
    applyHigher(() => "a", () => undefined),
  ].join(",");
  return [p, f, h].join("|");
}
`, "-,one,-|-,-,deep,-|a,cnil,a!,tnil"),

  one("async_fn", `
async function callAsync(fn?: () => Promise<string | undefined>): Promise<string> {
  if (fn === undefined) return "none";
  const v = await fn();
  return v ?? "nil";
}
async function pickAsync(ok: boolean): Promise<(() => string | undefined) | undefined> {
  return ok ? () => "async-ok" : undefined;
}
async function callNullAsync(fn: (() => Promise<string | undefined>) | null): Promise<string> {
  return fn !== null ? ((await fn()) ?? "nil") : "null";
}
export async function run(): Promise<string> {
  const r1 = await callAsync();
  const r2 = await callAsync(async () => "res");
  const r3 = await callAsync(async () => undefined);
  const r4 = await callNullAsync(null);
  const r5 = (await pickAsync(true))?.() ?? "-";
  const r6 = (await pickAsync(false))?.() ?? "-";
  return [r1, r2, r3, r4, r5, r6].join("|");
}
`, "none|res|nil|null|async-ok|-", { async: true }),

  one("ref_captured", `
export function run(): string {
  let saved: (() => string | undefined) | undefined = undefined;
  const set = (f?: () => string | undefined): void => { saved = f; };
  const read = (): string => saved?.() ?? "empty";
  const a = read();
  set(() => "held");
  const b = read();
  set(() => undefined);
  const c = read();
  set(undefined);
  const d = read();
  return [a, b, c, d].join("|");
}
`, "empty|held|empty|empty"),
];
