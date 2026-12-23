// KILN-19a пункт 2: b["push"](x) эквивалентен b.push(x) (элемент-доступ со строковым литералом).
export interface Positive19aIndexFixture {
  id: string;
  source: string;
  expected: string;
}

export const POSITIVE_FIXTURES_19A_INDEX: Positive19aIndexFixture[] = [
  {
    id: "19a_index_push",
    source: `
export function run(): string {
  const b: number[] = [];
  b["push"](5);
  b["push"](7);
  return String(b.length) + "|" + String(b[0] + b[1]);
}`,
    expected: "2|12",
  },
];