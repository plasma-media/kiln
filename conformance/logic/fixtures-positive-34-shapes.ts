// KILN-34/3: a record without a declared name is one class per shape in the whole project.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

const shape = (id: string, source: string, expected: string, extraFiles?: Record<string, string>, async = false): Positive34Fixture => ({
  id: `34_shape_${id}`, source, expected, extraFiles, async,
});

export const POSITIVE_FIXTURES_34_SHAPES: Positive34Fixture[] = [
  shape("updater", `
type Config = { size: number; name: string };
function update<T>(value: T, next: (old: T) => T): T { return next(value); }
export function run(): string {
  const config: Config = { size: 16, name: "n" };
  const opts = update({ dark: true, size: config.size }, o => ({ ...o, size: o.size + 1 }));
  return String(opts.dark) + String(opts.size);
}`, "true17"),
  shape("other_module", `
import { point, join2 } from "./34_shape_other_module_api";
function first<T>(items: T[]): T { let found = items[0]; for (const item of items) found = item; return found; }
export function run(): string {
  const at = first([{ x: 0, y: 0 }, point(1)]);
  return join2(at) + join2(point(2)) + join2(first([point(3)]));
}`, "1:22:43:6", {
    "34_shape_other_module_api.ts": `
export const point = (n: number) => ({ x: n, y: n * 2 });
export function join2(p: { x: number; y: number }): string { return String(p.x) + ":" + String(p.y); }`,
  }),
  shape("nullable_nested", `
import { fetchUser } from "./34_shape_nullable_nested_api";
export async function run(): Promise<string> {
  let user: { id: number; address: { city: string } } | null = null;
  user = await fetchUser();
  return user === null ? "" : String(user.id) + user.address.city;
}`, "7Oslo", {
    "34_shape_nullable_nested_api.ts": `
export async function fetchUser(): Promise<{ address: { city: string }; id: number }> {
  return { id: 7, address: { city: "Oslo" } };
}`,
  }, true),
  shape("three_modules", `
import { make } from "./34_shape_three_modules_a";
import { grow } from "./34_shape_three_modules_b";
export function run(): string {
  const items: { w: number; h: number }[] = [make(1), grow(make(2)), { h: 9, w: 8 }];
  return items.map(i => String(i.w) + "x" + String(i.h)).join();
}`, "1x1,3x3,8x9", {
    "34_shape_three_modules_a.ts": `export const make = (n: number) => ({ w: n, h: n });`,
    "34_shape_three_modules_b.ts": `export function grow(s: { h: number; w: number }) { return { w: s.w + 1, h: s.h + 1 }; }`,
  }),
  shape("nested_in_itself", `
type Node = { v: number; next: { node: Node } | null };
function wrap<T>(value: T) { return { value }; }
function sum(n: Node): number { return n.next === null ? n.v : n.v + sum(n.next.node); }
export function run(): string {
  const deep = wrap(wrap(wrap(5)));
  return String(deep.value.value.value) + "," + String(sum({ v: 1, next: { node: { v: 2, next: null } } }));
}`, "5,3"),
  shape("function_array_generic", `
function pair<T>(a: T, b: T) { return { first: a, second: b }; }
const tool = (k: number) => ({ run: (x: number) => x * k, names: ["a", "b"], both: pair(k, k + 1) });
function use(t: { names: string[]; run: (x: number) => number; both: { first: number; second: number } }): string {
  return String(t.run(2)) + t.names.join("") + String(t.both.first + t.both.second);
}
export function run(): string {
  const words = pair("p", "q");
  return use(tool(3)) + use(tool(4)) + words.first + words.second;
}`, "6ab78ab9pq"),
  shape("optional_and_null", `
function read(v: { a?: string; b: number | null }): string { return (v.a ?? "-") + (v.b === null ? "null" : String(v.b)); }
export function run(): string {
  const full = { a: "a", b: 1 };
  const xs = ["x"].map(a => ({ a, b: null }));
  return read(full) + read({ b: null }) + xs.map(read).join("");
}`, "a1-nullxnull"),
  shape("optional_added_to_literal", `
function read(v: { a: string; b?: string }): string { return v.a + (v.b ?? "-"); }
function again(v: { b?: string; a: string }): string { return v.a; }
export function run(): string {
  const xs = ["p", "q"].map(a => ({ a }));
  return xs.map(read).join("") + xs.map(again).join("");
}`, "p-q-pq"),
  shape("spread_to_declared", `
interface N { a: number }
function read(v: N): string { return String(v.a); }
export function run(): string {
  const v: N = { a: 1 };
  const copy = { ...v };
  return read(copy) + read(v);
}`, "11"),
  shape("key_order", `
export function run(): string {
  const a = { b: 1, a: 2 };
  const c = { a: 3, b: 4 };
  return JSON.stringify(a) + JSON.stringify(c) + Object.keys(a).join("") + Object.values(c).join(",");
}`, `{"b":1,"a":2}{"a":3,"b":4}ba3,4`),
];
