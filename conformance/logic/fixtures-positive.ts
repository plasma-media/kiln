import { POSITIVE_FIXTURES_07 } from "./fixtures-positive-07.ts";
import { POSITIVE_FIXTURES_06B } from "./fixtures-positive-06b.ts";
import { POSITIVE_FIXTURES_ARITY } from "./fixtures-positive-arity.ts";
import { POSITIVE_FIXTURES_COVERAGE } from "./fixtures-positive-coverage.ts";
import { POSITIVE_FIXTURES_34, POSITIVE_FIXTURES_34_CALLS } from "./fixtures-positive-34.ts";
import { POSITIVE_FIXTURES_34_SHAPES } from "./fixtures-positive-34-shapes.ts";
import { POSITIVE_FIXTURES_35 } from "./fixtures-positive-35.ts";
import { POSITIVE_FIXTURES_35_ORDER } from "./fixtures-positive-35-order.ts";
import { POSITIVE_FIXTURES_35_SWITCH } from "./fixtures-positive-35-switch.ts";
import { POSITIVE_FIXTURES_36, POSITIVE_FIXTURES_36_SCOPE } from "./fixtures-positive-36.ts";
import { POSITIVE_FIXTURES_37 } from "./fixtures-positive-37.ts";
import { POSITIVE_FIXTURES_73 } from "./fixtures-positive-73.ts";
import { POSITIVE_FIXTURES_81 } from "./fixtures-positive-81.ts";
import { POSITIVE_FIXTURES_82 } from "./fixtures-positive-82.ts";
import { POSITIVE_FIXTURES_83 } from "./fixtures-positive-83.ts";
import { POSITIVE_FIXTURES_41 } from "./fixtures-positive-41.ts";
import { POSITIVE_FIXTURES_19A_SPREAD } from "./fixtures-positive-19a-spread.ts";
import { POSITIVE_FIXTURES_19A_INDEX } from "./fixtures-positive-19a-index.ts";
import { POSITIVE_FIXTURES_19A_CALLBACK } from "./fixtures-positive-19a-callback.ts";
import { POSITIVE_FIXTURES_19A_MATRIX } from "./fixtures-positive-19a-matrix.ts";
import { POSITIVE_FIXTURES_19B } from "./fixtures-positive-19b.ts";
import { RECEIVER_FIXTURES_19B } from "./fixtures-positive-19b-receivers.ts";
import { POSITIVE_FIXTURES_19A_SLOTS } from "./fixtures-positive-19a-slots.ts";

export interface PositiveFixture {
  id: string;
  async?: boolean;
  http?: boolean;
  source: string;
  extraFiles?: Record<string, string>;
  /** Сверять и вывод console: к результату добавляется `|out:…|err:…`. */
  console?: boolean;
  expected: string;
}

export const POSITIVE_FIXTURES: PositiveFixture[] = [
  // === 1. Numbers & Edge Cases (12) ===
  {
    id: "01_num_add_float",
    source: `
export function run(): string {
  const a = 0.1 + 0.2;
  const b = 1;
  const c = 2 + 3;
  return \`\${a}|\${b}|\${c}|\${String(1.0)}\`;
}
`,
    expected: "0.30000000000000004|1|5|1",
  },
  {
    id: "02_num_nan",
    source: `
export function run(): string {
  const n = 0 / 0;
  const eqSelf = n === n;
  const neqSelf = n !== n;
  const isN = Number.isNaN(n);
  const add = n + 5;
  return \`\${n}|\${eqSelf}|\${neqSelf}|\${isN}|\${add}\`;
}
`,
    expected: "NaN|false|true|true|NaN",
  },
  {
    id: "03_num_neg_zero",
    source: `
export function run(): string {
  const nz = -0;
  const eq = nz === 0;
  const inv = 1 / nz;
  const invPos = 1 / 0;
  return \`\${nz}|\${eq}|\${inv}|\${invPos}|\${String(nz)}\`;
}
`,
    expected: "0|true|-Infinity|Infinity|0",
  },
  {
    id: "04_num_div_mod",
    source: `
export function run(): string {
  const a = 1 / 0;
  const b = -1 / 0;
  const c = 5 % 0;
  const d = -5 % 2;
  const e = 5 % -2;
  return \`\${a}|\${b}|\${c}|\${d}|\${e}\`;
}
`,
    expected: "Infinity|-Infinity|NaN|-1|1",
  },
  {
    id: "05_num_large_format",
    source: `
export function run(): string {
  const a = 1e20;
  const b = 1e21;
  const c = 1e-6;
  const d = 1e-7;
  const e = -42;
  return \`\${a}|\${b}|\${c}|\${d}|\${e}\`;
}
`,
    expected: "100000000000000000000|1e+21|0.000001|1e-7|-42",
  },
  {
    id: "06_num_math",
    source: `
export function run(): string {
  const a = Math.floor(-2.3);
  const b = Math.ceil(-2.3);
  const c = Math.round(2.5);
  const d = Math.trunc(-3.9);
  const e = Math.abs(-7.5);
  const f = Math.min(3, -1, 2);
  const g = Math.max(3, -1, 2);
  return \`\${a}|\${b}|\${c}|\${d}|\${e}|\${f}|\${g}\`;
}
`,
    expected: "-3|-2|3|-3|7.5|-1|3",
  },
  {
    id: "07_num_predicates",
    source: `
export function run(): string {
  return \`\${Number.isFinite(42)}|\${Number.isFinite(Infinity)}|\${Number.isInteger(4.0)}|\${Number.isInteger(4.5)}|\${Number.isNaN(NaN)}\`;
}
`,
    expected: "true|false|true|false|true",
  },
  {
    id: "08_int_basic",
    source: `
import { int, intAdd, intSub, intMul, intDiv, intMod, intNeg, intToNumber, type Int } from "@plasma-media/kiln";

export function run(): string {
  const a: Int = int(10);
  const b: Int = int(3);
  const sum = intAdd(a, b);
  const diff = intSub(a, b);
  const prod = intMul(a, b);
  const quot = intDiv(int(-7), int(2));
  const rem = intMod(int(-7), int(2));
  const neg = intNeg(b);
  return \`\${intToNumber(sum)}|\${intToNumber(diff)}|\${intToNumber(prod)}|\${intToNumber(quot)}|\${intToNumber(rem)}|\${intToNumber(neg)}\`;
}
`,
    expected: "13|7|30|-3|-1|-3",
  },
  {
    id: "09_int_overflow_add",
    source: `
import { int, intAdd, errorMessage } from "@plasma-media/kiln";

export function run(): string {
  try {
    intAdd(int(2147483647), int(1));
    return "no-throw";
  } catch (e) {
    return errorMessage(e).startsWith("IntOverflow") ? "overflow" : "other";
  }
}
`,
    expected: "overflow",
  },
  {
    id: "10_int_overflow_mul",
    source: `
import { int, intMul, errorMessage } from "@plasma-media/kiln";

export function run(): string {
  try {
    intMul(int(100000), int(100000));
    return "no-throw";
  } catch (e) {
    return errorMessage(e).startsWith("IntOverflow") ? "overflow" : "other";
  }
}
`,
    expected: "overflow",
  },
  {
    id: "11_int_overflow_neg_div",
    source: `
import { int, intNeg, intDiv, errorMessage } from "@plasma-media/kiln";

export function run(): string {
  let r1 = "ok";
  try {
    intNeg(int(-2147483648));
  } catch (e) {
    r1 = errorMessage(e).startsWith("IntOverflow") ? "ov1" : "other";
  }
  let r2 = "ok";
  try {
    intDiv(int(-2147483648), int(-1));
  } catch (e) {
    r2 = errorMessage(e).startsWith("IntOverflow") ? "ov2" : "other";
  }
  return \`\${r1}|\${r2}\`;
}
`,
    expected: "ov1|ov2",
  },
  {
    id: "12_int_invalid_and_div_zero",
    source: `
import { int, intDiv, errorMessage } from "@plasma-media/kiln";

export function run(): string {
  let r1 = "ok";
  try {
    int(1.5);
  } catch (e) {
    r1 = errorMessage(e).startsWith("IntOverflow") ? "frac" : "other";
  }
  let r2 = "ok";
  try {
    intDiv(int(10), int(0));
  } catch (e) {
    r2 = errorMessage(e);
  }
  return \`\${r1}|\${r2}\`;
}
`,
    expected: "frac|IntDivideByZero",
  },

  // === 2. Strings & Templates (5) ===
  {
    id: "13_str_template",
    source: `
export function run(): string {
  const n = 42;
  const f = 1.5;
  const b = true;
  const s = "kiln";
  return \`name=\${s},n=\${n},f=\${f},b=\${b},sum=\${n + 8}\`;
}
`,
    expected: "name=kiln,n=42,f=1.5,b=true,sum=50",
  },
  {
    id: "14_str_ops",
    source: `
export function run(): string {
  const raw = "  Hello Kiln  ";
  const t = raw.trim();
  return \`\${t}|\${t.toLowerCase()}|\${t.toUpperCase()}|\${t.startsWith("Hel")}|\${t.endsWith("ln")}|\${t.includes("lo K")}|\${t.indexOf("Kiln")}\`;
}
`,
    expected: "Hello Kiln|hello kiln|HELLO KILN|true|true|true|6",
  },
  {
    id: "15_str_slice_split",
    source: `
export function run(): string {
  const s = "alpha,beta,gamma";
  const parts = s.split(",");
  return \`\${s.slice(0, 5)}|\${s.slice(-5)}|\${parts.length}|\${parts.join(":")}\`;
}
`,
    expected: "alpha|gamma|3|alpha:beta:gamma",
  },
  {
    id: "16_str_concat_cmp",
    source: `
export function run(): string {
  const a = "ab" + "cd";
  const lt = "apple" < "banana";
  const gt = "zebra" > "apple";
  return \`\${a}|\${lt}|\${gt}|\${a === "abcd"}\`;
}
`,
    expected: "abcd|true|true|true",
  },
  {
    id: "17_str_unicode",
    source: `
export function run(): string {
  const ru = "Привет";
  const emoji = "A😀B";
  return \`\${ru}|\${ru.length}|\${emoji.length}\`;
}
`,
    expected: "Привет|6|4",
  },

  // === 3. Records, Spread & Nullable (7) ===
  {
    id: "18_rec_basic",
    source: `
type User = { id: string; name: string; age: number };

export function run(): string {
  const u: User = { id: "u1", name: "Alice", age: 30 };
  return \`\${u.id}:\${u.name}:\${u.age}\`;
}
`,
    expected: "u1:Alice:30",
  },
  {
    id: "19_rec_spread",
    source: `
type User = { id: string; name: string; age: number };

export function run(): string {
  const u1: User = { id: "u1", name: "Alice", age: 30 };
  const u2: User = { ...u1, name: "Bob", age: 31 };
  return \`\${u1.name}:\${u1.age}|\${u2.id}:\${u2.name}:\${u2.age}\`;
}
`,
    expected: "Alice:30|u1:Bob:31",
  },
  {
    id: "20_rec_nested",
    source: `
type Meta = { title: string; year: number };
type Item = { id: string; meta: Meta };

export function run(): string {
  const item: Item = { id: "m1", meta: { title: "Matrix", year: 1999 } };
  const updated: Item = { ...item, meta: { ...item.meta, year: 2003 } };
  return \`\${item.meta.year}|\${updated.meta.title}:\${updated.meta.year}\`;
}
`,
    expected: "1999|Matrix:2003",
  },
  {
    id: "21_null_optional_chain",
    source: `
type Profile = { display: string };
type Account = { profile: Profile | null };

function readDisplay(a: Account | null): string {
  return a?.profile?.display ?? "guest";
}

export function run(): string {
  const a1: Account | null = null;
  const a2: Account = { profile: null };
  const a3: Account = { profile: { display: "Max" } };
  return \`\${readDisplay(a1)}|\${readDisplay(a2)}|\${readDisplay(a3)}\`;
}
`,
    expected: "guest|guest|Max",
  },
  {
    id: "22_null_coalesce_falsy_preserved",
    source: `
export function run(): string {
  const z: number | null = 0;
  const e: string | null = "";
  const f: boolean | null = false;
  const n: number | null = null;
  return \`\${z ?? 99}|\${e ?? "fallback"}|\${f ?? true}|\${n ?? 7}\`;
}
`,
    expected: "0||false|7",
  },
  {
    id: "23_null_chain_index",
    source: `
export function run(): string {
  const list: string[] | null = ["first", "second"];
  const empty: string[] | null = null;
  const a = list?.[1] ?? "none";
  const b = empty?.[0] ?? "none";
  return \`\${a}|\${b}\`;
}
`,
    expected: "second|none",
  },
  {
    id: "24_null_guard",
    source: `
function doubleOrZero(x: number | null): number {
  if (x === null) {
    return 0;
  }
  return x * 2;
}

export function run(): string {
  return \`\${doubleOrZero(null)}|\${doubleOrZero(21)}\`;
}
`,
    expected: "0|42",
  },

  // === 4. Discriminated Unions & Exhaustive switch/when (6) ===
  {
    id: "25_union_switch",
    source: `
type Shape =
  | { kind: "circle"; r: number }
  | { kind: "rect"; w: number; h: number }
  | { kind: "point" };

function area(s: Shape): number {
  switch (s.kind) {
    case "circle":
      return 3 * s.r * s.r;
    case "rect":
      return s.w * s.h;
    case "point":
      return 0;
  }
}

export function run(): string {
  const c: Shape = { kind: "circle", r: 2 };
  const r: Shape = { kind: "rect", w: 4, h: 5 };
  const p: Shape = { kind: "point" };
  return \`\${area(c)}|\${area(r)}|\${area(p)}\`;
}
`,
    expected: "12|20|0",
  },
  {
    id: "26_union_if_narrow",
    source: `
type State =
  | { kind: "idle" }
  | { kind: "ready"; count: number }
  | { kind: "failed"; reason: string };

function describe(s: State): string {
  if (s.kind === "idle") {
    return "idle";
  }
  if (s.kind === "ready") {
    return \`ready:\${s.count}\`;
  }
  return \`err:\${s.reason}\`;
}

export function run(): string {
  return \`\${describe({ kind: "idle" })}|\${describe({ kind: "ready", count: 3 })}|\${describe({ kind: "failed", reason: "io" })}\`;
}
`,
    expected: "idle|ready:3|err:io",
  },
  {
    id: "27_union_result",
    source: `
type Res =
  | { kind: "ok"; value: string }
  | { kind: "err"; code: number };

function unwrapOr(r: Res, fallback: string): string {
  switch (r.kind) {
    case "ok":
      return r.value;
    case "err":
      return \`\${fallback}(\${r.code})\`;
  }
}

export function run(): string {
  const ok: Res = { kind: "ok", value: "done" };
  const err: Res = { kind: "err", code: 404 };
  return \`\${unwrapOr(ok, "x")}|\${unwrapOr(err, "miss")}\`;
}
`,
    expected: "done|miss(404)",
  },
  {
    id: "28_union_in_array",
    source: `
type Event =
  | { type: "add"; delta: number }
  | { type: "reset" };

export function run(): string {
  const events: Event[] = [
    { type: "add", delta: 5 },
    { type: "add", delta: 3 },
    { type: "reset" },
    { type: "add", delta: 2 },
  ];
  let total = 0;
  for (const ev of events) {
    switch (ev.type) {
      case "add":
        total = total + ev.delta;
        break;
      case "reset":
        total = 0;
        break;
    }
  }
  return \`\${total}\`;
}
`,
    expected: "2",
  },
  {
    id: "29_union_numeric_tag",
    source: `
type Packet =
  | { code: 1; text: string }
  | { code: 2; count: number };

function fmt(p: Packet): string {
  switch (p.code) {
    case 1:
      return p.text;
    case 2:
      return \`#\${p.count}\`;
  }
}

export function run(): string {
  return \`\${fmt({ code: 1, text: "hi" })}|\${fmt({ code: 2, count: 9 })}\`;
}
`,
    expected: "hi|#9",
  },
  {
    id: "30_union_default",
    source: `
type Mode =
  | { kind: "a"; v: number }
  | { kind: "b"; v: number }
  | { kind: "c"; v: number };

function score(m: Mode): number {
  switch (m.kind) {
    case "a":
      return m.v * 10;
    default:
      return 1;
  }
}

export function run(): string {
  return \`\${score({ kind: "a", v: 2 })}|\${score({ kind: "b", v: 5 })}|\${score({ kind: "c", v: 9 })}\`;
}
`,
    expected: "20|1|1",
  },

  // === 5. Arrays, Stable Sort, Map & Set (10) ===
  {
    id: "31_arr_map_filter",
    source: `
export function run(): string {
  const nums = [1, 2, 3, 4, 5];
  const evens = nums.filter(x => x % 2 === 0);
  const labeled = evens.map((x, i) => \`\${i}:\${x * 10}\`);
  return labeled.join(",");
}
`,
    expected: "0:20,1:40",
  },
  {
    id: "32_arr_reduce_find",
    source: `
export function run(): string {
  const nums = [10, 20, 30];
  const sum = nums.reduce((acc, x, i) => acc + x + i, 0);
  const found = nums.find(x => x > 15) ?? -1;
  const missing = nums.find(x => x > 100) ?? -1;
  return \`\${sum}|\${found}|\${missing}\`;
}
`,
    expected: "63|20|-1",
  },
  {
    id: "33_arr_sort_stable",
    source: `
type Entry = { key: number; id: string };

export function run(): string {
  const items: Entry[] = [
    { key: 2, id: "a" },
    { key: 1, id: "b" },
    { key: 2, id: "c" },
    { key: 1, id: "d" },
    { key: 2, id: "e" },
    { key: 1, id: "f" },
  ];
  const sorted = [...items].sort((x, y) => x.key - y.key);
  return sorted.map(e => \`\${e.key}\${e.id}\`).join(",");
}
`,
    expected: "1b,1d,1f,2a,2c,2e",
  },
  {
    id: "34_arr_sort_nan_cmp",
    source: `
export function run(): string {
  const xs = [3, 1, 2];
  xs.sort((a, b) => (a === b ? 0 / 0 : a - b));
  const ys = [3, 1, 2];
  ys.sort((_a, _b) => 0 / 0);
  return \`\${xs.join(",")}| \${ys.join(",")}\`;
}
`,
    expected: "1,2,3| 3,1,2",
  },
  {
    id: "35_arr_helpers",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const b = a.concat([4, 5]);
  const s = b.slice(1, 4);
  s.push(9);
  const popped = s.pop() ?? -1;
  return \`\${s.join("-")}|pop=\${popped}|has3=\${b.includes(3)}|idx4=\${b.indexOf(4)}|some=\${b.some(x => x > 4)}|every=\${b.every(x => x > 0)}\`;
}
`,
    expected: "2-3-4|pop=9|has3=true|idx4=3|some=true|every=true",
  },
  {
    id: "36_arr_spread",
    source: `
export function run(): string {
  const a = [1, 2];
  const b = [4, 5];
  const c = [...a, 3, ...b];
  return c.join(",");
}
`,
    expected: "1,2,3,4,5",
  },
  {
    id: "37_map_order",
    source: `
export function run(): string {
  const m = new Map<string, number>();
  m.set("b", 1);
  m.set("a", 2);
  m.set("c", 3);
  // Updating existing key preserves original order
  m.set("b", 10);
  // Deleting and re-inserting moves key to end
  m.delete("a");
  m.set("a", 20);
  const out: string[] = [];
  for (const [k, v] of m) {
    out.push(\`\${k}=\${v}\`);
  }
  return out.join(",");
}
`,
    expected: "b=10,c=3,a=20",
  },
  {
    id: "38_map_ops_and_neg_zero",
    source: `
export function run(): string {
  const m = new Map<number, string>();
  m.set(-0, "zero");
  const got = m.get(0) ?? "miss";
  const has = m.has(0);
  const sz1 = m.size;
  m.clear();
  return \`\${got}|\${has}|\${sz1}|\${m.size}\`;
}
`,
    expected: "zero|true|1|0",
  },
  {
    id: "39_set_order",
    source: `
export function run(): string {
  const s = new Set<string>();
  s.add("z");
  s.add("a");
  s.add("m");
  s.add("a");
  s.delete("z");
  s.add("z");
  const out: string[] = [];
  for (const v of s) {
    out.push(v);
  }
  return out.join(",");
}
`,
    expected: "a,m,z",
  },
  {
    id: "40_set_ops",
    source: `
export function run(): string {
  const s = new Set<number>([10, 20, 10, 30]);
  const has20 = s.has(20);
  const del20 = s.delete(20);
  const del99 = s.delete(99);
  const arr = Array.from(s);
  return \`\${has20}|\${del20}|\${del99}|\${s.size}|\${arr.join(",")}\`;
}
`,
    expected: "true|true|false|2|10,30",
  },

  // === 6. Functions, Closures, Loops & Generics (9) ===
  {
    id: "41_fn_arrow_hof",
    source: `
function applyTwice(x: number, fn: (n: number) => number): number {
  return fn(fn(x));
}

function addWithDefault(a: number, b: number = 10): number {
  return a + b;
}

export function run(): string {
  const inc = (v: number): number => v + 1;
  return \`\${applyTwice(5, inc)}|\${addWithDefault(3)}|\${addWithDefault(3, 4)}\`;
}
`,
    expected: "7|13|7",
  },
  {
    id: "42_fn_recursion",
    source: `
function fib(n: number): number {
  if (n <= 1) return n;
  return fib(n - 1) + fib(n - 2);
}

export function run(): string {
  return \`\${fib(0)}|\${fib(1)}|\${fib(7)}\`;
}
`,
    expected: "0|1|13",
  },
  {
    id: "43_closure_capture",
    source: `
function makeCounter(start: number): () => number {
  let current = start;
  return () => {
    current = current + 1;
    return current;
  };
}

export function run(): string {
  const c = makeCounter(10);
  return \`\${c()}|\${c()}|\${c()}\`;
}
`,
    expected: "11|12|13",
  },
  {
    id: "44_closure_for_loop",
    source: `
export function run(): string {
  const fns: (() => number)[] = [];
  for (let i = 0; i < 4; i++) {
    fns.push(() => i);
  }
  return fns.map(f => f()).join(",");
}
`,
    expected: "0,1,2,3",
  },
  {
    id: "45_closure_nested_loops",
    source: `
export function run(): string {
  const fns: (() => string)[] = [];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      fns.push(() => \`\${i}:\${j}\`);
    }
  }
  return fns.map(f => f()).join(",");
}
`,
    expected: "0:0,0:1,1:0,1:1",
  },
  {
    id: "46_loop_continue_break",
    source: `
export function run(): string {
  const out: number[] = [];
  for (let i = 0; i < 10; i++) {
    if (i % 2 === 0) continue;
    if (i > 6) break;
    out.push(i);
  }
  let w = 0;
  let sum = 0;
  while (w < 5) {
    w = w + 1;
    if (w === 3) continue;
    sum = sum + w;
  }
  return \`\${out.join(",")}|sum=\${sum}\`;
}
`,
    expected: "1,3,5|sum=12",
  },
  {
    id: "47_generic_identity",
    source: `
function identity<T>(x: T): T {
  return x;
}

export function run(): string {
  const a = identity<number>(42);
  const b = identity<string>("ok");
  return \`\${a}|\${b}\`;
}
`,
    expected: "42|ok",
  },
  {
    id: "48_generic_map_array",
    source: `
function mapList<T, R>(items: T[], fn: (x: T) => R): R[] {
  const result: R[] = [];
  for (const item of items) {
    result.push(fn(item));
  }
  return result;
}

export function run(): string {
  const doubled = mapList<number, number>([1, 2, 3], x => x * 2);
  const strs = mapList<number, string>(doubled, x => \`[\${x}]\`);
  return strs.join("");
}
`,
    expected: "[2][4][6]",
  },
  {
    id: "49_generic_first_or",
    source: `
function firstOr<T>(items: T[], fallback: T): T {
  return items.length > 0 ? items[0] : fallback;
}

export function run(): string {
  const a = firstOr<string>(["x", "y"], "z");
  const b = firstOr<string>([], "z");
  return \`\${a}|\${b}\`;
}
`,
    expected: "x|z",
  },

  // === 7. Errors, throw, try/catch/finally (6) ===
  {
    id: "50_err_throw_string",
    source: `
import { errorMessage } from "@plasma-media/kiln";

export function run(): string {
  try {
    throw "boom";
  } catch (e) {
    return \`caught:\${errorMessage(e)}\`;
  }
}
`,
    expected: "caught:boom",
  },
  {
    id: "51_err_throw_number",
    source: `
export function run(): string {
  try {
    throw 404;
  } catch (e) {
    return e === 404 ? "matched-404" : "mismatch";
  }
}
`,
    expected: "matched-404",
  },
  {
    id: "52_err_throw_error",
    source: `
import { errorMessage } from "@plasma-media/kiln";

export function run(): string {
  try {
    throw new Error("bad input");
  } catch (e) {
    return errorMessage(e);
  }
}
`,
    expected: "bad input",
  },
  {
    id: "53_err_rethrow",
    source: `
import { errorMessage } from "@plasma-media/kiln";

export function run(): string {
  const log: string[] = [];
  try {
    try {
      throw new Error("inner");
    } catch (e) {
      log.push("inner:" + errorMessage(e));
      throw e;
    } finally {
      log.push("inner-fin");
    }
  } catch (outer) {
    log.push("outer:" + errorMessage(outer));
  } finally {
    log.push("outer-fin");
  }
  return log.join("|");
}
`,
    expected: "inner:inner|inner-fin|outer:inner|outer-fin",
  },
  {
    id: "54_err_finally_order",
    source: `
export function run(): string {
  const log: string[] = [];
  try {
    log.push("t1");
  } catch (_e) {
    log.push("c1");
  } finally {
    log.push("f1");
  }
  try {
    log.push("t2");
    throw "x";
  } catch (_e) {
    log.push("c2");
  } finally {
    log.push("f2");
  }
  return log.join(",");
}
`,
    expected: "t1,f1,t2,c2,f2",
  },
  {
    id: "55_err_finally_on_return",
    source: `
function helper(log: string[]): string {
  try {
    log.push("try");
    return "ret";
  } finally {
    log.push("fin");
  }
}

export function run(): string {
  const log: string[] = [];
  const v = helper(log);
  return \`\${v}:\${log.join(",")}\`;
}
`,
    expected: "ret:try,fin",
  },

  // === 8. Async, AbortSignal, Cancellation & Time (7) ===
  {
    id: "56_async_basic",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";

async function step(label: string): Promise<string> {
  await delay(1);
  return label + "!";
}

export async function run(): Promise<string> {
  const a = await step("one");
  const b = await step("two");
  return \`\${a}-\${b}\`;
}
`,
    expected: "one!-two!",
  },
  {
    id: "57_async_abort_midway_finally",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";

async function work(signal: AbortSignal, log: string[]): Promise<string> {
  try {
    log.push("start");
    await delay(500, signal);
    log.push("after");
    return "done";
  } catch (_e) {
    log.push("caught-should-not-run");
    return "swallowed";
  } finally {
    log.push("finally");
  }
}

async function triggerAbort(ms: number, ac: AbortController): Promise<string> {
  await delay(ms);
  ac.abort("cancel");
  return "triggered";
}

export async function run(): Promise<string> {
  const log: string[] = [];
  const ac = new AbortController();
  const settled = await Promise.allSettled([
    work(ac.signal, log),
    triggerAbort(15, ac),
  ]);
  const s0 = settled[0].status;
  const s1 = settled[1].status;
  return \`\${s0}|\${s1}|\${log.join(",")}\`;
}
`,
    expected: "rejected|fulfilled|start,finally",
  },
  {
    id: "58_async_preaborted",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";

export async function run(): Promise<string> {
  const ac = new AbortController();
  const b1 = ac.signal.aborted;
  ac.abort("pre");
  const b2 = ac.signal.aborted;
  let ranFinally = false;
  let status = "";
  try {
    if (ac.signal.aborted) {
      status = "aborted";
    } else {
      await delay(10, ac.signal);
      status = "unreachable";
    }
  } finally {
    ranFinally = true;
  }
  return \`\${b1}|\${b2}|\${status}|\${ranFinally}\`;
}
`,
    expected: "false|true|aborted|true",
  },
  {
    id: "59_async_race_abort_first",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";

async function slowRequest(name: string, ms: number, signal: AbortSignal, log: string[]): Promise<string> {
  try {
    log.push(\`start:\${name}\`);
    await delay(ms, signal);
    log.push(\`done:\${name}\`);
    return name;
  } finally {
    log.push(\`fin:\${name}\`);
  }
}

async function abortSoon(ms: number, ac: AbortController): Promise<string> {
  await delay(ms);
  ac.abort("superseded");
  return "aborted";
}

export async function run(): Promise<string> {
  const log: string[] = [];
  const c1 = new AbortController();
  const c2 = new AbortController();
  const settled = await Promise.allSettled([
    slowRequest("first", 500, c1.signal, log),
    slowRequest("second", 20, c2.signal, log),
    abortSoon(5, c1),
  ]);
  const r2 = settled[1];
  const winner = r2.status === "fulfilled" ? r2.value : "none";
  const firstAborted = c1.signal.aborted;
  const secondAborted = c2.signal.aborted;
  return \`winner=\${winner}|c1=\${firstAborted}|c2=\${secondAborted}|fin1=\${log.includes("fin:first")}|done1=\${log.includes("done:first")}|done2=\${log.includes("done:second")}\`;
}
`,
    expected: "winner=second|c1=true|c2=false|fin1=true|done1=false|done2=true",
  },
  {
    id: "60_async_with_scope_abort",
    async: true,
    source: `
import { delay, withScopeAbort } from "@plasma-media/kiln";

export async function run(): Promise<string> {
  let insideAborted = true;
  const saved: AbortSignal[] = [];
  const result = await withScopeAbort<string>(async (sig: AbortSignal): Promise<string> => {
    saved.push(sig);
    insideAborted = sig.aborted;
    await delay(1, sig);
    return "scoped";
  });
  const afterAborted = saved[0]?.aborted ?? false;
  return \`\${result}|\${insideAborted}|\${afterAborted}\`;
}
`,
    expected: "scoped|false|true",
  },
  {
    id: "61_async_error_propagation",
    async: true,
    source: `
import { delay, errorMessage } from "@plasma-media/kiln";

async function failingOp(log: string[]): Promise<string> {
  try {
    await delay(1);
    throw new Error("async-fail");
  } finally {
    log.push("op-fin");
  }
}

export async function run(): Promise<string> {
  const log: string[] = [];
  try {
    return await failingOp(log);
  } catch (e) {
    log.push("caught:" + errorMessage(e));
  } finally {
    log.push("caller-fin");
  }
  return log.join("|");
}
`,
    expected: "op-fin|caught:async-fail|caller-fin",
  },
  {
    id: "62_clock_injectable",
    source: `
import { now, monotonicNow } from "@plasma-media/kiln";

export function run(): string {
  const w = now();
  const m = monotonicNow();
  return \`\${w}|\${m}\`;
}
`,
    expected: "1700000000000|1234.5",
  },

  // === KILN-06-R1 Review Regression Fixtures (14 + M6 optional-index OOB) ===
  {
    id: "r1_format",
    source: `
export function run(): string {
  return [String(1e21), String(1e-7), String(-0), String(0 / 0), String(0.1 + 0.2), String(9007199254740993)].join("|");
}
`,
    expected: "1e+21|1e-7|0|NaN|0.30000000000000004|9007199254740992",
  },
  {
    id: "r1_shortest",
    source: `
export function run(): string {
  return String(5e-324) + "|" + String(1000000000000000100);
}
`,
    expected: "5e-324|1000000000000000100",
  },
  {
    id: "r1_round",
    source: `
export function run(): string {
  return [String(-7 % 3), String(7 % -3), String(Math.round(-1.5)), String(Math.round(2.5)), String(1 / Math.round(-0.5)), String(Math.round(0.49999999999999994)), String(Math.round(4503599627370497))].join("|");
}
`,
    expected: "-1|1|-1|3|-Infinity|0|4503599627370497",
  },
  {
    id: "r1_nan",
    source: `
export function run(): string {
  const n = 0 / 0;
  return [String(n === n), String(n !== n), String(n < 0), String([n].includes(n)), String([n].indexOf(n))].join("|");
}
`,
    expected: "false|true|false|true|-1",
  },
  {
    id: "r1_int",
    source: `
import { int, intAdd, intSub, intMul, intDiv, intToNumber, errorMessage } from "@plasma-media/kiln";
export function run(): string {
  const out: string[] = [];
  try { intAdd(int(2147483647), int(1)); } catch (e) { out.push(errorMessage(e)); }
  try { intSub(int(-2147483648), int(1)); } catch (e) { out.push(errorMessage(e)); }
  try { intMul(int(2147483647), int(2147483647)); } catch (e) { out.push(errorMessage(e)); }
  try { intDiv(int(-2147483648), int(-1)); } catch (e) { out.push(errorMessage(e)); }
  try { intDiv(int(1), int(0)); } catch (e) { out.push(errorMessage(e)); }
  try { int(1.5); } catch (e) { out.push(errorMessage(e)); }
  out.push(String(intToNumber(intDiv(int(-7), int(3)))));
  return out.join("|");
}
`,
    expected: "IntOverflow: 2147483648|IntOverflow: -2147483649|IntOverflow: 4611686014132420600|IntOverflow: -2147483648 / -1|IntDivideByZero|IntOverflow: 1.5|-2",
  },
  {
    id: "r1_spread",
    source: `
type Row = { x: number; y: number };
export function run(): string {
  const a: Row = { x: 1, y: 2 };
  const b: Row = { ...a, y: 5 };
  return String(b.x) + "|" + String(b.y);
}
`,
    expected: "1|5",
  },
  {
    id: "r1_bindings",
    source: `
export function run(): string {
  const f: (() => number)[] = [];
  for (let i = 0; i < 3; i++) {
    let n = i;
    f.push(() => n + i);
    n += 10;
  }
  return f.map(g => g()).join("|");
}
`,
    expected: "10|12|14",
  },
  {
    id: "r1_sort",
    source: `
export function run(): string {
  const n: string[] = ["b1", "a1", "b2", "a2"];
  n.sort((a, b) => a[0] === b[0] ? 0 / 0 : a < b ? -0.5 : 0.5);
  return n.join("|");
}
`,
    expected: "a1|a2|b1|b2",
  },
  {
    id: "r1_collections",
    source: `
export function run(): string {
  const m = new Map<string, number>();
  const s = new Set<string>();
  m.set("a", 1);
  m.set("b", 2);
  m.delete("a");
  m.set("a", 3);
  s.add("y");
  s.add("x");
  s.delete("y");
  s.add("y");
  const out: string[] = [];
  for (const [k, v] of m) { out.push(k + String(v)); }
  for (const x of s) { out.push(x); }
  return out.join("");
}
`,
    expected: "b2a3xy",
  },
  {
    id: "r1_nullish",
    source: `
type Row = { x: number; s: string; b: boolean };
function get(x: number, s: string, b: boolean): Row | null { return { x: x, s: s, b: b }; }
export function run(): string {
  const r: Row | null = get(0, "", false);
  return String(r?.x ?? 9) + "|" + (r?.s ?? "bad") + "|" + String(r?.b ?? true);
}
`,
    expected: "0||false",
  },
  {
    id: "r1_names",
    source: `
export function run(): string {
  const val = 1;
  const when = 2;
  const object = 3;
  const fun = 4;
  const is = 5;
  const $x = 6;
  const _x = 7;
  return [val, when, object, fun, is, $x, _x].join("|");
}
`,
    expected: "1|2|3|4|5|6|7",
  },
  {
    id: "r1_sealed",
    source: `
type V = { kind: "a"; x: number } | { kind: "b"; y: string };
function name(v: V): string {
  switch (v.kind) {
    case "a": return String(v.x);
    case "b": return v.y;
  }
}
export function run(): string {
  return name({ kind: "a", x: 2 }) + "|" + name({ kind: "b", y: "b" });
}
`,
    expected: "2|b",
  },
  {
    id: "r1_microtasks",
    async: true,
    source: `
async function tick(): Promise<number> { return 1; }
async function step(log: string[]): Promise<void> {
  log.push("start");
  await tick();
  log.push("resume");
}
export async function run(): Promise<string> {
  const a: string[] = [];
  const p = step(a);
  a.push("caller");
  await p;
  return a.join("|");
}
`,
    expected: "start|caller|resume",
  },
  {
    id: "r1_microtasks_undispatched",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";
async function step(tag: string, ms: number, log: string[]): Promise<string> {
  log.push("start:" + tag);
  await delay(ms);
  log.push("resume:" + tag);
  return tag;
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const res = await Promise.all([step("a", 5, log), step("b", 15, log)]);
  return res.join(",") + "|" + log.join(",");
}
`,
    expected: "a,b|start:a,start:b,resume:a,resume:b",
  },
  {
    id: "r1_late_abort",
    async: true,
    source: `
import { delay, withAbort } from "@plasma-media/kiln";
async function innerStep(log: string[]): Promise<string> {
  log.push("start");
  await delay(60);
  log.push("late");
  return "late";
}
async function work(s: AbortSignal, log: string[]): Promise<string> {
  return await withAbort<string>(s, async (): Promise<string> => {
    try {
      return await innerStep(log);
    } catch (_e) {
      log.push("caught");
      return "caught";
    } finally {
      log.push("finally");
    }
  });
}
export async function run(): Promise<string> {
  const a: string[] = [];
  const c = new AbortController();
  const p = work(c.signal, a);
  await delay(10);
  c.abort("now");
  await delay(100);
  if (!c.signal.aborted) await p;
  return a.join("|");
}
`,
    expected: "start|finally",
  },
  {
    id: "r1_optional_index_oob",
    source: `
export function run(): string {
  const xs: string[] = ["a", "b"];
  const hit = xs?.[1] ?? "none";
  const miss = xs?.[5] ?? "none";
  return hit + "|" + miss;
}
`,
    expected: "b|none",
  },
  ...POSITIVE_FIXTURES_06B,
  // KILN-06-fix2 regression fixtures from KILN-06b-R1
  {
    id: "rev_names",
    source: `
export function run(): string {
  const $_ = 1;
  const __d_ = 2;
  const $0 = 3;
  const __d0 = 4;
  const __d1 = 5;
  const $1 = 6;
  return [String($_), String(__d_), String($0), String(__d0), String(__d1), String($1)].join("|");
}
`,
    expected: "1|2|3|4|5|6",
  },
  {
    id: "rev_saved_error",
    source: `
import { delay, errorMessage } from "@plasma-media/kiln";
async function fail(): Promise<string> {
  await delay(5);
  throw new Error("boom");
}
export async function run(): Promise<string> {
  const p = fail();
  try {
    return await p;
  } catch (e) {
    return errorMessage(e);
  }
}
`,
    expected: "boom",
  },
  {
    id: "rev_settled_error",
    source: `
import { delay } from "@plasma-media/kiln";
async function fail(): Promise<string> {
  await delay(5);
  throw new Error("boom");
}
async function good(): Promise<string> {
  return "ok";
}
export async function run(): Promise<string> {
  const p = fail();
  const results = await Promise.allSettled([p, good()]);
  return results.map(r => r.status).join(",");
}
`,
    expected: "rejected,fulfilled",
  },
  {
    id: "rev_race",
    source: `
import { delay } from "@plasma-media/kiln";
async function task(log: string[], label: string, ms: number): Promise<string> {
  log.push(label + ":start");
  try {
    await delay(ms);
    log.push(label + ":late");
    return label;
  } finally {
    log.push(label + ":finally");
  }
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const slow = task(log, "slow", 800);
  const fast = task(log, "fast", 5);
  log.push(await Promise.race([slow, fast]));
  await delay(1000);
  return log.join("|");
}
`,
    expected: "slow:start|fast:start|fast:late|fast:finally|slow:finally|fast",
  },
  {
    id: "rev_all_error",
    source: `
import { delay, errorMessage } from "@plasma-media/kiln";
async function task(log: string[], label: string, ms: number): Promise<string> {
  log.push(label + ":start");
  try {
    await delay(ms);
    log.push(label + ":late");
    return label;
  } finally {
    log.push(label + ":finally");
  }
}
async function fail(): Promise<string> {
  await delay(5);
  throw new Error("boom");
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const slow = task(log, "slow", 60);
  try {
    await Promise.all([slow, fail()]);
  } catch (e) {
    log.push(errorMessage(e));
  }
  await delay(100);
  return log.join("|");
}
`,
    expected: "slow:start|slow:finally|boom",
  },
  {
    id: "rev_map_abort",
    source: `
import { delay, withAbort } from "@plasma-media/kiln";
export async function run(): Promise<string> {
  const log: string[] = [];
  const c = new AbortController();
  const p = withAbort(c.signal, async (): Promise<string> => {
    await Promise.all([1].map(async (n): Promise<string> => {
      log.push("start");
      try {
        await delay(60);
        log.push("late");
        return String(n);
      } finally {
        log.push("finally");
      }
    }));
    return "ok";
  });
  await delay(10);
  c.abort();
  await delay(100);
  if (!c.signal.aborted) return await p;
  return log.join("|");
}
`,
    expected: "start|finally",
  },
  {
    id: "rev_map_abort_2param",
    source: `
import { delay } from "@plasma-media/kiln";
export async function run(): Promise<string> {
  const res = await Promise.all(["a", "b"].map(async (item, idx): Promise<string> => {
    await delay(1);
    return item + ":" + String(idx);
  }));
  return res.join("|");
}
`,
    expected: "a:0|b:1",
  },
  {
    id: "rev_nested_abort",
    source: `
import { delay, withAbort } from "@plasma-media/kiln";
async function task(log: string[], label: string, ms: number): Promise<string> {
  log.push(label + ":start");
  try {
    await delay(ms);
    log.push(label + ":late");
    return label;
  } finally {
    log.push(label + ":finally");
  }
}
async function layer(log: string[]): Promise<string> {
  return await task(log, "slow", 60);
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const c = new AbortController();
  const p = withAbort(c.signal, async (): Promise<string> => {
    return await layer(log);
  });
  await delay(10);
  c.abort();
  await delay(100);
  if (!c.signal.aborted) return await p;
  return log.join("|");
}
`,
    expected: "slow:start|slow:finally",
  },
  {
    id: "rev_escaped",
    source: `
import { delay } from "@plasma-media/kiln";
async function task(log: string[], label: string, ms: number): Promise<string> {
  log.push(label + ":start");
  try {
    await delay(ms);
    log.push(label + ":late");
    return label;
  } finally {
    log.push(label + ":finally");
  }
}
async function start(log: string[]): Promise<void> {
  const _p = task(log, "slow", 20);
}
export async function run(): Promise<string> {
  const log: string[] = [];
  await start(log);
  log.push("returned");
  await delay(100);
  return log.join("|");
}
`,
    expected: "slow:start|returned|slow:late|slow:finally",
  },
  {
    id: "rev_delay_zero",
    source: `
import { delay } from "@plasma-media/kiln";
async function step(log: string[]): Promise<void> {
  log.push("start");
  await delay(0);
  log.push("resume");
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const p = step(log);
  log.push("caller");
  await p;
  return log.join("|");
}
`,
    expected: "start|caller|resume",
  },
  {
    id: "rev_uint32",
    source: `
export function run(): string {
  const s1 = "abc".split("", 4294967296).length;
  const s2 = "abc".split("", -1).length;
  const p1 = Number.parseInt("11", 18446744073709551616);
  const p2 = Number.parseInt("11", 4294967298);
  return [String(s1), String(s2), String(p1), String(p2)].join("|");
}
`,
    expected: "0|3|11|3",
  },
  {
    id: "rev_global_shadow",
    source: `
export function run(): string {
  const window = { Date: 3 };
  const globalThis = { Date: 4 };
  return String(window.Date + globalThis.Date);
}
`,
    expected: "7",
  },
  {
    id: "rev_switch_try_finally",
    source: `
function pick(x: number): number {
  switch (x) {
    case 0:
      try {
        return 1;
      } finally {
      }
    default:
      return 2;
  }
}
export function run(): string {
  return String(pick(0)) + "|" + String(pick(1));
}
`,
    expected: "1|2",
  },
  {
    id: "rev_default_non_null",
    source: `
type Row = { x?: string };
function greet(name: string = "world"): string {
  return name;
}
export function run(): string {
  const row: Row = {};
  const { x = "d" } = row;
  const xs: string[] = [];
  const [first = "e"] = xs;
  return [x, first, greet()].join("|");
}
`,
    expected: "d|e|world",
  },
  {
    id: "rev_locale_compare_both",
    source: `
export function run(): string {
  return [
    String("B".localeCompare("a")),
    String("a".localeCompare("B")),
    String("a".localeCompare("a")),
    String("A".localeCompare("a")),
    String("a".localeCompare("A")),
  ].join("|");
}
`,
    expected: "1|-1|0|-1|1",
  },
  {
    id: "timer_order_and_clear",
    source: `
import { delay } from "@plasma-media/kiln";
export async function run(): Promise<string> {
  let first = "";
  let second = "";
  let third = "";
  let cleared = "";
  setTimeout(() => { first = "0"; }, 0);
  setTimeout(() => { third = "20"; }, 20);
  setTimeout(() => { second = "10"; }, 10);
  const clearedId = setTimeout(() => { cleared = "5"; }, 5);
  clearTimeout(clearedId);
  let guard = 0;
  while ((first === "" || second === "" || third === "") && guard < 500) {
    await delay(1);
    guard++;
  }
  return \`\${first}|\${second}|\${third}|\${cleared}\`;
}
`,
    expected: "0|10|20|",
    async: true,
  },
  ...POSITIVE_FIXTURES_07,
  ...POSITIVE_FIXTURES_ARITY,
  ...POSITIVE_FIXTURES_COVERAGE,
  ...POSITIVE_FIXTURES_19A_SPREAD,
  ...POSITIVE_FIXTURES_19A_INDEX,
  ...POSITIVE_FIXTURES_19A_CALLBACK,
  ...POSITIVE_FIXTURES_19A_MATRIX,
  ...POSITIVE_FIXTURES_19A_SLOTS,
  ...POSITIVE_FIXTURES_19B,
  ...RECEIVER_FIXTURES_19B,
  ...POSITIVE_FIXTURES_34,
  ...POSITIVE_FIXTURES_34_SHAPES,
  ...POSITIVE_FIXTURES_34_CALLS,
  ...POSITIVE_FIXTURES_35,
  ...POSITIVE_FIXTURES_35_ORDER,
  ...POSITIVE_FIXTURES_35_SWITCH,
  ...POSITIVE_FIXTURES_36,
  ...POSITIVE_FIXTURES_36_SCOPE,
  ...POSITIVE_FIXTURES_37,
  ...POSITIVE_FIXTURES_73,
  ...POSITIVE_FIXTURES_81,
  ...POSITIVE_FIXTURES_82,
  ...POSITIVE_FIXTURES_83,
  ...POSITIVE_FIXTURES_41,
];
