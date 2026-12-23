// KILN-19a пункт 3: колбэк по ссылке (идентификатор) — форма вывода из типа аргумента.
export interface Positive19aCallbackFixture {
  id: string;
  source: string;
  expected: string;
}

export const POSITIVE_FIXTURES_19A_CALLBACK: Positive19aCallbackFixture[] = [
  {
    id: "19a_map_ident2",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const g = (x: number, i: number) => x * 2 + i;
  const r = a.map(g);
  return String(r.reduce((s: number, v: number) => s + v, 0));
}`,
    expected: "15",
  },
  {
    id: "19a_map_ident1",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const g = (x: number) => x * 2;
  const r = a.map(g);
  return String(r.reduce((s: number, v: number) => s + v, 0));
}`,
    expected: "12",
  },
  {
    id: "19a_map_topfn",
    source: `
export function topG(x: number, i: number): number { return x * 2 + i; }
export function run(): string {
  const a = [1, 2, 3];
  const r = a.map(topG);
  return String(r.reduce((s: number, v: number) => s + v, 0));
}`,
    expected: "15",
  },
  {
    id: "19a_filter_ident2",
    source: `
export function run(): string {
  const a = [1, 2, 3, 4];
  const g = (x: number, i: number) => x > i;
  const r = a.filter(g);
  return String(r.length);
}`,
    expected: "4",
  },
  {
    id: "19a_filter_ident1",
    source: `
export function run(): string {
  const a = [1, 2, 3, 4];
  const g = (x: number) => x > 2;
  const r = a.filter(g);
  return String(r.length);
}`,
    expected: "2",
  },
  {
    id: "19a_reduce_ident3",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const g = (acc: number, x: number, i: number) => acc + x + i;
  return String(a.reduce(g, 0));
}`,
    expected: "9",
  },
  {
    id: "19a_reduce_ident2",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const g = (acc: number, x: number) => acc + x;
  return String(a.reduce(g, 0));
}`,
    expected: "6",
  },
  {
    id: "19a_reduce_ident1",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const g = (acc: number) => acc + 10;
  return String(a.reduce(g, 5));
}`,
    expected: "35",
  },
  {
    id: "19a_find_ident1",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  const g = (x: number) => x > 2;
  return String(a.find(g));
}`,
    expected: "3",
  },
  {
    id: "19a_sort_ident2",
    source: `
export function run(): string {
  const a = [3, 1, 2];
  const g = (x: number, y: number) => x - y;
  return String(a.sort(g)[0]);
}`,
    expected: "1",
  },
  {
    id: "19a_foreach_ident1",
    source: `
export function run(): string {
  const a = [1, 2, 3];
  let s = 0;
  const g = (x: number) => { s += x; };
  a.forEach(g);
  return String(s);
}`,
    expected: "6",
  },
];