// KILN-73: an empty `[]`, `{}`, `new Map<K, V>()` or `new Set()` beside a value of a known type: the type of the
// whole expression names what it holds, one module a form.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

const HEAD = `interface Card { id: string }
interface Row { id: string; cards: Card[] }
const card = (id: string): Card => ({ id });
const rows: Row[] = [{ id: "a", cards: [card("b")] }];
const ids = (xs: readonly Card[]): string => xs.map(x => x.id).join("");
`;
const form = (id: string, body: string, expected: string): Positive34Fixture => ({ id: `73_${id}`, source: HEAD + body, expected });
/** `run` pushes into what the expression gave and reads both: the list of the source is the same object. */
const pushed = (id: string, declare: string, value: string, expected: string): Positive34Fixture => form(id,
  `${declare}\nexport function run(): string { const got = ${value}; got.push(card("n")); return ids(got) + "|" + ids(rows[0].cards); }`, expected);

export const POSITIVE_FIXTURES_73: Positive34Fixture[] = [
  pushed("find_optional_chain", "const want = \"a\";", "rows.find((r: Row) => r.id === want)?.cards ?? []", "bn|bn"),
  pushed("find_missing", "const want = \"z\";", "rows.find((r: Row) => r.id === want)?.cards ?? []", "n|b"),
  pushed("field", "const h: { cards?: Card[] } = { cards: rows[0].cards };", "h.cards ?? []", "bn|bn"),
  pushed("field_absent", "const h: { cards?: Card[] } = {};", "h.cards ?? []", "n|b"),
  pushed("call", "const get = (): Card[] | null => rows[0].cards;", "get() ?? []", "bn|bn"),
  pushed("element", "const xs: (Card[] | null)[] = [rows[0].cards, null];", "xs[0] ?? []", "bn|bn"),
  form("parameter", "const f = (a?: Card[]): string => { const got = a ?? []; got.push(card(\"n\")); return ids(got); };\nexport function run(): string { return f(rows[0].cards) + f(); }", "bnn"),
  pushed("ternary_right", "const c = rows.length > 0;", "c ? rows[0].cards : []", "bn|bn"),
  pushed("ternary_left", "const c = rows.length > 9;", "c ? [] : rows[0].cards", "bn|bn"),
  pushed("chain", "const a: { x: Card[] | null } = { x: null }; const b: { x: Card[] | null } = { x: rows[0].cards };", "a.x ?? b.x ?? []", "bn|bn"),
  pushed("parenthesized", "const h: { cards: Card[] | null } = { cards: rows[0].cards };", "(h.cards ?? ([]))", "bn|bn"),
  form("readonly", "const h: { cards?: readonly Card[] } = {};\nexport function run(): string { const got = h.cards ?? []; return ids(got) + String(got.length); }", "0"),
  form("strings", "const h: { s?: string[] } = {};\nexport function run(): string { const got = h.s ?? []; got.push(\"q\"); return got.join(); }", "q"),
  form("unions", "type Item = { kind: \"a\"; a: string } | { kind: \"b\"; b: number };\nconst h: { i?: Item[] } = {};\nexport function run(): string { const got = h.i ?? []; got.push({ kind: \"b\", b: 1 }); return got.map(x => x.kind).join(); }", "b"),
  form("literal_unions", "type Kind = \"x\" | \"y\";\nconst h: { k?: Kind[] } = {};\nexport function run(): string { const got = h.k ?? []; got.push(\"y\"); return got.join(); }", "y"),
  form("nested", "const h: { g?: Card[][] } = {};\nexport function run(): string { const got = h.g ?? []; got.push([]); got[0].push(card(\"g\")); return ids(got[0]) + String((h.g ?? [[]]).length); }", "g1"),
  form("nested_nullable", "const xs: (Card[] | null)[] = [null];\nexport function run(): string { const got: Card[][] = [xs[0] ?? [], []]; got[0].push(card(\"g\")); return ids(got[0]) + String(got.length); }", "g2"),
  form("argument", "export function run(): string { return ids([]) + String(rows.concat([]).length); }", "1"),
  form("returned", "function f(c: boolean): Card[] { if (c) return []; return rows[0].cards; }\nexport function run(): string { return ids(f(true)) + ids(f(false)); }", "b"),
  form("object_field", "export function run(): string { const r: Row = { id: \"e\", cards: [] }; r.cards.push(card(\"f\")); return ids(r.cards); }", "f"),
  form("default_parameter", "const f = (a: Card[] = []): string => { a.push(card(\"p\")); return ids(a); };\nexport function run(): string { return f() + f(); }", "pp"),
  form("destructure_default", "const h: { cards?: Card[] } = {};\nexport function run(): string { const { cards = [] } = h; cards.push(card(\"d\")); return ids(cards); }", "d"),
  form("record_empty", "const h: { m?: Record<string, number> } = {};\nexport function run(): string { const got = h.m ?? {}; got[\"a\"] = 1; return Object.keys(got).join(); }", "a"),
  form("map", "const h: { m?: Map<string, Card> } = {};\nexport function run(): string { const got = h.m ?? new Map<string, Card>(); got.set(\"k\", card(\"v\")); return got.get(\"k\")?.id ?? \"-\"; }", "v"),
  form("set", "const h: { s?: Set<string> } = {};\nexport function run(): string { const got = h.s ?? new Set(); got.add(\"k\"); return String(got.size); }", "1"),
  form("let_reassigned", "const h: { cards?: Card[] } = {};\nexport function run(): string { let got = h.cards ?? []; got = rows[0].cards; return ids(got); }", "b"),
  form("assign_key", "const d: Record<string, Card[]> = {};\nexport function run(): string { d[\"a\"] ??= []; d[\"a\"].push(card(\"k\")); return ids(d[\"a\"]); }", "k"),
  form("record_object", "interface Opts { a?: number; b?: string }\nconst h: { o?: Opts } = {};\nexport function run(): string { const got = h.o ?? {}; return String(got.a ?? 7); }", "7"),
  form("record_of_lists", "const h: { m?: Record<string, Card[]> } = {};\nexport function run(): string { const got = h.m ?? {}; got[\"a\"] = []; got[\"a\"].push(card(\"r\")); return ids(got[\"a\"]); }", "r"),
  form("concat_empty", "export function run(): string { return String(rows.concat([]).length) + String([...rows[0].cards, ...[]].length); }", "11"),
  form("both_empty", "export function run(): string { const got: Card[] = rows.length > 0 ? [] : []; got.push(card(\"e\")); return ids(got); }", "e"),
  form("return_coalesce", "const h: { cards?: Card[] } = {};\nfunction f(): Card[] { return h.cards ?? []; }\nexport function run(): string { return String(f().length); }", "0"),
  form("field_coalesce", "const h: { cards?: Card[] } = {};\nexport function run(): string { const r: Row = { id: \"x\", cards: h.cards ?? [] }; return String(r.cards.length); }", "0"),
  form("untyped_empty", "export function run(): string { return String([].length) + String((rows.length > 0 ? [] : []).length); }", "00"),
  form("lambda_body", "const hs: { c?: Card[] }[] = [{}, { c: rows[0].cards }];\nexport function run(): string { return hs.map(h => h.c ?? []).map(ids).join(\",\"); }", ",b"),
  form("empty_alone", "export function run(): string { const got: Card[] = []; const both = [[], got]; return String(both.length); }", "2"),
  pushed("branches_behind", "const c = rows.length > 0; const x: Card[] | null = rows[0].cards;", "x ?? (c ? [] : [])", "bn|bn"),
];
