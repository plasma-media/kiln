// KILN-19a раунд 3: функции-значения в слотах с известным типом, таймеры, однократное
// вычисление выражения-колбэка, деструктуризация и `let` без значения на верхнем уровне.
export const POSITIVE_FIXTURES_19A_SLOTS = [
  {
    id: "19a_fn_slots",
    source: `
export function top1(v: number): number { return v + 1; }
export function apply(f: (a: number, b: number) => number): number { return f(2, 3); }
export function give(): (a: number, b: number) => number { return top1; }
export function run(): string {
  const two: (a: number, b: number) => number = top1;
  const ref = top1;
  const list: ((a: number, b: number) => number)[] = [top1, (a: number) => a * 10];
  const box: { fn: (a: number, b: number) => number } = { fn: (a: number) => a - 1 };
  const holder = { apply: (f: (a: number, b: number) => number) => f(4, 5) };
  const viaField = holder.apply(top1);
  let slot: (a: number, b: number) => number = (a: number, b: number) => a + b;
  const first = slot(1, 2);
  slot = top1;
  return [two(1, 9), ref(2), apply(top1), apply((a: number) => a), give()(5, 0), list[0](1, 2), list[1](3, 4), box.fn(7, 0), first, slot(8, 0), viaField].join(",");
}`,
    expected: "2,3,3,2,6,2,30,6,3,9,5",
  },
  {
    id: "19a_fn_once",
    source: `
export const calls: number[] = [];
export function make(): (x: number) => number { calls.push(1); return (x: number) => x * 2; }
export function run(): string {
  const o = { fn: (x: number) => x + 1 };
  const a = [1, 2, 3];
  const r = a.map(make()).join(",");
  let g = (x: number) => x * 3;
  const mutable = a.map(g).join(",");
  g = (x: number) => x;
  return [r, String(calls.length), a.map(o.fn).join(","), mutable, a.map(g).join(",")].join("|");
}`,
    expected: "2,4,6|1|2,3,4|3,6,9|1,2,3",
  },
  {
    id: "19a_fn_int_elements",
    source: `
import { int, type Int } from "@plasma-media/kiln";
export function half(x: number): number { return x / 2; }
export function run(): string {
  const a: Int[] = [int(1), int(2), int(3)];
  return [a.map(half).join(","), a.map((x: number) => x / 4).join(","), String(a.filter((x: number) => x > 1.5).length)].join("|");
}`,
    expected: "0.5,1,1.5|0.25,0.5,0.75|2",
  },
  {
    id: "19a_fn_int_comparator",
    source: `
import { int, type Int } from "@plasma-media/kiln";
export function by(x: Int, y: Int): number { return x - y; }
export function run(): string {
  const a: Int[] = [int(3), int(1), int(2)];
  const down: Int[] = a.slice().sort((x, y) => y - x);
  return [a.toSorted((x, y) => x - y).join(","), down.join(","), a.toSorted(by).join(",")].join("|");
}`,
    expected: "1,2,3|3,2,1|1,2,3",
  },
  {
    id: "19a_fn_shapes",
    source: `
export function positive(x: number): boolean { return x > 0; }
export function pick<T>(items: T[], test: (x: T) => boolean): T[] { return items.filter(test); }
export function maybe(a: number[] | null, g: ((x: number) => number) | null): string {
  if (g === null) return String(a?.find(positive) ?? -1);
  return (a?.map(g) ?? []).join(",");
}
export function run(): string {
  function inner(x: number): number { return x * 5; }
  const Math = { PI: 3 };
  return [maybe([1, 2], inner), maybe([4], null), maybe(null, inner), pick([1, -1], positive).join(","),
    [1, 2].flatMap(x => x).join(","), [1, 2].flatMap(x => x > 1 ? [x] : []).join(","), String(Math.PI)].join("|");
}`,
    expected: "5,10|4||1|1,2|2|3",
  },
  {
    id: "19a_fn_optional_receiver",
    source: `
export function probe(a: number[] | null, s: string | null, m: Map<string, number> | null): string {
  return [String(a?.push(1) ?? -1), String(a?.includes(1) ?? false), String(a?.findIndex((x: number) => x > 0) ?? -2),
    a?.slice(0).join(",") ?? "-", a?.toSorted((x, y) => x - y).join(",") ?? "-", a?.map((x, i) => x + i).join(",") ?? "-",
    String(a?.some((x: number) => x > 0) ?? false), String(a?.pop() ?? -3), s?.trim() ?? "-", String(s?.localeCompare("b") ?? 9),
    String(m?.get("k") ?? -4)].join(";");
}
export function run(): string {
  const m = new Map<string, number>();
  m.set("k", 2);
  return probe([2, 1], " a ", m) + "|" + probe(null, null, null);
}`,
    expected: "3;true;0;2,1,1;1,1,2;2,2,3;true;1;a;-1;2|-1;false;-2;-;-;-;false;-3;-;9;-4",
  },
  {
    id: "19a_fn_async_ref",
    source: `
import { delay } from "@plasma-media/kiln";
export async function twice(x: number): Promise<number> { await delay(1); return x * 2; }
export async function run(): Promise<string> {
  const o = { fn: async (x: number, i: number) => { await delay(1); return x + i; } };
  const a = await Promise.all([1, 2].map(twice));
  const b = await Promise.all([1, 2].map(o.fn));
  const c = await Promise.all([1, 2].flatMap(twice));
  return [a.join(","), b.join(","), c.join(",")].join("|");
}`,
    expected: "2,4|1,3|2,4",
  },
  {
    id: "19a_fn_timers",
    source: `
import { delay } from "@plasma-media/kiln";
export const hits: string[] = [];
export function tick(): number { hits.push("top"); return 1; }
export async function run(): Promise<string> {
  const o = { fn: () => { hits.push("field"); return 2; } };
  setTimeout(tick, 1);
  await delay(10);
  setTimeout(o.fn, 1);
  await delay(10);
  setTimeout(() => { hits.push("arrow"); }, 1);
  await delay(10);
  return hits.join(",");
}`,
    expected: "top,field,arrow",
  },
  {
    id: "19a_top_destructuring",
    source: `
export const pair: [number, number] = [1, 2];
export const [p, q] = pair;
export const box = { z: 3, w: 4 };
export const { z, w: renamed } = box;
const numbers: number[] = [5, 6, 7];
const [first, ...rest] = numbers;
export let later: number | undefined;
export function set(): void { later = 8; }
export function run(): string {
  const before = later ?? -1;
  set();
  return [String(p), String(q), String(z), String(renamed), String(first), rest.join("+"), String(before), String(later ?? -1)].join(",");
}`,
    expected: "1,2,3,4,5,6+7,-1,8",
  },
];
