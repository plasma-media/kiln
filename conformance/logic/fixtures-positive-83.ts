// KILN-83: re-exported functions preserve optional, default, and rest parameters (Compose & Web).
import type { PositiveFixture } from "./fixtures-positive.ts";

const one = (id: string, source: string, expected: string, rest: Partial<PositiveFixture> = {}): PositiveFixture =>
  ({ id: `83_${id}`, source, expected, ...rest });

export const POSITIVE_FIXTURES_83: PositiveFixture[] = [
  one("direct_and_renamed_reexport", `
import { opt, dep, optRenamed } from "./83_direct_re";
export function run(): string {
  return [
    String(opt(1)),
    String(opt(1, undefined)),
    String(opt(1, undefined, undefined)),
    String(opt(1, 10)),
    String(opt(1, 10, 20)),
    String(optRenamed(2)),
    String(optRenamed(2, 3, 4)),
    String(dep(3)),
    String(dep(3, 5)),
    String(dep(3, undefined, 100)),
  ].join("|");
}
`, "3|3|3|13|31|4|9|10|19|103", {
    extraFiles: {
      "83_direct_base.ts": `
export function opt(x: number, y?: number, z = 2): number {
  return x + (y ?? 0) + z;
}
export function dep(x: number, y?: number, z = x * 2 + (y ?? 1)): number {
  return x + (y ?? 0) + z;
}
`,
      "83_direct_re.ts": `
export { opt, dep, opt as optRenamed } from "./83_direct_base";
`,
    },
  }),

  one("import_export_and_chain", `
import { calc, calcAlias } from "./83_chain_re2";
import { tag, tagLocal } from "./83_impexp_re";
export function run(): string {
  return [
    String(calc(5)),
    String(calc(5, undefined, 7)),
    String(calcAlias(5, 2)),
    tag("a"),
    tag("a", undefined, "z"),
    tagLocal("b"),
    tagLocal("b", "mid"),
  ].join("|");
}
`, "15|12|17|a:-:def|a:-:z|b:-:def|b:mid:def", {
    extraFiles: {
      "83_chain_base.ts": `
export function calc(x: number, y?: number, z = 10): number {
  return x + (y ?? 0) + z;
}
export function tag(a: string, b?: string | null, c = "def"): string {
  return a + ":" + (b ?? "-") + ":" + c;
}
`,
      "83_chain_re1.ts": `
export { calc, calc as calcMid } from "./83_chain_base";
`,
      "83_chain_re2.ts": `
export { calc, calcMid as calcAlias } from "./83_chain_re1";
`,
      "83_impexp_re.ts": `
import { tag, tag as localTag } from "./83_chain_base";
export { tag, localTag as tagLocal };
`,
    },
  }),

  one("optional_nullable_and_fn_param", `
import { pickNullable, runCb, runCbDef } from "./83_fn_re";
export function run(): string {
  return [
    pickNullable("k"),
    pickNullable("k", undefined),
    pickNullable("k", null),
    pickNullable("k", "v"),
    runCb(),
    runCb(undefined),
    runCb(() => "hi"),
    runCb(() => undefined),
    runCbDef(),
    runCbDef(undefined),
    runCbDef(() => "custom"),
    runCbDef(() => undefined),
  ].join("|");
}
`, "k:nil|k:nil|k:nil|k:v|none|none|hi|none|def|def|custom|nil", {
    extraFiles: {
      "83_fn_base.ts": `
export function pickNullable(key: string, val?: string | null): string {
  return key + ":" + (val ?? "nil");
}
export function runCb(cb?: () => string | undefined): string {
  return cb?.() ?? "none";
}
export function runCbDef(cb: () => string | undefined = () => "def"): string {
  return cb() ?? "nil";
}
`,
      "83_fn_re.ts": `
export { pickNullable, runCb, runCbDef } from "./83_fn_base";
`,
    },
  }),

  one("rest_params_reexport", `
import { sumAll, sumWithBase, sumRestAlias } from "./83_rest_re";
export function run(): string {
  return [
    String(sumAll()),
    String(sumAll(1, 2, 3)),
    String(sumWithBase()),
    String(sumWithBase(undefined, 4, 5)),
    String(sumWithBase(20)),
    String(sumWithBase(20, 1, 2)),
    String(sumRestAlias(10, 20)),
  ].join("|");
}
`, "0|6|10|19|20|23|30", {
    extraFiles: {
      "83_rest_base.ts": `
export function sumAll(...nums: number[]): number {
  let acc = 0;
  for (const n of nums) acc += n;
  return acc;
}
export function sumWithBase(base = 10, ...nums: number[]): number {
  let acc = base;
  for (const n of nums) acc += n;
  return acc;
}
`,
      "83_rest_re.ts": `
export { sumAll, sumWithBase, sumAll as sumRestAlias } from "./83_rest_base";
`,
    },
  }),

  one("arrow_generic_async_reexport", `
import { arrowAdd, arrowImported, wrapGeneric, asyncOpt } from "./83_misc_re";
export async function run(): Promise<string> {
  const a1 = await asyncOpt(1);
  const a2 = await asyncOpt(1, undefined, 5);
  const a3 = await asyncOpt(1, 2, 3);
  return [
    String(arrowAdd(3)),
    String(arrowAdd(3, undefined)),
    String(arrowAdd(3, 4)),
    String(arrowImported(10)),
    String(arrowImported(10, 2)),
    wrapGeneric<string>("x"),
    wrapGeneric<string>("x", null),
    wrapGeneric<string>("x", "fb", "t"),
    a1,
    a2,
    a3,
  ].join("|");
}
`, "4|4|7|11|12|x:x:d|x:x:d|x:fb:t|1:0:2|1:0:5|1:2:3", {
    async: true,
    extraFiles: {
      "83_misc_base.ts": `
export const arrowAdd = (a: number, b = 1): number => a + b;
export function wrapGeneric<T>(x: T, fallback?: T | null, tag = "d"): string {
  const chosen = fallback ?? x;
  return String(x) + ":" + String(chosen) + ":" + tag;
}
export async function asyncOpt(x: number, y?: number, z = 2): Promise<string> {
  return String(x) + ":" + String(y ?? 0) + ":" + String(z);
}
`,
      "83_misc_re.ts": `
import { arrowAdd as localArrow } from "./83_misc_base";
export { arrowAdd, wrapGeneric, asyncOpt } from "./83_misc_base";
export { localArrow as arrowImported };
`,
    },
  }),

  one("function_as_value_reexport", `
import { opt, arrowAdd } from "./83_val_re";
function applyOne(fn: (x: number) => number, v: number): number {
  return fn(v);
}
function applyAll(fn: (x: number, y?: number, z?: number) => number, v: number): number {
  return fn(v, 10, 20);
}
export function run(): string {
  return [
    String(applyOne(opt, 5)),
    String(applyOne(arrowAdd, 5)),
    String(applyAll(opt, 5)),
  ].join("|");
}
`, "7|6|35", {
    extraFiles: {
      "83_val_base.ts": `
export function opt(x: number, y?: number, z = 2): number {
  return x + (y ?? 0) + z;
}
export const arrowAdd = (a: number, b = 1): number => a + b;
`,
      "83_val_re.ts": `
export { opt, arrowAdd } from "./83_val_base";
`,
    },
  }),
];
