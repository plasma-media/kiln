// KILN-19a пункт 1: спред-запись не теряет данные источника.
export interface Positive19aSpreadFixture {
  id: string;
  source: string;
  expected: string;
}

export const POSITIVE_FIXTURES_19A_SPREAD: Positive19aSpreadFixture[] = [
  {
    id: "19a_spread_y_present",
    source: `
type A = { x: number; y?: string };
export function run(): string {
  const p: A = { x: 1, y: "p" };
  const r = { ...p, x: 3 };
  return String(r.x) + "|" + String(r.y);
}`,
    expected: "3|p",
  },
  {
    id: "19a_spread_y_override",
    source: `
type A = { x: number; y?: string };
export function run(): string {
  const p: A = { x: 1, y: "p" };
  const r = { ...p, y: "q" };
  return String(r.x) + "|" + String(r.y);
}`,
    expected: "1|q",
  },
  {
    id: "19a_spread_nested",
    source: `
type A = { x: number; y?: string };
export function run(): string {
  const p: A = { x: 1, y: "p" };
  const r = { ...p, x: 3 };
  const nested = { ...p, x: r.x };
  return String(nested.x) + "|" + String(nested.y);
}`,
    expected: "3|p",
  },
  {
    id: "19a_spread_fn_source",
    source: `
type A = { x: number; y?: string };
let mkCalls = 0;
export function mk(): A { mkCalls++; return { x: 1, y: "p" }; }
export function run(): string {
  const r = { ...mk(), x: 3 };
  return String(r.x) + "|" + String(r.y) + "|" + String(mkCalls);
}`,
    expected: "3|p|1",
  },
];