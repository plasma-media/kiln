import type { PositiveFixture } from "./fixtures-positive.ts";

export const POSITIVE_FIXTURES_06B: PositiveFixture[] = [
  // === 1. Syntax extensions (12) ===
  {
    id: "63_destr_obj_basic",
    source: `
type Opts = { host: string; port?: number; tls?: boolean };
export function run(): string {
  const o: Opts = { host: "media.local" };
  const { host: h, port = 8080, tls = false } = o;
  return \`\${h}:\${port}:\${tls}\`;
}
`,
    expected: "media.local:8080:false",
  },
  {
    id: "64_destr_obj_nested",
    source: `
type Outer = { id: string; meta: { title: string; year?: number }; extra: number };
export function run(): string {
  const item: Outer = { id: "m1", meta: { title: "Dune" }, extra: 7 };
  const { id, meta: { title, year = 2024 }, ...rest } = item;
  return \`\${id}|\${title}|\${year}|\${rest.extra}\`;
}
`,
    expected: "m1|Dune|2024|7",
  },
  {
    id: "65_destr_arr_basic",
    source: `
export function run(): string {
  const xs: number[] = [10, 20, 30, 40];
  const [first, , third, fourth = 99, fifth = 55] = xs;
  const [head, ...tail] = xs;
  return \`\${first}|\${third}|\${fourth}|\${fifth}|\${head}|\${tail.join(",")}\`;
}
`,
    expected: "10|30|40|55|10|20,30,40",
  },
  {
    id: "66_destr_param_fn",
    source: `
type Card = { id: string; score?: number };
function formatCard({ id, score = 5 }: Card): string {
  return \`\${id}=\${score}\`;
}
export function run(): string {
  const cards: Card[] = [{ id: "a", score: 9 }, { id: "b" }];
  const mapped = cards.map(({ id, score = 0 }: Card) => \`\${id}:\${score}\`);
  return formatCard(cards[0]) + "|" + formatCard(cards[1]) + "|" + mapped.join(",");
}
`,
    expected: "a=9|b=5|a:9,b:0",
  },
  {
    id: "67_rest_params_sum",
    source: `
function sum(...nums: number[]): number {
  let acc = 0;
  for (const n of nums) acc += n;
  return acc;
}
export function run(): string {
  const xs: number[] = [2, 3, 5];
  return [String(sum()), String(sum(1, 2, 3)), String(sum(...xs)), String(sum(10, ...xs, 1))].join("|");
}
`,
    expected: "0|6|10|21",
  },
  {
    id: "68_rest_params_head_tail",
    source: `
function joinWith(sep: string, ...parts: string[]): string {
  return parts.join(sep);
}
export function run(): string {
  const mid: string[] = ["b", "c"];
  return joinWith("-", "a", ...mid, "d") + "|" + joinWith("/");
}
`,
    expected: "a-b-c-d|",
  },
  {
    id: "69_default_params_expr",
    source: `
function makeRange(start: number, count: number = 3, step: number = start + 1): string {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(start + i * step);
  return out.join(",");
}
function optTag(name: string, badge?: string): string {
  return badge !== null ? \`\${name}[\${badge}]\` : name;
}
export function run(): string {
  return [
    makeRange(2),
    makeRange(2, undefined, 5),
    makeRange(1, 4, 2),
    optTag("tv"),
    optTag("tv", "4K"),
  ].join("|");
}
`,
    expected: "2,5,8|2,7,12|1,3,5,7|tv|tv[4K]",
  },
  {
    id: "70_for_of_array_set_map",
    source: `
export function run(): string {
  const out: string[] = [];
  for (let x of [1, 2, 3]) {
    x = x * 2;
    out.push(String(x));
  }
  const s = new Set<string>(["x", "y"]);
  for (const v of s) out.push(v);
  const m = new Map<string, number>();
  m.set("k1", 10);
  m.set("k2", 20);
  for (const [k, v] of m.entries()) out.push(\`\${k}=\${v}\`);
  for (const k of m.keys()) out.push(k);
  for (const v of m.values()) out.push(String(v));
  return out.join("|");
}
`,
    expected: "2|4|6|x|y|k1=10|k2=20|k1|k2|10|20",
  },
  {
    id: "71_for_of_destr_obj",
    source: `
type Entry = { id: string; count?: number };
export function run(): string {
  const list: Entry[] = [{ id: "a", count: 2 }, { id: "b" }, { id: "c", count: 5 }];
  let total = 0;
  const ids: string[] = [];
  for (const { id, count = 1 } of list) {
    ids.push(id);
    total += count;
  }
  return ids.join(",") + ":" + String(total);
}
`,
    expected: "a,b,c:8",
  },
  {
    id: "72_switch_literal_union_grouped",
    source: `
type Status = "idle" | "loading" | "ready" | "error";
function classify(s: Status): string {
  switch (s) {
    case "idle":
    case "loading":
      return "pending";
    case "ready":
      return "ok";
    case "error":
      return "fail";
  }
}
export function run(): string {
  const all: Status[] = ["idle", "loading", "ready", "error"];
  return all.map(s => classify(s)).join("|");
}
`,
    expected: "pending|pending|ok|fail",
  },
  {
    id: "73_labeled_break_continue",
    source: `
export function run(): string {
  const hits: string[] = [];
  outer: for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      if (j === 1) continue outer;
      if (i === 2) break outer;
      hits.push(\`\${i},\${j}\`);
    }
  }
  return hits.join("|");
}
`,
    expected: "0,0|1,0",
  },
  {
    id: "74_labeled_while_forof",
    source: `
export function run(): string {
  let found = "";
  const rows: string[][] = [["a", "b"], ["c", "target", "d"], ["e"]];
  search: for (const row of rows) {
    for (const cell of row) {
      if (cell === "target") {
        found = cell;
        break search;
      }
    }
  }
  let n = 0;
  loop: while (n < 10) {
    n++;
    if (n === 3) break loop;
  }
  return \`\${found}|\${n}\`;
}
`,
    expected: "target|3",
  },

  // === 2. Stdlib: Object, Promise, String, Array, Math, Number, JSON (26) ===
  {
    id: "75_object_keys_values_entries_record",
    source: `
type Scores = { drama: number; sciFi: number; comedy: number };
export function run(): string {
  const s: Scores = { drama: 3, sciFi: 8, comedy: 5 };
  const ks = Object.keys(s);
  const vs = Object.values(s);
  const es = Object.entries(s).map(([k, v]) => \`\${k}=\${v}\`);
  return ks.join(",") + "|" + vs.join(",") + "|" + es.join(",");
}
`,
    expected: "drama,sciFi,comedy|3,8,5|drama=3,sciFi=8,comedy=5",
  },
  {
    id: "76_object_dict_from_entries",
    source: `
export function run(): string {
  const pairs: [string, number][] = [["a", 1], ["b", 2], ["a", 3]];
  const rec: Record<string, number> = Object.fromEntries(pairs);
  const ks = Object.keys(rec);
  const vs = Object.values(rec);
  const es = Object.entries(rec).map(([k, v]) => \`\${k}:\${v}\`);
  return ks.join(",") + "|" + vs.join(",") + "|" + es.join(",") + "|" + String(rec["b"] ?? 0) + "|" + String(rec["missing"] ?? -1);
}
`,
    expected: "a,b|3,2|a:3,b:2|2|-1",
  },
  {
    id: "77_promise_all_concurrent",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";
async function fetchItem(id: number): Promise<string> {
  await delay(1);
  return "item-" + String(id);
}
export async function run(): Promise<string> {
  const a = await Promise.all([fetchItem(1), fetchItem(2)]);
  const b = await Promise.all([3, 4, 5].map(id => fetchItem(id)));
  return a.join(",") + "|" + b.join(",");
}
`,
    expected: "item-1,item-2|item-3,item-4,item-5",
  },
  {
    id: "78_promise_all_reject_cancels",
    async: true,
    source: `
import { delay, errorMessage } from "@plasma-media/kiln";
async function failFast(): Promise<string> {
  await delay(1);
  throw new Error("boom");
}
async function okSlow(): Promise<string> {
  await delay(50);
  return "ok";
}
export async function run(): Promise<string> {
  try {
    await Promise.all([failFast(), okSlow()]);
    return "no-err";
  } catch (e) {
    return "caught:" + errorMessage(e);
  }
}
`,
    expected: "caught:boom",
  },
  {
    id: "79_promise_race_cancels_loser",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";
async function fast(): Promise<string> {
  await delay(5);
  return "fast";
}
async function slow(): Promise<string> {
  await delay(200);
  return "slow";
}
export async function run(): Promise<string> {
  const winner = await Promise.race([slow(), fast()]);
  return "winner:" + winner;
}
`,
    expected: "winner:fast",
  },
  {
    id: "80_promise_all_settled_mixed",
    async: true,
    source: `
import { delay, errorMessage } from "@plasma-media/kiln";
async function task(ok: boolean, label: string): Promise<string> {
  await delay(1);
  if (!ok) throw new Error("err:" + label);
  return "ok:" + label;
}
export async function run(): Promise<string> {
  const res = await Promise.allSettled([task(true, "a"), task(false, "b"), task(true, "c")]);
  const out: string[] = [];
  for (const r of res) {
    switch (r.status) {
      case "fulfilled":
        out.push("F:" + r.value);
        break;
      case "rejected":
        out.push("R:" + errorMessage(r.reason));
        break;
    }
  }
  return out.join("|");
}
`,
    expected: "F:ok:a|R:err:b|F:ok:c",
  },
  {
    id: "81_str_replace_replace_all",
    source: `
export function run(): string {
  const s = "a-b-a-c";
  return [
    s.replace("a", "X"),
    s.replaceAll("a", "X"),
    "ab".replace("", "!"),
    "ab".replaceAll("", "-"),
    "1,234,567".replaceAll(",", " "),
  ].join("|");
}
`,
    expected: "X-b-a-c|X-b-X-c|!ab|-a-b-|1 234 567",
  },
  {
    id: "82_str_split_limit",
    source: `
export function run(): string {
  return [
    "a,b,c,d".split(",", 2).join("-"),
    String("a,b,c".split(",", 0).length),
    "abc".split("", 2).join("."),
    "a::b::c".split("::").join("|"),
  ].join("/");
}
`,
    expected: "a-b/0/a.b/a|b|c",
  },
  {
    id: "83_str_trim_variants",
    source: `
export function run(): string {
  const s = "\\u00A0  hello \\t\\n\\u2003";
  return [
    "[" + s.trim() + "]",
    "[" + s.trimStart() + "]",
    "[" + s.trimEnd() + "]",
  ].join("|").replaceAll("\\t", "T").replaceAll("\\n", "N").replaceAll("\\u00A0", "_").replaceAll("\\u2003", "E");
}
`,
    expected: "[hello]|[hello TNE]|[_  hello]",
  },
  {
    id: "84_str_starts_ends_includes_pos",
    source: `
export function run(): string {
  const s = "btih:abcd1234/0";
  return [
    String(s.startsWith("btih:")),
    String(s.startsWith("abcd", 5)),
    String(s.endsWith("/0")),
    String(s.endsWith("abcd", 9)),
    String(s.includes("1234", 5)),
    String(s.includes("1234", 11)),
    String(s.indexOf("a")),
    String(s.lastIndexOf("0")),
  ].join("|");
}
`,
    expected: "true|true|true|true|true|false|5|14",
  },
  {
    id: "85_str_pad_start_end",
    source: `
export function run(): string {
  return [
    "5".padStart(3, "0"),
    "123".padStart(2, "0"),
    "x".padStart(5, "ab"),
    "x".padEnd(5, "ab"),
    "hi".padStart(4),
  ].join("|");
}
`,
    expected: "005|123|ababx|xabab|  hi",
  },
  {
    id: "86_str_case_root_and_locale_compare",
    source: `
export function run(): string {
  const words: string[] = ["Banana", "Apple", "cherry", "apple"];
  const sorted = words.toSorted((a, b) => a.localeCompare(b));
  return [
    "Hello МиР".toLowerCase(),
    "Hello МиР".toUpperCase(),
    sorted.join(","),
    String("a".localeCompare("a")),
    String("a".localeCompare("b")),
    String("b".localeCompare("a")),
  ].join("|");
}
`,
    expected: "hello мир|HELLO МИР|Apple,apple,Banana,cherry|0|-1|1",
  },
  {
    id: "87_str_at_substring_repeat",
    source: `
export function run(): string {
  const s = "plasma";
  return [
    s.at(0) ?? "none",
    s.at(-1) ?? "none",
    s.at(99) ?? "none",
    s.substring(1, 4),
    s.substring(4, 1),
    "ab".repeat(3),
  ].join("|");
}
`,
    expected: "p|a|none|las|las|ababab",
  },
  {
    id: "88_arr_some_every_flatmap",
    source: `
export function run(): string {
  const nums: number[] = [2, 4, 6];
  const expanded = nums.flatMap(n => [n, n + 1]);
  return [
    String(nums.some(n => n > 5)),
    String(nums.some(n => n > 10)),
    String(nums.every(n => n % 2 === 0)),
    String(nums.every(n => n < 5)),
    expanded.join(","),
  ].join("|");
}
`,
    expected: "true|false|true|false|2,3,4,5,6,7",
  },
  {
    id: "89_arr_find_index_last_at",
    source: `
export function run(): string {
  const xs: number[] = [10, 25, 30, 25, 5];
  return [
    String(xs.findIndex(x => x === 25)),
    String(xs.findIndex(x => x === 99)),
    String(xs.findLast(x => x > 20) ?? -1),
    String(xs.findLast(x => x > 99) ?? -1),
    String(xs.findLastIndex(x => x === 25)),
    String(xs.at(0) ?? -1),
    String(xs.at(-1) ?? -1),
    String(xs.at(-10) ?? -1),
  ].join("|");
}
`,
    expected: "1|-1|25|-1|3|10|5|-1",
  },
  {
    id: "90_arr_slice_concat_join",
    source: `
export function run(): string {
  const a: number[] = [1, 2, 3, 4];
  const b: number[] = [5, 6];
  const c: (string | null)[] = ["x", null, "y"];
  return [
    a.slice(1, 3).join(","),
    a.slice(-2).join(","),
    a.concat(b, [7]).join(","),
    c.join("-"),
  ].join("|");
}
`,
    expected: "2,3|3,4|1,2,3,4,5,6,7|x--y",
  },
  {
    id: "91_arr_includes_indexof_lastindexof",
    source: `
export function run(): string {
  const xs: number[] = [1, 2, 0 / 0, 2, 3];
  return [
    String(xs.includes(2)),
    String(xs.includes(2, 4)),
    String(xs.includes(0 / 0)),
    String(xs.indexOf(2)),
    String(xs.indexOf(2, 2)),
    String(xs.lastIndexOf(2)),
    String(xs.lastIndexOf(2, 2)),
  ].join("|");
}
`,
    expected: "true|false|true|1|3|3|1",
  },
  {
    id: "92_arr_to_sorted_to_reversed",
    source: `
export function run(): string {
  const orig: number[] = [3, 1, 2];
  const sorted = orig.toSorted((a, b) => a - b);
  const rev = orig.toReversed();
  return orig.join(",") + "|" + sorted.join(",") + "|" + rev.join(",");
}
`,
    expected: "3,1,2|1,2,3|2,1,3",
  },
  {
    id: "93_math_extended",
    source: `
export function run(): string {
  const xs: number[] = [4, -2, 9, 1];
  return [
    String(Math.sign(-5)),
    String(Math.sign(0)),
    String(Math.sign(5)),
    String(Math.sqrt(16)),
    String(Math.pow(2, 10)),
    String(Math.clz32(1)),
    String(Math.min(...xs)),
    String(Math.max(...xs)),
    String(Math.round(Math.PI * 100)),
  ].join("|");
}
`,
    expected: "-1|0|1|4|1024|31|-2|9|314",
  },
  {
    id: "94_number_parse_int",
    source: `
export function run(): string {
  return [
    String(Number.parseInt("  42px", 10)),
    String(parseInt("0x1f")),
    String(parseInt("1011", 2)),
    String(Number.parseInt("-0", 10)),
    String(Number.parseInt("abc", 10)),
    String(parseInt("10", 37)),
    String(parseInt("ff", 16)),
  ].join("|");
}
`,
    expected: "42|31|11|0|NaN|NaN|255",
  },
  {
    id: "95_number_parse_float",
    source: `
export function run(): string {
  return [
    String(Number.parseFloat("  3.14rem")),
    String(parseFloat("-2.5e2x")),
    String(parseFloat("Infinity")),
    String(parseFloat("-Infinity")),
    String(parseFloat("nope")),
    String(parseFloat(".5")),
  ].join("|");
}
`,
    expected: "3.14|-250|Infinity|-Infinity|NaN|0.5",
  },
  {
    id: "96_number_predicates_constants",
    source: `
export function run(): string {
  return [
    String(Number.isFinite(42)),
    String(Number.isFinite(Number.POSITIVE_INFINITY)),
    String(Number.isInteger(4.0)),
    String(Number.isInteger(4.5)),
    String(Number.isNaN(Number.NaN)),
    String(Number.MAX_SAFE_INTEGER),
    String(Number.MIN_SAFE_INTEGER),
  ].join("|");
}
`,
    expected: "true|false|true|false|true|9007199254740991|-9007199254740991",
  },
  {
    id: "97_json_decode_record_valid",
    source: `
import { jsonDecode, intToNumber, type Int } from "@plasma-media/kiln";
type PageDto = { version: Int; title: string; tags: string[]; note?: string; scores: Record<string, number> };
export function run(): string {
  const raw = '{"version":2,"title":"Home","tags":["a","b"],"scores":{"drama":4.5}}';
  const res = jsonDecode<PageDto>(raw);
  if (res.ok) {
    const v = res.value;
    return \`\${intToNumber(v.version)}|\${v.title}|\${v.tags.join(",")}|note=\${v.note ?? "none"}|\${v.scores["drama"] ?? 0}\`;
  }
  return "err:" + res.error;
}
`,
    expected: "2|Home|a,b|note=none|4.5",
  },
  {
    id: "98_json_decode_union",
    source: `
import { jsonDecode } from "@plasma-media/kiln";
type Event = { kind: "play"; pos: number } | { kind: "stop"; reason: string };
export function run(): string {
  const r1 = jsonDecode<Event>('{"kind":"play","pos":120}');
  const r2 = jsonDecode<Event>('{"kind":"stop","reason":"eof"}');
  const fmt = (ev: Event): string => {
    switch (ev.kind) {
      case "play": return "P:" + String(ev.pos);
      case "stop": return "S:" + ev.reason;
    }
  };
  const s1 = r1.ok ? fmt(r1.value) : r1.error;
  const s2 = r2.ok ? fmt(r2.value) : r2.error;
  return s1 + "|" + s2;
}
`,
    expected: "P:120|S:eof",
  },
  {
    id: "99_json_decode_errors_no_leak",
    source: `
import { jsonDecode, type Int } from "@plasma-media/kiln";
type User = { id: string; age: Int };
export function run(): string {
  const r1 = jsonDecode<User>('{bad SECRET_TOKEN_XYZ');
  const r2 = jsonDecode<User>('{"id":"u1"}');
  const r3 = jsonDecode<User>('{"id":"u1","age":3.5}');
  const r4 = jsonDecode<User>('[]');
  const e1 = !r1.ok ? r1.error : "ok";
  const e2 = !r2.ok ? r2.error : "ok";
  const e3 = !r3.ok ? r3.error : "ok";
  const e4 = !r4.ok ? r4.error : "ok";
  const leaked = e1.includes("SECRET_TOKEN_XYZ");
  return [e1, e2, e3, e4, String(leaked)].join("|");
}
`,
    expected: "invalid_json|missing_field:$.age|expected_int:$.age|expected_object:$|false",
  },
  {
    id: "100_json_encode_roundtrip",
    source: `
import { jsonDecode, jsonEncode, int, intToNumber, type Int } from "@plasma-media/kiln";
type Item = { id: string; page: Int; active: boolean };
export function run(): string {
  const orig: Item = { id: "x1", page: int(3), active: true };
  const encoded = jsonEncode<Item>(orig);
  const decoded = jsonDecode<Item>(encoded);
  if (decoded.ok) {
    return \`\${decoded.value.id}|\${intToNumber(decoded.value.page)}|\${decoded.value.active}\`;
  }
  return "fail:" + decoded.error;
}
`,
    expected: "x1|3|true",
  },

  // === 3. Int arithmetic inference & Multi-file (4) ===
  {
    id: "101_int_inferred_ops",
    source: `
import { int, intToNumber, errorMessage, type Int } from "@plasma-media/kiln";
function sumNum(a: Int, b: Int): number {
  const s = a + b;
  return s;
}
function linearInt(a: Int, b: Int, c: Int): Int {
  return int(a * b - c);
}
export function run(): string {
  let overflowed = "";
  try {
    sumNum(int(2147483647), int(1));
  } catch (e) {
    overflowed = errorMessage(e);
  }
  return [
    String(sumNum(int(10), int(25))),
    String(intToNumber(linearInt(int(6), int(7), int(2)))),
    overflowed,
  ].join("|");
}
`,
    expected: "35|40|IntOverflow: 2147483648",
  },
  {
    id: "102_multifile_generic_dto",
    extraFiles: {
      "mf102_types.ts": `export type Page<T> = { items: T[]; total: number };`,
      "mf102_helpers.ts": `import type { Page } from "./mf102_types";\nexport function pageSummary<T>(p: Page<T>, label: (x: T) => string): string {\n  return String(p.total) + ":" + p.items.map(label).join(",");\n}`,
      "mf102_reexp.ts": `export { pageSummary as summarizePage } from "./mf102_helpers";\nexport type { Page } from "./mf102_types";`,
    },
    source: `
import { summarizePage, type Page } from "./mf102_reexp";
export function run(): string {
  const p: Page<string> = { items: ["one", "two"], total: 2 };
  return summarizePage(p, s => s.toUpperCase());
}
`,
    expected: "2:ONE,TWO",
  },
  {
    id: "103_multifile_aliased_imports",
    extraFiles: {
      "mf103_math.ts": `export const FACTOR = 3;\nexport function scale(n: number): number { return n * FACTOR; }`,
    },
    source: `
import { scale as mul3, FACTOR as F } from "./mf103_math";
export function run(): string {
  return String(mul3(4)) + "|" + String(F);
}
`,
    expected: "12|3",
  },
  {
    id: "104_multifile_union_narrowing",
    extraFiles: {
      "mf104_state.ts": `export type LoadState = { kind: "loading" } | { kind: "content"; count: number } | { kind: "failed"; msg: string };`,
    },
    source: `
import type { LoadState } from "./mf104_state";
function render(s: LoadState): string {
  switch (s.kind) {
    case "loading": return "L";
    case "content": return "C:" + String(s.count);
    case "failed": return "F:" + s.msg;
  }
}
export function run(): string {
  const states: LoadState[] = [{ kind: "loading" }, { kind: "content", count: 12 }, { kind: "failed", msg: "net" }];
  return states.map(s => render(s)).join("|");
}
`,
    expected: "L|C:12|F:net",
  },

  // === 4. Real Plasma Home Logic Fragments (10) ===
  {
    id: "105_plasma_near_row_end",
    source: `
import { int, type Int } from "@plasma-media/kiln";
const ROW_PRELOAD_AHEAD: Int = int(6);
function nearRowEnd(lastVisible: Int, total: Int, ahead: Int = ROW_PRELOAD_AHEAD): boolean {
  return total > int(0) && lastVisible >= total - ahead;
}
export function run(): string {
  return [
    String(nearRowEnd(int(-1), int(0))),
    String(nearRowEnd(int(5), int(20))),
    String(nearRowEnd(int(14), int(20))),
    String(nearRowEnd(int(8), int(10), int(2))),
  ].join("|");
}
`,
    expected: "false|false|true|true",
  },
  {
    id: "106_plasma_hide_empty_rows",
    source: `
type RowState = { kind: "loading" } | { kind: "content"; items: string[] } | { kind: "failed" };
type HomeRow = { id: string; hideWhenEmpty: boolean; hasRefreshError: boolean; state: RowState };
function isEmptyFeedRow(row: HomeRow): boolean {
  if (!row.hideWhenEmpty || row.hasRefreshError) return false;
  switch (row.state.kind) {
    case "content": return row.state.items.length === 0;
    case "loading":
    case "failed":
      return false;
  }
}
function hideEmptyRows(rows: HomeRow[], focused: string | null, onScreen: Set<string>): HomeRow[] {
  if (!rows.some(r => isEmptyFeedRow(r))) return rows;
  const focusIndex = rows.findIndex(r => r.id === focused);
  return rows.filter((row, index) => !isEmptyFeedRow(row) || (index < focusIndex && onScreen.has(row.id)));
}
export function run(): string {
  const rows: HomeRow[] = [
    { id: "r0", hideWhenEmpty: true, hasRefreshError: false, state: { kind: "content", items: [] } },
    { id: "r1", hideWhenEmpty: true, hasRefreshError: false, state: { kind: "content", items: ["m1"] } },
    { id: "r2", hideWhenEmpty: true, hasRefreshError: false, state: { kind: "content", items: [] } },
    { id: "r3", hideWhenEmpty: false, hasRefreshError: false, state: { kind: "content", items: [] } },
  ];
  const kept = hideEmptyRows(rows, "r1", new Set<string>(["r0", "r1"]));
  const offscreen = hideEmptyRows(rows, "r1", new Set<string>(["r1"]));
  return kept.map(r => r.id).join(",") + "|" + offscreen.map(r => r.id).join(",");
}
`,
    expected: "r0,r1,r3|r1,r3",
  },
  {
    id: "107_plasma_replaces_shown_cards",
    source: `
type Row = { ids: string[] };
function replacesShownCards(shown: Row | null, next: Row | null): boolean {
  if (shown === null || next === null) return shown !== next;
  if (shown.ids.length === 0) return false;
  if (next.ids.length < shown.ids.length) return true;
  for (let i = 0; i < shown.ids.length; i++) {
    if (next.ids[i] !== shown.ids[i]) return true;
  }
  return false;
}
export function run(): string {
  const page1: Row = { ids: ["a", "b"] };
  const page2: Row = { ids: ["a", "b", "c", "d"] };
  const refreshed: Row = { ids: ["a", "x", "c"] };
  const emptied: Row = { ids: [] };
  return [
    String(replacesShownCards(page1, page2)),
    String(replacesShownCards(page1, refreshed)),
    String(replacesShownCards(page1, emptied)),
    String(replacesShownCards(emptied, page1)),
    String(replacesShownCards(page1, null)),
  ].join("|");
}
`,
    expected: "false|true|true|false|true",
  },
  {
    id: "108_plasma_order_genre_sections",
    source: `
type Section = { id: string; genreId: string | null };
type Genre = { id: string; name: string };
function orderGenreSections(sections: Section[], genres: Genre[], taste: Record<string, number>): Section[] {
  const genreSections = sections.filter(s => s.genreId !== null);
  if (genreSections.length < 2 || genres.length === 0 || Object.keys(taste).length === 0) return sections;
  const knownIds = new Set<string>(genres.map(g => g.id));
  const known = genreSections.filter(s => s.genreId !== null && knownIds.has(s.genreId));
  const unknown = genreSections.filter(s => s.genreId === null || !knownIds.has(s.genreId));
  const ranked = known.toSorted((a, b) => {
    const sa = a.genreId !== null ? (taste[a.genreId] ?? 0) : 0;
    const sb = b.genreId !== null ? (taste[b.genreId] ?? 0) : 0;
    return sb - sa;
  });
  const ordered = ranked.concat(unknown);
  let cursor = 0;
  return sections.map(s => {
    if (s.genreId === null) return s;
    const pick = ordered[cursor];
    cursor++;
    return pick;
  });
}
export function run(): string {
  const sections: Section[] = [
    { id: "trend", genreId: null },
    { id: "g_com", genreId: "comedy" },
    { id: "g_sci", genreId: "scifi" },
    { id: "g_unk", genreId: "mystery" },
    { id: "top", genreId: null },
    { id: "g_dra", genreId: "drama" },
  ];
  const genres: Genre[] = [{ id: "comedy", name: "Comedy" }, { id: "scifi", name: "Sci-Fi" }, { id: "drama", name: "Drama" }];
  const taste: Record<string, number> = { scifi: 0.7, drama: 0.25, comedy: 0.05 };
  return orderGenreSections(sections, genres, taste).map(s => s.id).join(",");
}
`,
    expected: "trend,g_sci,g_dra,g_com,top,g_unk",
  },
  {
    id: "109_plasma_progress_policy_decide",
    source: `
const MIN_RESUME_MS = 30000;
const REWIND_ON_RESUME_MS = 5000;
const FINISHED_RATIO = 0.92;
const FINISH_TAIL_MS = 180000;

type SavedProgress = { positionMs: number; durationMs: number; finished: boolean; generation: number; updatedAtMs: number };
type ResumeDecision =
  | { kind: "fromStart"; generation: number }
  | { kind: "continue"; positionMs: number; generation: number }
  | { kind: "offer"; positionMs: number; durationMs: number; generation: number };

function isFinished(positionMs: number, durationMs: number, ended: boolean = false): boolean {
  if (ended) return true;
  if (durationMs <= 0 || positionMs <= 0) return false;
  return positionMs >= durationMs * FINISHED_RATIO ||
    (durationMs > FINISH_TAIL_MS * 4 && durationMs - positionMs <= FINISH_TAIL_MS);
}

function resumePosition(positionMs: number): number {
  return Math.max(0, positionMs - REWIND_ON_RESUME_MS);
}

function decide(sameSource: SavedProgress | null, otherSource: SavedProgress | null): ResumeDecision {
  const latest =
    sameSource !== null && otherSource !== null
      ? (sameSource.updatedAtMs >= otherSource.updatedAtMs ? sameSource : otherSource)
      : (sameSource ?? otherSource);
  const generation = latest?.generation ?? 0;
  if (sameSource !== null && sameSource === latest) {
    if (sameSource.finished) return { kind: "fromStart", generation: generation + 1 };
    if (sameSource.positionMs < MIN_RESUME_MS) return { kind: "fromStart", generation };
    return { kind: "continue", positionMs: resumePosition(sameSource.positionMs), generation };
  }
  if (otherSource !== null && !otherSource.finished && otherSource.positionMs >= MIN_RESUME_MS) {
    return { kind: "offer", positionMs: resumePosition(otherSource.positionMs), durationMs: otherSource.durationMs, generation };
  }
  return { kind: "fromStart", generation: latest?.finished === true ? generation + 1 : generation };
}

function fmt(d: ResumeDecision): string {
  switch (d.kind) {
    case "fromStart": return \`start:\${d.generation}\`;
    case "continue": return \`cont:\${d.positionMs}:\${d.generation}\`;
    case "offer": return \`offer:\${d.positionMs}/\${d.durationMs}:\${d.generation}\`;
  }
}

export function run(): string {
  const s1: SavedProgress = { positionMs: 65000, durationMs: 3600000, finished: false, generation: 2, updatedAtMs: 100 };
  const s2: SavedProgress = { positionMs: 120000, durationMs: 3500000, finished: false, generation: 3, updatedAtMs: 200 };
  const fin: SavedProgress = { positionMs: 3500000, durationMs: 3600000, finished: true, generation: 4, updatedAtMs: 300 };
  return [
    String(isFinished(3450000, 3600000)),
    String(isFinished(50000, 3600000)),
    fmt(decide(s1, null)),
    fmt(decide(s1, s2)),
    fmt(decide(fin, s2)),
  ].join("|");
}
`,
    expected: "true|false|cont:60000:2|offer:115000/3500000:3|start:5",
  },
  {
    id: "110_plasma_up_next_episode",
    source: `
type EpisodeRef = { series: string; season: number; episode: number };
type SeasonSummary = { number: number; episodeCount: number };
type ContinueItem = { id: string; isNew: boolean; viewedAtMs: number };

function nextEpisode(last: EpisodeRef, seasons: SeasonSummary[], lastAired: EpisodeRef): EpisodeRef | null {
  const regular = seasons
    .filter(s => s.number >= 1 && s.episodeCount > 0)
    .toSorted((a, b) => a.number - b.number);
  const current = regular.find(s => s.number === last.season) ?? null;
  if (current === null) {
    if (lastAired.season === last.season && last.episode < lastAired.episode) {
      return { series: last.series, season: last.season, episode: last.episode + 1 };
    }
    return null;
  }
  if (last.episode < current.episodeCount) {
    return { series: last.series, season: last.season, episode: last.episode + 1 };
  }
  const nextSeason = regular.find(s => s.number > last.season) ?? null;
  return nextSeason !== null ? { series: last.series, season: nextSeason.number, episode: 1 } : null;
}

function orderContinue(items: ContinueItem[]): ContinueItem[] {
  return items.toSorted((a, b) => {
    if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
    return b.viewedAtMs - a.viewedAtMs;
  });
}

export function run(): string {
  const seasons: SeasonSummary[] = [{ number: 0, episodeCount: 2 }, { number: 2, episodeCount: 8 }, { number: 1, episodeCount: 10 }];
  const aired: EpisodeRef = { series: "s1", season: 2, episode: 4 };
  const n1 = nextEpisode({ series: "s1", season: 1, episode: 9 }, seasons, aired);
  const n2 = nextEpisode({ series: "s1", season: 1, episode: 10 }, seasons, aired);
  const ordered = orderContinue([
    { id: "old", isNew: false, viewedAtMs: 100 },
    { id: "new1", isNew: true, viewedAtMs: 50 },
    { id: "recent", isNew: false, viewedAtMs: 300 },
    { id: "new2", isNew: true, viewedAtMs: 200 },
  ]);
  const f = (e: EpisodeRef | null): string => (e !== null ? \`S\${e.season}E\${e.episode}\` : "none");
  return f(n1) + "|" + f(n2) + "|" + ordered.map(x => x.id).join(",");
}
`,
    expected: "S1E10|S2E1|new2,new1,recent,old",
  },
  {
    id: "111_plasma_watch_states_leaf",
    source: `
const MIN_RESUME_MS = 30000;
type ProgressRow = { positionMs: number; durationMs: number; finished: boolean; updatedAtMs: number; isSeries: boolean };
type MarkRow = { watched: boolean; updatedAtMs: number };
type WatchState =
  | { kind: "none" }
  | { kind: "inProgress"; positionMs: number }
  | { kind: "watched"; atMs: number };

function markedWatched(row: ProgressRow, mark: MarkRow | null): boolean {
  return mark !== null && mark.watched && mark.updatedAtMs >= row.updatedAtMs;
}

function leafState(row: ProgressRow, mark: MarkRow | null): WatchState {
  const resumable = !row.finished && row.positionMs >= MIN_RESUME_MS;
  const markIsNewer = mark !== null && mark.updatedAtMs >= row.updatedAtMs;
  if (resumable && !markedWatched(row, mark)) {
    return { kind: "inProgress", positionMs: row.positionMs };
  }
  if (mark !== null && (markIsNewer || !resumable)) {
    return mark.watched ? { kind: "watched", atMs: mark.updatedAtMs } : { kind: "none" };
  }
  if (row.finished && !row.isSeries) {
    return { kind: "watched", atMs: row.updatedAtMs };
  }
  return { kind: "none" };
}

function fmt(w: WatchState): string {
  switch (w.kind) {
    case "none": return "none";
    case "inProgress": return "prog:" + String(w.positionMs);
    case "watched": return "done:" + String(w.atMs);
  }
}

export function run(): string {
  const p: ProgressRow = { positionMs: 60000, durationMs: 3600000, finished: false, updatedAtMs: 500, isSeries: false };
  const newerMark: MarkRow = { watched: true, updatedAtMs: 600 };
  const olderMark: MarkRow = { watched: true, updatedAtMs: 400 };
  const unmark: MarkRow = { watched: false, updatedAtMs: 700 };
  return [
    fmt(leafState(p, null)),
    fmt(leafState(p, newerMark)),
    fmt(leafState(p, olderMark)),
    fmt(leafState({ positionMs: 1000, durationMs: 3600000, finished: false, updatedAtMs: 500, isSeries: false }, unmark)),
  ].join("|");
}
`,
    expected: "prog:60000|done:600|prog:60000|none",
  },
  {
    id: "112_plasma_watch_next_selection",
    source: `
const PROGRAM_LIMIT = 5;
const MIN_RESUME_MS = 30000;
type ContEntry = { key: string; positionMs: number };
type NewsEntry = { key: string };
type ExistingEntry = { key: string; isNew: boolean };

export function run(): string {
  const rows: ContEntry[] = [
    { key: "m1", positionMs: 50000 },
    { key: "m1", positionMs: 90000 },
    { key: "m2", positionMs: 10000 },
    { key: "m3", positionMs: 45000 },
  ];
  const seenCont = new Set<string>();
  const continuations: ContEntry[] = [];
  for (const r of rows) {
    if (r.positionMs >= MIN_RESUME_MS && !seenCont.has(r.key)) {
      seenCont.add(r.key);
      continuations.push(r);
      if (continuations.length >= PROGRAM_LIMIT) break;
    }
  }
  const usedKeys = new Set<string>(rows.map(r => r.key));
  const news: NewsEntry[] = [{ key: "m1" }, { key: "s1" }, { key: "s2" }, { key: "s1" }];
  const freshSet = new Set<string>();
  const candidates: NewsEntry[] = [];
  for (const n of news) {
    if (!usedKeys.has(n.key) && !freshSet.has(n.key)) {
      freshSet.add(n.key);
      candidates.push(n);
    }
  }
  const preserve = new Set<string>(["old1", "s1"]);
  const existing: ExistingEntry[] = [{ key: "old1", isNew: true }, { key: "old2", isNew: false }, { key: "s1", isNew: true }];
  const available = Math.max(0, PROGRAM_LIMIT - continuations.length);
  const preserved: string[] = [];
  for (const e of existing) {
    if (preserved.length >= available) break;
    if (e.isNew && preserve.has(e.key) && !usedKeys.has(e.key) && !freshSet.has(e.key)) {
      preserved.push(e.key);
    }
  }
  const chosenNews = candidates.slice(0, Math.max(0, available - preserved.length));
  return [
    continuations.map(c => c.key).join(","),
    preserved.join(","),
    chosenNews.map(n => n.key).join(","),
  ].join("|");
}
`,
    expected: "m1,m3|old1|s1,s2",
  },
  {
    id: "113_plasma_home_page_cache_age",
    source: `
import { jsonDecode, now, intToNumber, type Int } from "@plasma-media/kiln";
const FRESH_PAGE_MS = 60 * 60 * 1000;
const USABLE_PAGE_MS = 7 * 24 * 60 * 60 * 1000;
type StoredFirstPage = { version: Int; totalPages: Int; items: string[] };

function classifyCache(rawJson: string, savedAtMs: number): string {
  const decoded = jsonDecode<StoredFirstPage>(rawJson);
  if (!decoded.ok) return "corrupt:" + decoded.error;
  const page = decoded.value;
  if (intToNumber(page.version) !== 1 || page.items.length === 0) return "empty";
  const age = now() - savedAtMs;
  if (age < 0 || age > USABLE_PAGE_MS) return "expired";
  if (age < FRESH_PAGE_MS) return "fresh:" + String(page.items.length);
  return "stale:" + String(page.items.length);
}

export function run(): string {
  const valid = '{"version":1,"totalPages":5,"items":["t1","t2"]}';
  const t = now();
  return [
    classifyCache(valid, t - 1000),
    classifyCache(valid, t - FRESH_PAGE_MS - 1000),
    classifyCache(valid, t - USABLE_PAGE_MS - 1000),
    classifyCache(valid, t + 5000),
    classifyCache("{broken", t - 1000),
  ].join("|");
}
`,
    expected: "fresh:2|stale:2|expired|expired|corrupt:invalid_json",
  },
  {
    id: "114_plasma_focus_held_and_row_hold",
    source: `
export function run(): string {
  const shown = new Map<string, string>();
  const pending = new Map<string, string>();
  const held = new Map<string, string>();
  const places = new Map<string, number>();
  places.set("continue", 0);
  places.set("for_you", 1);
  places.set("catalog", 10);

  let focused: string | null = "catalog";
  const log: string[] = [];

  const publish = (id: string, val: string): void => {
    shown.set(id, val);
    log.push(\`pub:\${id}=\${val}\`);
  };

  const submit = (id: string, val: string, changes: boolean): void => {
    const isNewRow = !shown.has(id);
    if (isNewRow && focused !== null && focused !== id && (places.get(focused) ?? 0) >= (places.get(id) ?? 0)) {
      pending.set(id, val);
      log.push(\`defer:\${id}\`);
      return;
    }
    if (focused === id && changes) {
      held.set(id, val);
      log.push(\`hold:\${id}\`);
      return;
    }
    publish(id, val);
  };

  const approach = (id: string | null): void => {
    focused = id;
    for (const [k, v] of pending.entries()) {
      if (id === null || (places.get(id) ?? 0) <= (places.get(k) ?? 0)) {
        pending.delete(k);
        publish(k, v);
      }
    }
    for (const [k, v] of held.entries()) {
      if (k !== id) {
        held.delete(k);
        publish(k, v);
      }
    }
  };

  shown.set("catalog", "v1");
  submit("continue", "c1", true); // above focus -> deferred
  submit("catalog", "v2", true);  // under focus -> held
  approach("continue");           // focus moved up -> both land
  return log.join("|");
}
`,
    expected: "defer:continue|hold:catalog|pub:continue=c1|pub:catalog=v2",
  },

  // === 5. Owner-scoped Promises & Implicit AbortSignal (4) ===
  {
    id: "115_async_saved_promise_later",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";
async function fetchTag(tag: string, log: string[]): Promise<string> {
  log.push("begin:" + tag);
  await delay(10);
  log.push("end:" + tag);
  return tag.toUpperCase();
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const p = fetchTag("home", log);
  log.push("after-start");
  const v = await p;
  return v + "|" + log.join(",");
}
`,
    expected: "HOME|begin:home,after-start,end:home",
  },
  {
    id: "116_async_promise_outlives_fn",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";
async function bgTask(log: string[]): Promise<void> {
  log.push("bg-start");
  await delay(15);
  log.push("bg-done");
}
async function spawnHelper(log: string[]): Promise<string> {
  const _p = bgTask(log);
  log.push("helper-return");
  return "spawned";
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const res = await spawnHelper(log);
  log.push("after-helper");
  await delay(40);
  return res + "|" + log.join(",");
}
`,
    expected: "spawned|bg-start,helper-return,after-helper,bg-done",
  },
  {
    id: "117_async_promise_all_saved_and_new",
    async: true,
    source: `
import { delay } from "@plasma-media/kiln";
async function load(name: string, ms: number): Promise<string> {
  await delay(ms);
  return name;
}
export async function run(): Promise<string> {
  const saved = load("saved", 10);
  const res = await Promise.all([saved, load("fresh", 5)]);
  return res.join("|");
}
`,
    expected: "saved|fresh",
  },
  {
    id: "118_async_owner_cancel_unawaited",
    async: true,
    source: `
import { delay, withAbort } from "@plasma-media/kiln";
async function orphan(log: string[]): Promise<void> {
  try {
    log.push("orphan-start");
    await delay(100);
    log.push("orphan-late");
  } finally {
    log.push("orphan-finally");
  }
}
async function startOwner(ac: AbortController, log: string[]): Promise<string> {
  return await withAbort<string>(ac.signal, async (): Promise<string> => {
    const _bg = orphan(log);
    await delay(100);
    return "done";
  });
}
export async function run(): Promise<string> {
  const log: string[] = [];
  const ac = new AbortController();
  const p = startOwner(ac, log);
  await delay(15);
  ac.abort("owner-closed");
  await delay(30);
  if (!ac.signal.aborted) await p;
  return log.join("|");
}
`,
    expected: "orphan-start|orphan-finally",
  },
  // === KILN-19a/4: push — ноль/много аргументов, spread в любом месте, возврат длины ===
  {
    id: "119_push_zero_and_multi",
    source: `
export function run(): string {
  const a: number[] = [1, 2];
  const l0 = a.push();
  const l1 = a.push(3, 4);
  return \`\${l0}|\${l1}|\${a.join(",")}\`;
}
`,
    expected: "2|4|1,2,3,4",
  },
  {
    id: "120_push_spread_anywhere",
    source: `
export function run(): string {
  const mid: number[] = [5, 6];
  const out: number[] = [1];
  out.push(0, ...mid, 9);
  return out.join(",");
}
`,
    expected: "1,0,5,6,9",
  },
  {
    id: "121_push_self_spread",
    source: `
export function run(): string {
  const b: number[] = [1, 2];
  const len = b.push(...b);
  return \`\${len}|\${b.join(",")}\`;
}
`,
    expected: "4|1,2,1,2",
  },
  // === KILN-19a/4: spread-запись другого типа — конструктор результата, источник один раз ===
  {
    id: "122_spread_record_diff_type",
    source: `
type Src = { a: number; b: string };
type Tgt = { a: number; b: string; c: number };
export function run(): string {
  const src: Src = { a: 1, b: "x" };
  const tgt: Tgt = { ...src, c: 7 };
  return \`\${tgt.a}|\${tgt.b}|\${tgt.c}\`;
}
`,
    expected: "1|x|7",
  },
  {
    id: "123_spread_record_same_type",
    source: `
type Box = { id: string; n: number };
export function run(): string {
  const base: Box = { id: "k", n: 1 };
  const copy: Box = { ...base, n: 2 };
  return \`\${copy.id}|\${copy.n}|\${base.n}\`;
}
`,
    expected: "k|2|1",
  },
];
