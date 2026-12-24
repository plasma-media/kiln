// KILN-36: `untrack`, `flush` and `logFrame` in a logic module, and `let` of a `for` as a scope of its own.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

export const POSITIVE_FIXTURES_36: Positive34Fixture[] = [
  { id: "36_api_calls", source: `
import { flush, logFrame, untrack } from "@plasma-media/kiln";
const top = untrack(() => 40);
export function run(): string {
  logFrame("kiln36", "run");
  flush();
  const inner = () => {
    flush();
    return untrack(() => {
      const two = 2;
      return top + two;
    });
  };
  untrack(() => logFrame("kiln36", "inside"));
  return String(inner());
}`, expected: "42" },
  { id: "36_api_renamed", source: `
import { flush as f, logFrame as log, untrack as u } from "@plasma-media/kiln";
export function untrack(): string { return "own"; }
export function flush(x: number): number { return x + 1; }
export async function run(): Promise<string> {
  f();
  log("kiln36", "async");
  const read = (n: number) => u(() => flush(n));
  return untrack() + String(read(1));
}`, expected: "own2" },
];

const scope = (id: string, body: string, expected: string): Positive34Fixture => ({
  id: `36_scope_${id}`,
  source: `export function run(): string {\n  let o = "";\n${body}\n  return o;\n}`,
  expected,
});

export const POSITIVE_FIXTURES_36_SCOPE: Positive34Fixture[] = [
  scope("twice", `for (let i = 0; i < 3; i += 1) o += String(i);
  for (let i = 0; i < 2; i += 1) o += String(i);`, "01201"),
  scope("outer_kept", `let i = 7;
  for (let i = 0; i < 2; i += 1) o += String(i);
  o += "|" + String(i);
  i += 1;
  for (let i = 5; i < 6; i += 1) o += String(i);
  o += "|" + String(i);`, "01|75|8"),
  scope("declared_after", `if (o === "") {
    for (let i = 0; i < 2; i += 1) o += String(i);
    const i = 9;
    o += String(i);
  }`, "019"),
  scope("nested", `for (let i = 0; i < 2; i += 1) {
    for (let i = 5; i < 7; i += 1) o += String(i);
    o += String(i);
  }`, "560561"),
  { id: "36_scope_param", source: `function count(i: number): string {
  let o = "";
  for (let i = 0; i < 2; i += 1) o += String(i);
  return o + "|" + String(i);
}
export function run(): string { return count(4); }`, expected: "01|4" },
  { id: "36_scope_param_default", source: `function count(i = 3): string {
  let o = "";
  for (let i = 0; i < 2; i += 1) o += String(i);
  return o + "|" + String(i);
}
export function run(): string { return count(); }`, expected: "01|3" },
  { id: "36_scope_captured_outer", source: `const i = "module";
export function run(): string {
  let o = "";
  for (let i = 0; i < 2; i += 1) o += String(i);
  return o + i;
}`, expected: "01module" },
  scope("switch_case", `let i = 3;
  for (let k = 0; k < 3; k += 1) {
    switch (k) {
      case 0: for (let i = 0; i < 3; i += 1) { if (i === 1) continue; o += String(i); } o += "."; break;
      case 1: for (let i = 0; i < 3; i += 1) { if (i === 1) break; o += String(i); } o += "."; break;
      default: o += String(i);
    }
  }`, "02.0.3"),
  scope("switch_inside", `let i = "s";
  outer: for (let i = 0; i < 4; i += 1) {
    switch (i) {
      case 0: o += "a"; break;
      case 1: continue;
      case 2: if (o.length > 0) break; o += "never"; break;
      default: break outer;
    }
    o += String(i);
  }
  o += i;
  for (let i = 0; i < 3; i += 1) {
    rows: for (let j = 0; j < 3; j += 1) {
      if (j === 1) continue rows;
      if (i === 1) break;
      o += String(j);
    }
  }`, "a02s0202"),
  scope("without_let", `let i = 0;
  for (i = 0; i < 2; i += 1) o += String(i);
  for (i = 0; i < 2; i += 1) o += String(i);
  o += "|" + String(i);`, "0101|2"),
  scope("closures", `const out: (() => number)[] = [];
  const i = 8;
  for (let i = 0; i < 3; i += 1) out.push(() => i);
  for (let i = 3; i < 5; i += 1) out.push(() => i);
  o = out.map(read => String(read())).join("") + String(i);`, "012348"),
  scope("lambda", `const read = (i: number): string => {
    let inner = "";
    for (let i = 0; i < 2; i += 1) inner += String(i);
    return inner + String(i);
  };
  o = read(6);`, "016"),
  { id: "36_scope_async", source: `import { delay } from "@plasma-media/kiln";
async function twice(x: number): Promise<number> { await delay(0); return x; }
export async function run(): Promise<string> {
  let o = "";
  const i = "x";
  for (let i = 0; i < 2; i += 1) { await delay(0); o += String(i); }
  for (let i = 0; i < 2; i += 1) o += String(await twice(i));
  return o + i;
}`, expected: "0101x" },
  scope("forof_body", `const i = "k";
  for (let item of [1, 2]) {
    item += 1;
    o += String(item);
    if (o.length > 0) { const item = "b"; o += item; }
  }
  for (let v of [1]) {
    o += String(v);
    const v2 = v;
    o += String(v2) + i;
  }`, "2b3b11k"),
  scope("blocks", `const x = "a";
  { const x = "b"; o += x; }
  { let x = "c"; x += "!"; o += x; }
  o += x;
  try { throw new Error("t"); } catch (x) { o += "e"; }
  o += x;
  switch (o.length) {
    case 0: { const x = "n"; o += x; break; }
    default: { const x = "d"; o += x; break; }
  }
  o += x;`, "bc!aeada"),
  scope("forof_redeclared", `for (let v of [1, 2]) {
    v += 1;
    o += String(v);
    const w = v;
    o += String(w);
  }
  for (let v of [1]) {
    o += String(v);
    { const v = 2; o += String(v); }
  }`, "223312"),
  { id: "36_scope_forof_same_block", source: `export function run(): string {
  let o = "";
  for (let v of [1, 2]) {
    const v = 7;
    o += String(v);
  }
  return o;
}`, expected: "77" },
  scope("closure_writes", `const out: (() => number)[] = [];
  for (let i = 0; i < 6; i += 1) { out.push(() => i); i += 1; }
  for (let i = 0; i < 6; i += 1) { out.push(() => i); if (i % 2 === 0) { i += 1; continue; } }
  for (let i = 0; i < 9; i += 1) { const bump = () => { i += 3; }; bump(); out.push(() => i); if (i > 4) break; }
  o = out.map(read => String(read())).join(",");`, "1,3,5,1,3,5,3,7"),
  scope("across_run", `outer: for (let i = 0; i < 3; i += 1) {
    for (let i = 0; i < 3; i += 1) { if (i === 1) continue outer; o += String(i); }
    o += "never";
  }
  done: for (let i = 0; i < 3; i += 1) {
    for (let i = 0; i < 3; i += 1) { if (i === 1) break done; o += String(i); }
  }`, "0000"),
  scope("many", `for (let i = 0, j = 3; i < j; i += 1, j -= 1) o += String(i) + String(j);
  for (const a = 1, b = 2; o.length < a + b + 4; ) o += "c";`, "0312ccc"),
  scope("many_outer", `let i = 7;
  const j = 100;
  for (let i = 0, j = 3; i < j; i++, j--) o += String(i) + String(j);
  for (let k = 0, j = k + 2; k < j; k += 1) o += String(k);
  o += "|" + String(i) + "|" + String(j);`, "031201|7|100"),
  scope("many_captured", `const out: (() => string)[] = [];
  for (let i = 0, j = 10; i < 3; i += 1, j -= 1) out.push(() => String(i) + ":" + String(j));
  for (let i = 0, j = 10; i < 6; i += 1) { out.push(() => String(i) + ":" + String(j)); i += 1; j += 5; }
  for (let i = 0, j = 0; i < 4; i += 1) { out.push(() => String(j)); if (i < 2) { j += 2; continue; } i += 1; }
  o = out.map(read => read()).join(" ");`, "0:10 1:9 2:8 1:15 3:20 5:25 2 4 4"),
  scope("many_assigned", `let i = 9;
  let j = 9;
  for (i = 0, j = 3; i < j; i += 1, j -= 1) o += String(i) + String(j);
  o += "|" + String(i) + String(j);
  for (i = 0; i < 2; (i += 1, j += 1)) o += "x";
  o += String(j);`, "0312|21xx3"),
  scope("many_destructured", `const pair: [number, number] = [1, 4];
  for (let [a, b] = pair; a < b; a += 1, b -= 1) o += String(a) + String(b);`, "1423"),
  scope("statements", `let a = 1, b = 2;
  const c = a + b, d = c * 2;
  a += 10;
  o += String(a) + String(b) + String(c) + String(d);`, "11236"),
];
