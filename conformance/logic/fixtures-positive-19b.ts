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
  body("to_fixed", `  const f = (x: number, d: number): string => x.toFixed(d);
  return [f(1.005, 2), f(2.5, 0), f(-2.5, 0), f(-0.001, 2), f(-0, 2), f(1.45, 1), f(8.345, 2), f(123.456, 0), f(1e21, 2),
    f(-1e21, 2), f(1e20, 2), f(0.5, 0), f(1.25, 1), f(NaN, 2), f(Infinity, 2), f(-Infinity, 0), f(0, 0), f(5e-7, 10),
    f(1.5, NaN), f(1.5, -0.5), f(1.23456, 2.9), f(0.1, 100), (7).toFixed()].join("|");`,
    "1.00|3|-3|-0.00|0.00|1.4|8.35|123|1e+21|-1e+21|100000000000000000000.00|1|1.3|NaN|Infinity|-Infinity|0|0.0000005000|2|2|1.23|0.1000000000000000055511151231257827021181583404541015625000000000000000000000000000000000000000000000|7"),
  body("to_fixed_range", `  const f = (x: number, d: number): string => {
    try { return x.toFixed(d); } catch (e) { return errorMessage(e); }
  };
  return [f(1, -1), f(1, 101), f(1, Infinity), f(1, -Infinity), f(1, 1e9), f(NaN, -1), f(1, 100).slice(0, 3)].join("|");`,
    Array(6).fill("RangeError: toFixed() digits argument must be between 0 and 100").join("|") + "|1.0",
    'import { errorMessage } from "@plasma-media/kiln";\n'),
  body("to_fixed_int", `  const i = int(7);
  const n: number | null = [1.5].length > 0 ? 1.5 : null;
  const none: number | null = [1].length > 1 ? 1 : null;
  return i.toFixed(1) + "|" + i.toString() + "|" + (12).toString() + "|" + String(n?.toFixed(i)) + "|" + String(none?.toFixed(1) ?? "-") + "|" + Math.PI.toFixed(i);`,
    "7.0|7|12|1.5000000|-|3.1415927", 'import { int } from "@plasma-media/kiln";\n'),
  body("to_string", `  const x = 1e21;
  const y = -0;
  return [x.toString(), y.toString(), (0.1 + 0.2).toString(), NaN.toString(), (-Infinity).toString(), 1e-7.toString(), 100.0.toString()].join("|");`,
    "1e+21|0|0.30000000000000004|NaN|-Infinity|1e-7|100"),
  body("number_string", `  const items = ["", "   ", "\\u00a0 12 \\n", "0x1F", "0X1f", "0b11", "0o17", "Infinity", "+Infinity", "-Infinity", "1e3", ".5", "5.", "-0", "-.5e-1",
    "12px", "1_000", "1f", "1d", "NaN", "0x", "-0x1F", "infinity", ".", "e3", "1e", "0b2", "0o8", "+0x1", "1 2", "007", "0xFFFFFFFFFFFFFFFFF", "1e400"];
  return items.map((s) => String(Number(s))).join("|") + "|" + String(1 / Number("-0"));`,
    "0|0|12|31|31|3|15|Infinity|Infinity|-Infinity|1000|0.5|5|0|-0.05|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|NaN|7|295147905179352830000|Infinity|-Infinity"),
  body("number_values", `  const i = int(-1);
  const flag = [1].length > 0;
  return [Number(0), Number(-1), Number(NaN), Number(Infinity), Number(1e9), Number(1.5), Number(i), Number(flag), Number(!flag), Number(true)].map((n) => String(n)).join("|");`,
    "0|-1|NaN|Infinity|1000000000|1.5|-1|1|0|1", 'import { int } from "@plasma-media/kiln";\n'),
  body("random", `  let ok = true;
  const seen = new Set<number>();
  for (let i = 0; i < 1000; i++) {
    const r = Math.random();
    ok = ok && r >= 0 && r < 1;
    seen.add(r);
  }
  return String(ok) + "|" + String(seen.size > 990);`, "true|true"),
  body("sin_cos", `  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-15;
  const xs = [0, -1, 1e9, 0.5, Math.PI, 100.25];
  const sin = [0, -0.8414709848078965, 0.5458434494486996, 0.479425538604203, 1.2246467991473532e-16, -0.2772828564548513];
  const cos = [1, 0.5403023058681398, 0.8378871813639024, 0.8775825618903728, -1, 0.9607883312760612];
  return String(xs.map((x, i) => near(Math.sin(x), sin[i])).join()) + "|" + String(xs.map((x, i) => near(Math.cos(x), cos[i])).join()) + "|" +
    [Math.sin(NaN), Math.cos(NaN), Math.sin(Infinity), Math.cos(-Infinity)].join(",") + "|" + String(1 / Math.sin(-0)) + "|" + String(Math.cos(-0));`,
    "true,true,true,true,true,true|true,true,true,true,true,true|NaN,NaN,NaN,NaN|-Infinity|1"),
];
