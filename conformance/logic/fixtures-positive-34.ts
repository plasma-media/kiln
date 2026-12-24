// KILN-34/2: the declared type reaches every object literal which becomes such a value.
export interface Positive34Fixture {
  id: string;
  source: string;
  extraFiles?: Record<string, string>;
  expected: string;
  async?: boolean;
}

const HEAD = `
type Card = { id: string; note?: string };
type Row = { id: string; title: string; cards: Card[] };
export function show(rows: Row[]): string {
  return rows.map(r => r.id + "/" + r.title + ":" + r.cards.map(c => c.id + (c.note ?? "")).join(",")).join(";");
}
`;

const typed = (id: string, body: string, expected: string, async = false): Positive34Fixture => ({
  id: `34_${id}`, source: `${HEAD}${body}`, expected, async,
});

export const POSITIVE_FIXTURES_34: Positive34Fixture[] = [
  typed("map", `
export function run(): string {
  const rows: Row[] = ["a", "b"].map(id => ({ id, title: id, cards: [] }));
  return show(rows);
}`, "a/a:;b/b:"),
  typed("map_annotated_callback", `
export function run(): string {
  const rows = ["a"].map((id): Row => ({ id, title: id, cards: [] }));
  const more = ["b"].map((id: string): Row => { return { id, title: id, cards: [] }; });
  return show(rows) + show(more);
}`, "a/a:b/b:"),
  typed("map_nested", `
export function run(): string {
  const rows: Row[] = ["a"].map(id => ({ id, title: id, cards: [1, 2].map(n => ({ id: id + String(n) })) }));
  return show(rows);
}`, "a/a:a1,a2"),
  typed("flatmap", `
export function run(): string {
  const rows: Row[] = ["a"].flatMap(id => [{ id, title: id, cards: [] }, { id: id + "2", title: id, cards: [{ id }] }]);
  return show(rows);
}`, "a/a:;a2/a:a"),
  typed("filter_map", `
export function run(): string {
  const rows: Row[] = ["a", "b"].filter(id => id !== "a").map(id => ({ id, title: id, cards: [] }));
  return show(rows);
}`, "b/b:"),
  typed("reduce", `
export function run(): string {
  const rows: Row[] = ["a", "b"].reduce((all: Row[], id) => [...all, { id, title: id, cards: [] }], []);
  const last: Row = ["c"].reduce((_row, id) => ({ id, title: id, cards: [] }), { id: "z", title: "z", cards: [] });
  return show(rows) + show([last]);
}`, "a/a:;b/b:c/c:"),
  typed("ternary_nullish", `
export function pick(flag: boolean, other: Row | null): Row {
  const a: Row = flag ? { id: "t", title: "t", cards: [] } : { id: "f", title: "f", cards: [] };
  return other ?? (flag ? a : { id: "n", title: a.title, cards: [] });
}
export function run(): string {
  return show([pick(true, null), pick(false, null)]);
}`, "t/t:;n/f:"),
  typed("function_returns", `
export function declared(id: string): Row { return { id, title: id, cards: [] }; }
export function inferred(id: string) { return { id, title: id, cards: [] }; }
export function run(): string {
  const make = (id: string): Row => ({ id, title: id, cards: [] });
  const loose = (id: string) => ({ id, title: id, cards: [{ id }] });
  const rows: Row[] = [declared("a"), inferred("b"), make("c"), loose("d")];
  const mapped: Row[] = ["e"].map(inferred);
  const viaLoose: Row[] = ["f"].map(loose);
  return show(rows) + show(mapped) + show(viaLoose);
}`, "a/a:;b/b:;c/c:;d/d:de/e:f/f:f"),
  typed("async", `
export async function load(id: string): Promise<Row> { return { id, title: id, cards: [] }; }
export async function many(): Promise<Row[]> { return ["a", "b"].map(id => ({ id, title: id, cards: [] })); }
export async function run(): Promise<string> {
  const rows: Row[] = await Promise.all(["c"].map(async id => ({ id, title: id, cards: [] })));
  return show([await load("z")]) + show(await many()) + show(rows);
}`, "z/z:a/a:;b/b:c/c:", true),
  typed("spread", `
export function run(): string {
  const base: Row = { id: "a", title: "a", cards: [] };
  const rows: Row[] = ["x"].map(title => ({ ...base, title }));
  const extra = { id: "b", cards: [] };
  const merged: Row = { ...extra, title: "m" };
  return show(rows) + show([merged]);
}`, "a/x:b/m:"),
  typed("containers", `
export function run(): string {
  const byId = new Map<string, Row>(["a"].map(id => [id, { id, title: id, cards: [] }]));
  byId.set("b", { id: "b", title: "b", cards: [] });
  const set = new Set<Card>([{ id: "s" }]);
  const nested: Row[][] = [["c"].map(id => ({ id, title: id, cards: [] }))];
  const dict: Record<string, Row> = { d: { id: "d", title: "d", cards: [] } };
  return show(Array.from(byId.values())) + show(nested[0]) + show(Object.values(dict)) + Array.from(set).map(c => c.id).join("");
}`, "a/a:;b/b:c/c:d/d:s"),
  typed("nullable_and_args", `
export function count(rows: Row[] | null, one: Row | null): number { return (rows?.length ?? 0) + (one === null ? 0 : 1); }
export function run(): string {
  let current: Row | null = null;
  current = ["a"].map(id => ({ id, title: id, cards: [] }))[0] ?? null;
  return String(count(["a", "b"].map(id => ({ id, title: id, cards: [] })), { id: "o", title: "o", cards: [] })) + show(current === null ? [] : [current]);
}`, "3a/a:"),
  typed("generic_project_function", `
export function wrap<T>(items: T[]): T[] { return items; }
export function first<T>(item: T): T[] { return [item]; }
export function apply<T, U>(item: T, make: (value: T) => U): U { return make(item); }
export function run(): string {
  const rows: Row[] = wrap(["a"].map(id => ({ id, title: id, cards: [] })));
  const one: Row[] = first({ id: "b", title: "b", cards: [] });
  const made: Row = apply("c", id => ({ id, title: id, cards: [] }));
  return show(rows) + show(one) + show([made]);
}`, "a/a:b/b:c/c:"),
  typed("push_and_fields", `
type Page = { rows: Row[]; next: Row | null };
export function run(): string {
  const rows: Row[] = [];
  rows.push(...["a"].map(id => ({ id, title: id, cards: [] })));
  const page: Page = { rows: ["b"].map(id => ({ id, title: id, cards: [] })), next: null };
  const next: Page = { ...page, next: ["c"].map(id => ({ id, title: id, cards: [] }))[0] ?? null };
  const from = Array.from({ length: 1 }, (_, i) => ({ id: String(i), title: "f", cards: [] }));
  const all: Row[] = from;
  return show(rows) + show(page.rows) + show(next.next === null ? [] : [next.next]) + show(all);
}`, "a/a:b/b:c/c:0/f:"),
  typed("unions_and_optional", `
type Shape = { kind: "card"; card: Card } | { kind: "row"; row: Row };
export function name(s: Shape): string { return s.kind === "card" ? s.card.id + (s.card.note ?? "") : s.row.id; }
export function run(): string {
  const shapes: Shape[] = ["a", "b"].map(id => id === "a" ? { kind: "card", card: { id } } : { kind: "row", row: { id, title: id, cards: [] } });
  const cards: Card[] = ["c"].map(id => ({ id, note: "!" }));
  return shapes.map(name).join("") + cards.map(c => c.id + (c.note ?? "")).join("");
}`, "abc!"),
  {
    id: "34_other_file",
    extraFiles: { "34_types.ts": `export type Row = { id: string; title: string };
export function show(rows: Row[]): string { return rows.map(r => r.id + r.title).join(""); }` },
    source: `
import { show } from "./34_types";
import type { Row } from "./34_types";
export function run(): string {
  const rows: Row[] = ["a"].map(id => ({ id, title: id }));
  const one = (id: string): Row => ({ id, title: id });
  return show(rows) + show([one("b")]);
}`,
    expected: "aabb",
  },
];

// KILN-34/3: a call may leave out an optional parameter wherever the function came from.
const call = (id: string, body: string, expected: string, async = false): Positive34Fixture => ({
  id: `34_call_${id}`, source: body, expected, async,
});

export const POSITIVE_FIXTURES_34_CALLS: Positive34Fixture[] = [
  call("param", `
export function use(fmt: (n?: number) => string): string { return fmt() + fmt(2); }
export function run(): string { return use(n => String(n ?? 0)); }`, "02"),
  call("local_arrow", `
export function run(): string {
  const f = (n?: number) => String(n ?? 1);
  const g = (n = 5) => String(n);
  const h = (a: string, b?: number, c: number = 3) => a + String(b ?? 2) + String(c);
  return f() + f(4) + g() + g(6) + h("x") + h("y", 7) + h("z", 8, 9);
}`, "1456x23y73z89"),
  call("module_function", `
export function f(n?: number): string { return String(n ?? 1); }
export function g(n = 5, m: number = n + 1): string { return String(n) + String(m); }
export function run(): string { return f() + f(2) + g() + g(1) + g(1, 9); }`, "12561219"),
  call("record_field", `
type Api = { fmt: (n?: number) => string; join: (a: string, b?: string) => string };
export function use(api: Api): string { return api.fmt() + api.join("a") + api.join("a", "b"); }
export function run(): string {
  return use({ fmt: n => String(n ?? 0), join: (a, b) => a + (b ?? "-") });
}`, "0a-ab"),
  call("optional_call", `
export function use(f: ((n?: number) => string) | null, api: { g?: (n?: number) => string }): string {
  return (f?.() ?? "none") + (api.g?.() ?? "none");
}
export function run(): string { return use(n => String(n ?? 1), {}) + use(null, { g: n => String(n ?? 2) }); }`, "1nonenone2"),
  call("fewer_parameters", `
export function use(f: (a: number, b?: string) => string): string { return f(1) + f(2, "x"); }
export function one(a: number): string { return String(a); }
export function none(): string { return "n"; }
export function run(): string {
  const local = (a: number) => String(a * 2);
  return use(one) + use(none) + use(local) + use(() => "z") + use(a => String(a));
}`, "12nn24zz12"),
  call("optional_passed_where_required", `
export function use(f: (a: number) => string): string { return f(3); }
export function opt(a: number, b?: string): string { return String(a) + (b ?? "-"); }
export function dflt(a = 9): string { return String(a); }
export function run(): string {
  const local = (a?: number) => String(a ?? 0);
  return use(opt) + use(dflt) + use(local) + ["a"].map(x => dflt()).join("") + [1, 2].map(dflt).join("");
}`, "3-33912"),
  call("returned_and_stored", `
export function make(): (n?: number) => string { return n => String(n ?? 7); }
export function run(): string {
  const f = make();
  const list: ((n?: number) => string)[] = [f, make()];
  const map = new Map<string, (n?: number) => string>([["a", f]]);
  return f() + list.map(g => g()).join("") + (map.get("a")?.() ?? "") + make()() + make()(8);
}`, "7777" + "78"),
  call("union_and_types", `
export function use(f: (a?: string | null, b?: boolean) => string): string { return f() + f(null) + f("s", true); }
export function run(): string { return use((a, b) => (a ?? "-") + (b === true ? "!" : "")); }`, "--s!"),
  call("async", `
export async function load(id?: string): Promise<string> { return id ?? "d"; }
export async function use(f: (id?: string) => Promise<string>): Promise<string> { return (await f()) + (await f("e")); }
export async function run(): Promise<string> {
  const g = async (n = 2) => String(n);
  return (await use(load)) + (await load()) + (await g()) + (await g(3));
}`, "ded23", true),
  call("callback_of_project_function", `
export function each(items: string[], f: (item: string, at?: number) => string): string {
  return items.map((item, i) => f(item, i)).join("") + items.map(item => f(item)).join("");
}
export function run(): string { return each(["a"], (item, at) => item + String(at ?? 9)); }`, "a0a9"),
];

// Found by the screens of fixtures/kiln34: the type arrives through the parameter of a callback.
POSITIVE_FIXTURES_34.push(typed("callback_parameter", `
export function key(row: Row): string { return row.id; }
export function keys<T>(items: T[], keyed: (item: T) => string): string { return items.map(keyed).join(""); }
export function run(): string {
  const tabs = ["a", "b"].map(id => ({ id, title: id, cards: [] }));
  const made = [{ id: "c", title: "c", cards: [{ id: "x" }] }];
  return keys(tabs, key) + keys(made, (row: Row) => row.title);
}`, "abc"));

// KILN-34, round 2: a generic record keeps its arguments wherever it is named.
POSITIVE_FIXTURES_34.push(typed("generic_record", `
import { jsonDecode, jsonEncode } from "@plasma-media/kiln";
export interface Page<T> { items: T[]; next: string | null }
export type Box<T> = { value: T; label: string };
export type Tree<T> = { value: T; kids: Tree<T>[] };
export type Feed = { pages: Page<Row>[]; first: Box<Page<Row>> | null };
export function pageOf<T>(items: T[]): Page<T> { return { items, next: null }; }
export function size<T>(page: Page<T>): number { return page.items.length; }
export function count<T>(tree: Tree<T>): number { return 1 + tree.kids.reduce((n, kid) => n + count(kid), 0); }
export function run(): string {
  const page: Page<Row> = pageOf(["a"].map(id => ({ id, title: id, cards: [] })));
  const nested: Page<Page<Row>> = pageOf([page, pageOf<Row>([])]);
  const box: Box<Page<Row>> = { value: page, label: "l" };
  const feed: Feed = { pages: [page], first: box };
  const tree: Tree<number> = { value: 1, kids: [{ value: 2, kids: [] }] };
  const result = jsonDecode<Page<Row>>(jsonEncode<Page<Row>>(page));
  const read: Page<Row> = result.ok ? result.value : pageOf<Row>([]);
  const copy = structuredClone(page);
  return show(read.items) + show(copy.items) + String(size(nested)) + String(nested.items[0].items.length)
    + String(feed.pages.length) + (feed.first?.label ?? "") + String(count(tree));
}`, "a/a:a/a:211l2"));

// KILN-34, round 2: a computed key in the literal of a dictionary.
POSITIVE_FIXTURES_34.push(typed("computed_key", `
export function one(k: string) { return { [k]: 1 }; }
export function run(): string {
  const counts: Record<string, number> = { a: 1 };
  const next: Record<string, number> = { ...counts, ["b" + "c"]: 2, d: 3 };
  const again: Record<string, number> = { ...next, ["a"]: (next["a"] ?? 0) + 5 };
  return String(again["a"] ?? 0) + String(again["bc"] ?? 0) + String(again["d"] ?? 0) + String(one("z")["z"] ?? 0);
}`, "6231"));
