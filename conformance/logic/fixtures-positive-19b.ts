// KILN-19b: фикстуры дифференциала; `expected` сверяется с настоящим JS и с JVM.
export interface Positive19bFixture {
  id: string;
  source: string;
  expected: string;
}

/** Фикстура из тела `run()`. */
const body = (id: string, code: string, expected: string, head = ""): Positive19bFixture => ({
  id: `19b_${id}`,
  source: `${head}export function run(): string {\n${code}\n}\n`,
  expected,
});

export const POSITIVE_FIXTURES_19B: Positive19bFixture[] = [
  {
    id: "19b_async_conditional_callback",
    source: `
import { delay } from "@plasma-media/kiln";
export async function run(): Promise<string> {
  const a = [1, 2];
  const k = a.length;
  const short = async (x: number): Promise<number> => { await delay(1); return x * 2; };
  const p = a.map(k > 1 ? short : async (x: number, i: number) => x + i);
  const q = a.map(k > 5 ? short : async (x: number, i: number) => { await delay(1); return x + i; });
  const r = a.map(k > 1 ? async (x: number) => { await delay(1); return x * 3; } : async (x: number, i: number) => x + i);
  return (await Promise.all(p)).join(",") + "|" + (await Promise.all(q)).join(",") + "|" + (await Promise.all(r)).join(",");
}`,
    expected: "2,4|1,3|3,6",
  },
];
