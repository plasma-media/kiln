// KILN-19b: фикстуры дифференциала; `expected` сверяется с настоящим JS и с JVM.
export interface Positive19bFixture {
  id: string;
  source: string;
  expected: string;
  async?: boolean;
  console?: boolean;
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
  body("splice", `  const show = (a: number[], r: number[]): string => a.join(",") + "/" + r.join(",");
  const cases: string[] = [];
  const starts = [0, -1, NaN, Infinity, -Infinity, 1e9, 1.9, -1.9, 2, -10];
  for (const s of starts) {
    const a = [1, 2, 3, 4];
    cases.push(show(a, a.splice(s)));
    const b = [1, 2, 3, 4];
    cases.push(show(b, b.splice(1, s, 9)));
  }
  return cases.join(";");`,
    "/1,2,3,4;1,9,2,3,4/;1,2,3/4;1,9,2,3,4/;/1,2,3,4;1,9,2,3,4/;1,2,3,4/;1,9/2,3,4;/1,2,3,4;1,9,2,3,4/;1,2,3,4/;1,9/2,3,4;1/2,3,4;1,9,3,4/2;1,2,3/4;1,9,2,3,4/;1,2/3,4;1,9,4/2,3;/1,2,3,4;1,9,2,3,4/"),
  body("splice_items", `  const a = [1, 2];
  a.splice(0, 0, ...a);
  const first = a.join(",");
  a.splice(-1, 1, ...a, 7, ...a);
  const b = ["x"];
  b.splice(b.length, 0, b[0] + "y", ...b);
  const c = [1, 2, 3];
  let n = 0;
  const next = (): number => { n++; return n; };
  c.splice(next(), next(), next(), next());
  return first + "|" + a.join(",") + "|" + b.join(",") + "|" + c.join(",") + "|" + String(n);`,
    "1,2,1,2|1,2,1,1,2,1,2,7,1,2,1,2|x,xy,x|1,3,4|4"),
  body("shift_unshift", `  const a = [2];
  const first = a.shift() ?? -1;
  const none = a.shift() ?? -1;
  const n = a.unshift(3, 4);
  const m = a.unshift(...a);
  const k = a.unshift();
  const i = int(5);
  a.unshift(i);
  return [String(first), String(none), String(n), String(m), String(k), a.join(",")].join("|");`,
    "2|-1|2|4|4|5,3,4,3,4", 'import { int } from "@plasma-media/kiln";\n'),
  body("reverse_flat", `  const a = [1, 2, 3];
  const b = a.reverse();
  b.push(9);
  const nested: number[][] = [[1, 2], [], [3]];
  const flat = nested.flat();
  flat.push(4);
  const pairs: [number, number][] = [[1, 2], [3, 4]];
  const plain = [5, 6];
  const copy = plain.flat(1);
  copy.push(7);
  return a.join(",") + "|" + flat.join(",") + "|" + String(nested.length) + "|" + pairs.flat().join(",") + "|" + plain.join(",") + "|" + copy.join(",");`,
    "3,2,1,9|1,2,3,4|3|1,2,3,4|5,6|5,6,7"),
  body("fill", `  const show = (s: number, e: number): string => {
    const a = [1, 2, 3, 4];
    return a.fill(0, s, e).join("");
  };
  const values = [0, -1, NaN, Infinity, -Infinity, 1e9, 1.9];
  const a = [1, 2];
  const same = a.fill(5);
  same.push(6);
  const b = [1, 2, 3];
  b.fill(8, 1);
  return values.map((v) => show(v, 4) + "," + show(0, v)).join(";") + "|" + a.join(",") + "|" + b.join(",");`,
    "0000,1234;1230,0004;0000,1234;1234,0000;0000,1234;1234,0000;1000,0234|5,5,6|1,8,8"),
  body("array_from", `  const lengths = [0, -1, NaN, 2.9, -Infinity];
  const made = lengths.map((n) => Array.from({ length: n }, (_, i) => i * 2).join(","));
  let calls = 0;
  const count = (): number => { calls++; return calls; };
  const tick = Array.from({ length: 3 }, () => count());
  const blocks = Array.from({ length: 4 }, (_, i) => {
    if (i > 1) return "big";
    return "small";
  });
  const caught = (n: number): string => {
    try {
      Array.from({ length: n }, (_, i): number => { throw new Error("first " + String(i)); });
      return "no";
    } catch (e) { return errorMessage(e); }
  };
  return made.join(";") + "|" + tick.join(",") + "|" + blocks.join(",") + "|" + caught(1e9) + "|" + caught(Infinity) + "|" + caught(1.5);`,
    ";;;0,2;|1,2,3|small,small,big,big|first 0|RangeError: Invalid array length|first 0", 'import { errorMessage } from "@plasma-media/kiln";\n'),
  body("index_callbacks", `  const a = [5, 6, 7, 8];
  const seen: string[] = [];
  let calls = 0;
  const some = a.some((x, i) => { calls++; return x > 5 && i > 0; });
  const afterSome = calls;
  const every = a.every((x, i) => { calls++; return i < 2; });
  const afterEvery = calls;
  const found = a.find((x, i) => { calls++; if (i === 2) return true; return false; });
  const last = a.findLast((x, i) => i < 2);
  const at = a.findIndex((x, i) => i + x === 9);
  const lastAt = a.findLastIndex((x, i) => i % 2 === 0);
  a.forEach((x, i) => {
    if (i === 1) return;
    seen.push(String(x) + ":" + String(i));
  });
  const fm = a.flatMap((x, i) => [x, i]);
  const none: number[] = [];
  return [String(some), String(afterSome), String(every), String(afterEvery), String(found ?? -1), String(calls), String(last ?? -1),
    String(at), String(lastAt), seen.join(","), fm.join(","), String(none.every((x, i) => i > 0)), String(none.find((x, i) => i === 0) ?? -1)].join("|");`,
    "true|2|false|5|7|8|6|2|2|5:0,7:2,8:3|5,0,6,1,7,2,8,3|true|-1"),
  body("char_at", `  const s = "a😀я";
  const i = int(1);
  const at = [0, -1, NaN, Infinity, -Infinity, 1e9, 1.9, -0.5, 3, 4];
  return at.map((n) => s.charAt(n).length.toString() + ":" + String(s.charCodeAt(n))).join(",") + "|" + "|" + String(s.charCodeAt(i)) + "|" + "".charAt(0) + String("".charCodeAt(0));`,
    "1:97,0:NaN,1:97,0:NaN,0:NaN,0:NaN,1:55357,1:97,1:1103,0:NaN||55357|NaN", 'import { int } from "@plasma-media/kiln";\n'),
  body("from_char_code", `  const codes = [0, -1, NaN, Infinity, 1e9, 65.9, 65601];
  const i = int(66);
  const ints = [int(67), int(68)];
  const text = codes.map((c) => String(String.fromCharCode(c).charCodeAt(0)));
  return String.fromCharCode() + "|" + text.join(",") + "|" + String.fromCharCode(65601, i, ...codes.slice(5), ...ints) + "|" + String.fromCharCode(0xd83d, 0xde00);`,
    "|0,65535,0,0,51712,65,65|ABAACD|😀", 'import { int } from "@plasma-media/kiln";\n'),
  body("uri_encode", `  const items = ["", "a b", "привет", "😀", "%2F", "A-Za-z0-9 -_.!~*'()", ";/?:@&=+$,#", "\\u0000\\u007f\\u0080\\u07ff\\u0800\\uffff"];
  const bad = [String.fromCharCode(0xd800), String.fromCharCode(97, 0xdc00), String.fromCharCode(0xd800, 120), String.fromCharCode(0xdc00, 0xd800)];
  const fail = (s: string): string => {
    try { return encodeURIComponent(s); } catch (e) { return errorMessage(e); }
  };
  return items.map((s) => encodeURIComponent(s)).join(" ") + "|" + bad.map(fail).join(",");`,
    " a%20b %D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82 %F0%9F%98%80 %252F A-Za-z0-9%20-_.!~*'() %3B%2F%3F%3A%40%26%3D%2B%24%2C%23 %00%7F%C2%80%DF%BF%E0%A0%80%EF%BF%BF|" +
      Array(4).fill("URIError: URI malformed").join(","), 'import { errorMessage } from "@plasma-media/kiln";\n'),
  body("uri_decode", `  const items = ["", "a+b%20c", "%d0%bf%D1%80", "%F0%9F%98%80", "%2F%3f%23", "%252F", "я%41", "%F4%8F%BF%BF"];
  const bad = ["%", "%1", "%G1", "%1G", "%C0%80", "%C1%BF", "%ED%A0%80", "%E0%80%80", "%F4%90%80%80", "%80", "%FF", "%D0", "%D0%41", "%D0x", "%E2%82", "%F5%80%80%80"];
  const fail = (s: string): string => {
    try { return decodeURIComponent(s); } catch (e) { return errorMessage(e); }
  };
  return items.map((s) => decodeURIComponent(s)).join(" ") + "|" + String(bad.every((s) => fail(s) === "URIError: URI malformed")) + "|" + String(decodeURIComponent(encodeURIComponent("Ёж 😀 %")) === "Ёж 😀 %");`,
    " a+b c пр 😀 /?# %2F яA \u{10FFFF}|true|true", 'import { errorMessage } from "@plasma-media/kiln";\n'),
  {
    ...body("console", `  console.log();
  console.log("a", 1, true, null);
  console.log(0.1 + 0.2, -1, NaN, Infinity, 1e9, 1e21, -0, 1.5);
  console.log("%s %d", "x", 2);
  const name: string | null = null;
  console.error("e", name);
  console.error();
  return "r";`, "r|out:\na 1 true null\n0.30000000000000004 -1 NaN Infinity 1000000000 1e+21 0 1.5\n%s %d x 2\n|err:e null\n\n"),
    console: true,
  },
  body("date_now", `  const a = Date.now();
  return String(a) + "," + String(now() === a);`, "1700000000000,true", 'import { now } from "@plasma-media/kiln";\n'),
  body("structured_clone", `  const src: Root = {
    n: 1, s: "a", flag: null, list: [{ v: [1] }], pair: [[2], { v: [3] }],
    dict: { k: [4] }, map: new Map<string, number[]>(), set: new Set<string>(["q"]),
    opt: { v: [6] }, shape: { kind: "box", items: [7] }, tree: { kids: [{ kids: [], tags: ["x"] }], tags: ["y"] },
  };
  src.map.set("m", [5]);
  const c = structuredClone(src);
  c.list[0]?.v.push(9); c.list.push({ v: [] }); c.pair[0].push(9); c.pair[1].v.push(9);
  c.dict["k"]?.push(9); c.dict["z"] = []; c.map.get("m")?.push(9); c.set.add("w");
  c.opt?.v.push(9);
  const sh = c.shape;
  if (sh.kind === "box") sh.items.push(9);
  c.tree.kids[0]?.tags.push("z"); c.tree.tags.push("z");
  return show(src) + " " + show(c);`,
    "1:1:2:3:4:1:5:1:6:7:x:y 1:1.9,:2.9:3.9:4.9:2:5.9:2:6.9:7.9:x.z:y.z", `type Box = { v: number[] };
type Shape = { kind: "box"; items: number[] } | { kind: "none"; why: string };
type Tree = { kids: Tree[]; tags: string[] };
type Root = { n: number; s: string; flag: boolean | null; list: Box[]; pair: [number[], Box]; dict: Record<string, number[]>;
  map: Map<string, number[]>; set: Set<string>; opt?: Box; shape: Shape; tree: Tree };
const show = (r: Root): string => {
  const sh = r.shape;
  return [
  String(r.n), r.list.map((b) => b.v.join(".")).join(","), r.pair[0].join("."), r.pair[1].v.join("."),
  (r.dict["k"] ?? []).join("."), String(Object.keys(r.dict).length), (r.map.get("m") ?? []).join("."), String(r.set.size),
  r.opt?.v.join(".") ?? "-", sh.kind === "box" ? sh.items.join(".") : sh.why,
  r.tree.kids.map((k) => k.tags.join(".")).join(","), r.tree.tags.join("."),
].join(":");
};
`),
  body("structured_clone_scalars", `  const a: number | null = null;
  const t: [number, string, boolean] = [1, "b", false];
  return [String(structuredClone(0)), String(structuredClone(-1)), String(structuredClone(NaN)), String(structuredClone(Infinity)),
    String(structuredClone(1e9)), String(structuredClone(1.5)), structuredClone("s"), String(structuredClone(a)), String(structuredClone(t)[1])].join(",");`,
    "0,-1,NaN,Infinity,1000000000,1.5,s,null,b"),
  body("spread_optional", `  const seen: string[] = [];
  const lefts: A[] = [{ x: 1 }, { x: 2, y: "a" }];
  const rights: B[] = [{ z: 3 }, { y: "b", z: 4 }];
  for (const a of lefts) {
    for (const b of rights) {
      const merged = { ...a, ...b };
      const assigned = Object.assign({}, a, b);
      const back = { ...b, ...a };
      seen.push([String(merged.x), merged.y ?? "-", String(merged.z), assigned.y ?? "-", String(assigned.x + assigned.z), back.y ?? "-"].join("."));
    }
  }
  return seen.join(",");`, "1.-.3.-.4.-,1.b.4.b.5.b,2.a.3.a.5.a,2.b.4.b.6.a", "type A = { x: number; y?: string };\ntype B = { y?: string; z: number };\n"),
  body("spread_order", `  let calls = "";
  const src = (tag: string, n: number): P => { calls += tag; if (n % 2 === 0) { return { a: n, b: n * 10 }; } return { a: n }; };
  const num = (tag: string, n: number): number => { calls += tag; return n; };
  const r: Q = { a: num("1", 1), ...src("2", 2), b: num("3", 3), ...src("4", 4), c: num("5", 5) };
  const s: P = { b: num("6", 6), ...src("7", 7) };
  const t: P = Object.assign({ a: num("8", 8) }, src("9", 9), src("0", 10), { b: num("x", 1) });
  const u: Q = { ...src("q", 2), a: num("r", 3), c: num("s", 4) };
  return [calls, String(r.a ?? -1), String(r.b ?? -1), String(s.a ?? -1), String(s.b ?? -1), String(t.a ?? -1), String(t.b ?? -1), String(u.a ?? -1), String(u.b ?? -1), String(u.c)].join(",");`,
    "1234567890xqrs,4,40,7,6,10,1,3,20,4", "type P = { a?: number; b?: number };\ntype Q = { a?: number; b?: number; c: number };\n"),
  body("spread_nullable", `  const pick = (n: number): P | null => n > 0 ? { a: n } : null;
  const none = pick(0);
  const some = pick(9);
  const base: P = { a: 1 };
  const first = { ...base, ...none };
  const second = { ...base, ...some };
  return String(first.a) + String(second.a);`, "19", "type P = { a: number };\n"),
  body("spread_dict", `  let calls = "";
  const src = (tag: string): Record<string, number> => { calls += tag; const d: Record<string, number> = {}; d[tag] = 1; d["k"] = tag.length + calls.length; return d; };
  const pick = (tag: string): Record<string, number> | null => tag === "" ? null : src(tag);
  const none = pick("");
  const a: Record<string, number> = { first: 0, ...src("a"), k: 7, ...src("b"), ...none, last: 9 };
  const b: Record<string, number> = Object.assign({ z: 1 }, src("c"), a);
  const c: Record<string, number> = { ...a, first: 5 };
  const show = (d: Record<string, number>): string => Object.entries(d).map((e) => e[0] + "=" + String(e[1])).join(" ");
  return calls + "|" + show(a) + "|" + show(b) + "|" + show(c);`,
    "abc|first=0 a=1 k=3 b=1 last=9|z=1 c=1 k=3 first=0 a=1 b=1 last=9|first=5 a=1 k=3 b=1 last=9"),
  ...([
    ["number", "number", "[4, 5]", "4", "String(v)"],
    ["string", "string", "[\"a\", \"b\"]", "\"none\"", "v"],
    ["record", "R", "[{ n: 1 }, { n: 2 }]", "{ n: -9 }", "String(v.n)"],
  ] as const).map(([name, type, items, other, show]) => body(`index_${name}`, `  const a: ${type}[] = ${items};
  const at = (i: number): string => {
    const v = a[i] ?? ${other};
    let found = "n";
    if (a[i] !== undefined) found = "y";
    const same = a[i] === undefined ? "u" : "d";
    const typed: ${type} | undefined = a[i];
    const back = (): ${type} | undefined => { return a[i]; };
    return [${show}, found, same, String(typed === undefined), String(back() === undefined)].join(":");
  };
  return [at(0), at(-1), at(a.length), at(0.5), at(NaN), at(1e9)].join(" ");`,
    ((hit: string, miss: string) => [hit, ...Array(5).fill(`${miss}:n:u:true:true`)].join(" "))(
      { number: "4", string: "a", record: "1" }[name] + ":y:d:false:false", { number: "4", string: "none", record: "-9" }[name]),
    "type R = { n: number };\n")),
  body("index_condition", `  const flags = [true, false];
  const list = [{ n: 1 }];
  const holes: (number | null)[] = [null, 2];
  const lists: number[][] = [[1]];
  const out: string[] = [];
  for (const i of [0, 1, 2, -1, 0.5]) {
    if (flags[i]) out.push("t");
    out.push(!flags[i] ? "f" : "t");
    out.push(flags[i] || i > 1 ? "o" : "-");
    out.push(String(list[i]?.n ?? 0));
    out.push(String(holes[i] ?? -5));
    out.push(String(lists[i]?.[i] ?? -7));
  }
  return out.join("");`, "tto1-51f-02-7fo0-5-7f-0-5-7f-0-5-7"),
  body("maybe_const", `  const a = [4, 5];
  const first = (i: number): number => { const v = a[i]; return v ?? -4; };
  const early = (i: number): number => { const v = a[i]; if (v === undefined) return -4; return v + 1; };
  const loose = (i: number): number => { const v = a[i]; if (v !== undefined) { return v * 10; } return -4; };
  const ternary = (i: number): number => { const v = a[i]; return v === undefined ? -4 : v + 100; };
  const nil = (i: number): number => { const v = a[i]; return null === v ? -4 : v; };
  const text = (i: number): string => { const v = a[i]; if (v === undefined) { return "none:" + String(v ?? 0); } return String(v); };
  return [0, 1, 9, -1, 0.5].map((i) => [first(i), early(i), loose(i), ternary(i), nil(i)].map((x) => String(x)).join(",") + "," + text(i)).join(" ");`,
    "4,5,40,104,4,4 5,6,50,105,5,5 -4,-4,-4,-4,-4,none:0 -4,-4,-4,-4,-4,none:0 -4,-4,-4,-4,-4,none:0"),
  body("maybe_let_alias", `  const a = [4];
  let v = a[9];
  const copy = v;
  const before = copy ?? -1;
  if (v === undefined) v = 7;
  v = v + 1;
  let w = 0;
  w = a[5];
  const after = w ?? -2;
  return [before, v, after].map((x) => String(x)).join(",");`, "-1,8,-2"),
  body("maybe_destructure", `  const none: number[] = [];
  const pair = [1, 2];
  const [x] = none;
  const [y, z] = pair;
  const r = { items: none };
  const head = r.items[0];
  const flags: boolean[] = [true];
  const on = flags[0];
  const off = flags[3];
  const out = [String(x ?? -1), String((y ?? 0) + (z ?? 0)), String(head === undefined)];
  if (on) out.push("on");
  if (!off) out.push("off");
  return out.join(",");`, "-1,3,true,on,off"),
  body("maybe_values", `  const rows: Row[] = [{ n: 1, tags: ["a"] }];
  const show = (i: number): string => {
    const row = rows[i];
    if (row === undefined) return "-";
    row.tags.push("b");
    const { n } = row;
    return row.tags.join("") + String(n) + String(row.n + 1) + String(take(row));
  };
  const lists = [[1]];
  const list = lists[5];
  list?.push(2);
  return show(0) + show(3) + String(list?.length ?? 0);`, "ab121-0", "type Row = { n: number; tags: string[] };\nconst take = (r: Row): number => r.n;\n"),
  body("maybe_dict", `  const d: Record<string, number> = { a: 1 };
  const have = d["a"];
  const direct = d["a"] + 1;
  const miss = d["zz"];
  const early = (k: string): number => { const v = d[k]; if (v === undefined) return -1; return v + 1; };
  return [have + 1, direct, miss ?? -3, early("a"), early("q"), d["q"] ?? -4].map((x) => String(x)).join(",");`, "2,2,-3,2,-1,-4"),
  body("maybe_union", `  const shapes: Shape[] = [{ kind: "box", items: [1] }, { kind: "none", why: "w" }];
  const show = (i: number): string => {
    const sh = shapes[i];
    if (sh === undefined) return "-";
    if (sh.kind === "box") return sh.items.join("");
    return sh.why;
  };
  const tag = (i: number): string => {
    const sh = shapes[i];
    if (sh === null) return "-";
    switch (sh.kind) {
      case "box": return String(sh.items.length);
      case "none": return sh.why;
    }
  };
  return show(0) + show(1) + show(2) + tag(0) + tag(1) + tag(2);`, "1w-1w-", "type Shape = { kind: \"box\"; items: number[] } | { kind: \"none\"; why: string };\n"),
  body("new_map", `  const show = (m: Map<string, number>): string => Array.from(m.entries()).map((e) => e[0] + "=" + String(e[1])).join(" ");
  const pairs: [string, number][] = [["b", 2], ["a", 1], ["b", 3]];
  const literal = new Map<string, number>([["y", 1], ["x", 2], ["y", 3]]);
  const fromVar = new Map<string, number>(pairs);
  const copy = new Map<string, number>(literal);
  copy.set("z", 9);
  const entries = new Map<string, number>(copy.entries());
  const record: Record<string, number> = { q: 4 };
  const fromObject = new Map<string, number>(Object.entries(record));
  const empty = new Map<string, number>([]);
  const zero = new Map<number, string>([[0, "a"], [-0, "b"]]);
  const pick = (on: boolean): Map<string, number> | null => on ? literal : null;
  const maybe = new Map<string, number>(pick(false));
  const inferred = new Map([["k", "v"]]);
  return [show(literal), show(fromVar), show(copy), show(entries), show(fromObject), String(empty.size), String(zero.size), zero.get(0) ?? "-", String(maybe.size), inferred.get("k") ?? "-"].join("|");`,
    "y=3 x=2|b=3 a=1|y=3 x=2 z=9|y=3 x=2 z=9|q=4|0|1|b|0|v"),
  body("new_set", `  const list = [2, 1, 2, -0, 0];
  const a = new Set<number>(list);
  const b = new Set<number>(a);
  b.add(5);
  const chars = new Set<string>("a😀a");
  const m = new Map<string, number>([["k", 1]]);
  const pairs = new Set(m);
  const keys = new Set<string>(m.keys());
  const none = new Set<number>([]);
  return [Array.from(a).join(","), Array.from(b).join(","), Array.from(chars).join(","), String(chars.size), String(pairs.size), Array.from(keys).join(""), String(none.size)].join("|");`,
    "2,1,0|2,1,0,5|a,😀|2|1|k|0"),
  body("dict_compound", `  let calls = "";
  const d: Record<string, number> = { a: 10, z: 1 };
  const map = (): Record<string, number> => { calls += "d"; return d; };
  const key = (k: string): string => { calls += "k"; return k; };
  const num = (v: number): number => { calls += "v"; return v; };
  map()[key("a")] += num(5);
  map()[key("a")] -= num(1);
  map()[key("a")] *= num(3);
  map()[key("a")] /= num(2);
  map()[key("a")] %= num(8);
  map()[key("a")]++;
  map()[key("a")]--;
  map()[key("miss")] += num(1);
  map()[key("gone")]++;
  const post = map()[key("z")]++;
  const pre = ++map()[key("z")];
  const sum = map()[key("z")] += num(1);
  const kept = map()[key("z")] ??= num(100);
  const added = map()[key("n")] ??= num(7);
  d.z += 1;
  d.fresh ??= 2;
  d.q = 3;
  return calls + "|" + [d["a"] ?? -1, d["miss"] ?? -1, d["gone"] ?? -1, post, pre, sum, kept, added, d.z + 0, d.fresh + d.q].map((x) => String(x)).join(",") + "|" + Object.keys(d).join("");`,
    "dkvdkvdkvdkvdkvdkdkdkvdkdkdkdkvdkdkv|5,NaN,NaN,1,3,4,4,7,5,5|azmissgonenfreshq"),
  body("dict_compound_other", `  const names: Record<string, string> = { a: "x" };
  names["a"] += "y";
  names["b"] += "!";
  const counts: Record<string, Int> = { a: int(1) };
  counts["a"]++;
  const before = counts["a"]--;
  const holder: Record<string, number | null> = { a: null };
  holder["a"] ??= 4;
  holder["b"] ??= 5;
  return [names["a"] ?? "", names["b"] ?? "", String(before), String(counts["a"] ?? 0), String(holder["a"] ?? 0), String(holder["b"] ?? 0)].join(",");`,
    "xy,undefined!,2,1,4,5", 'import { int, type Int } from "@plasma-media/kiln";\n'),
  body("narrow_path", `  const show = (h: Holder): string => {
    const out: string[] = [h.shape.id];
    if (h.shape.kind === "box") out.push(h.shape.items.join("") + h.shape.id);
    if (h.deep.shape.kind === "none") out.push(h.deep.shape.why);
    if (h.maybe !== null && h.maybe.kind === "box") out.push(String(h.maybe.items.length));
    if (h.shape.kind === "box") {
      const copy = h.shape;
      const { items } = h.shape;
      out.push(String(copy.items.length + items.length));
    }
    if (h.shape.kind !== "dot") out.push(h.shape.id + h.shape.kind);
    switch (h.deep.shape.kind) {
      case "box": out.push("B" + h.deep.shape.items.join("")); break;
      case "none": out.push("N" + h.deep.shape.why); break;
      default: out.push("D" + h.deep.shape.id);
    }
    return out.join(",");
  };
  const box: Shape = { kind: "box", id: "b", items: [1, 2] };
  const none: Shape = { kind: "none", id: "n", why: "w" };
  const dot: Shape = { kind: "dot", id: "d" };
  const holders: Holder[] = [{ shape: box, deep: { shape: none }, maybe: box }, { shape: dot, deep: { shape: box }, maybe: null }];
  return holders.map((h) => show(h)).join("|");`,
    "b,12b,w,2,4,bbox,Nw|d,B12", "type Shape = { kind: \"box\"; id: string; items: number[] } | { kind: \"none\"; id: string; why: string } | { kind: \"dot\"; id: string };\ntype Holder = { shape: Shape; deep: { shape: Shape }; maybe: Shape | null };\n"),
  body("tuple_forms", `  const four: [number, number, number, number] = [1, 2, 3, 4];
  const one: [string] = ["a"];
  const tail: [number, ...number[]] = [5, 6, 7];
  const fixed = [8, 9, 10, 11] as const;
  const none: [] = [];
  const pair: [number, string] = [1, "x"];
  const triple: [number, number, number] = [3, 2, 1];
  const pairs: [number, number][] = [[1, 2]];
  let i = 2;
  const [a, b] = four;
  return [
    String(four[i]), String(four[3]), String(a + b), one[0], String(tail[2]), String(tail.length), String(fixed[i]),
    String(none.length), String(pair.length), String(triple.length),
    JSON.stringify(pair), JSON.stringify(pairs), JSON.stringify(four), String(pair), ` + "`${triple}`" + `, String(pairs),
  ].join(";");`,
    '3;4;3;a;7;3;10;0;2;3;[1,"x"];[[1,2]];[1,2,3,4];1,x;3,2,1;1,2'),
  body("lone_surrogate", `  const high: string = "\\uD800";
  const braced = "a\\u{DC00}b";
  const tpl = ` + "`x\\uDBFF${high}\\u{D801}\\r`" + `;
  const bare = ` + "`\\uDFFF`" + `;
  const d: Record<string, number> = { "\\uD800": 1 };
  d["\\uDC00"] = 2;
  const codes = (s: string) => Array.from({ length: s.length }, (_, i) => String(s.charCodeAt(i))).join(".");
  let hit = "no";
  switch (high) { case "\\uDC00": hit = "low"; break; case "\\uD800": hit = "high"; break; }
  return [codes(high), codes(braced), codes(tpl), codes(bare), codes("\\uD83D\\uDE00\\uFFFD\\uD800"), JSON.stringify(high), JSON.stringify(d), String(d["\\uD800"] ?? 0), hit, String(high === "\\uFFFD")].join(";");`,
    "55296;97.56320.98;120.56319.55296.55297.13;57343;55357.56832.65533.55296;\"\\ud800\";{\"\\ud800\":1,\"\\udc00\":2};1;high;false"),
  body("repeat_errors", `  const counts = [-1, -1.5, Infinity, -Infinity, -0.5, NaN, 2.9, 1e10, -1e21];
  const out = counts.map((n) => {
    try { return "[" + "a".repeat(n) + "]"; } catch (e) { return errorMessage(e); }
  });
  out.push("[" + "".repeat(1e10) + "]");
  try { "a".repeat(-2); } catch (e) { out.push(String(e)); }
  return out.join(";");`,
    "Invalid count value: -1;Invalid count value: -1.5;Invalid count value: Infinity;Invalid count value: -Infinity;[];[];[aa];Invalid string length;Invalid count value: -1e+21;[];RangeError: Invalid count value: -2",
    'import { errorMessage } from "@plasma-media/kiln";\n'),
];
