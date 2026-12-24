// KILN-35: `break` belongs to the nearest switch or loop. The source, the web output and Kotlin give one result.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

const loop = (id: string, body: string, expected: string): Positive34Fixture => ({
  id: `35_switch_${id}`,
  source: `export function run(): string {
  let o = "";
  for (let i = 0; i < 3; i += 1) {
${body}
    o += ".";
  }
  return o;
}`,
  expected,
});

export const POSITIVE_FIXTURES_35_SWITCH: Positive34Fixture[] = [
  loop("braced", `switch (i) { case 1: { o += "a"; break; } default: { o += "d"; break; } }`, "d.a.d."),
  loop("early_if", `switch (i) { case 1: if (o.length > 0) break; o += "r"; break; default: o += "d"; break; } o += "|";`, "d|.|.d|."),
  loop("if_else", `switch (i) {
      case 1: { if (i > 0) { o += "y"; break; } else { o += "n"; } o += "never"; break; }
      default: if (i > 1) { o += "g"; } else { break; } o += "t";
    }`, ".y.gt."),
  loop("nested_block", `switch (i) { case 1: { { o += "b"; if (i === 1) { { break; } } } o += "never"; break; } default: break; }`, ".b.."),
  loop("try", `switch (i) {
      case 0: try { o += "t"; if (i === 0) break; o += "never"; } finally { o += "f"; } o += "never"; break;
      case 1: try { throw new Error("x"); } catch { o += "c"; break; }
      default: { try { o += "u"; break; } catch { o += "never"; } break; }
    }`, "tf.c.u."),
  loop("continue", `switch (i) {
      case 0: o += "k"; continue;
      case 1: { if (i === 1) break; o += "never"; break; }
      default: { if (i === 2) continue; break; }
    }`, "k."),
  loop("continue_and_break", `switch (i) { case 0: if (o === "") break; break; case 1: { if (o.length > 0) { o += "s"; continue; } break; } default: break; }`, ".s."),
  loop("labelled_loop", `inner: for (let k = 0; k < 3; k += 1) {
      switch (k) { case 0: o += "z"; break; case 1: break inner; default: o += "never"; break; }
    }`, "z.z.z."),
  { id: "35_switch_labelled_break_of_the_loop", source: `export function run(): string {
  let o = "";
  outer: for (const x of [0, 1, 2]) {
    switch (x) { case 1: o += "b"; break outer; default: o += "d"; break; }
    o += ".";
  }
  return o;
}`, expected: "d.b" },
  { id: "35_switch_label_on_switch", source: `export function run(): string {
  let o = "";
  for (const x of [0, 1, 2]) {
    pick: switch (x) {
      case 0: for (const y of [1, 2]) { if (y === 2) break pick; o += "y"; } o += "never"; break;
      case 1: switch (o.length) { case 2: break pick; default: o += "never"; break; } o += "never"; break;
      default: o += "d"; break pick;
    }
    o += ".";
  }
  return o;
}`, expected: "y..d." },
  loop("loop_inside", `switch (i) {
      case 1: { let n = 0; while (n < 5) { n += 1; if (n === 2) continue; if (n === 4) break; o += String(n); } o += "w"; break; }
      case 2: { if (o === "") break; for (const c of ["m", "n"]) { if (c === "n") break; o += c; } o += "!"; break; }
      default: for (const c of ["p", "q"]) { if (c === "q") break; o += c; } break;
    }`, "p.13w.m!."),
  loop("switch_in_switch", `switch (i) {
      case 1: {
        switch (o.length) { case 0: o += "never"; break; default: if (i > 0) break; o += "never"; break; }
        o += "m";
        if (o.length > 0) break;
        o += "never";
        break;
      }
      default: switch (i) { case 0: o += "0"; break; default: o += "2"; break; } break;
    }`, "0.m.2."),
  loop("groups_and_default_first", `switch (i) { default: o += "d"; break; case 7: case 1: o += "g"; break; case 8: { break; } }`, "d.g.d."),
  loop("default_in_a_group", `switch (i) { case 0: default: case 9: if (i === 2) break; o += "e"; break; case 1: break; }`, "e..."),
  { id: "35_switch_return", source: `function pick(n: number): string {
  switch (n) { case 0: { return "zero"; } case 1: if (n > 0) return "one"; break; case 2: break; default: return "many"; }
  return "after";
}
export function run(): string { return pick(0) + pick(1) + pick(2) + pick(3); }`, expected: "zerooneaftermany" },
  { id: "35_switch_union", source: `type Item = { kind: "a"; id: string; n: number } | { kind: "b"; id: string; s: string } | { kind: "c"; id: string };
function show(items: Item[]): string {
  let o = "";
  for (const item of items) {
    switch (item.kind) {
      case "a": { if (item.n === 0) break; o += String(item.n); break; }
      case "b": { if (item.s === "") { o += "-"; break; } o += item.s; break; }
      default: o += item.id; break;
    }
    o += ".";
  }
  return o;
}
function group(item: Item): string {
  switch (item.kind) { case "a": case "b": { return item.id + "ab"; } case "c": return item.id + "c"; }
}
function rest(item: Item): string {
  switch (item.kind) { case "c": return item.id; default: case "a": return item.id + "r"; }
}
export function run(): string {
  const items: Item[] = [{ kind: "a", id: "1", n: 0 }, { kind: "a", id: "2", n: 5 }, { kind: "b", id: "3", s: "" }, { kind: "b", id: "4", s: "x" }, { kind: "c", id: "5" }];
  return show(items) + "|" + items.map(group).join() + "|" + items.map(rest).join();
}`, expected: ".5.-.x.5.|1ab,2ab,3ab,4ab,5c|1r,2r,3r,4r,5" },
  { id: "35_switch_async", source: `async function step(n: number): Promise<string> { return "s" + String(n); }
export async function run(): Promise<string> {
  let o = "";
  for (let i = 0; i < 4; i += 1) {
    switch (i) {
      case 0: { const v = await step(i); if (v !== "") break; o += "never"; break; }
      case 1: o += await step(i); continue;
      case 2: try { o += await step(i); break; } finally { o += "f"; }
      default: { o += "d"; break; }
    }
    o += ".";
  }
  return o;
}`, expected: ".s1s2f.d.", async: true },
  { id: "35_switch_without_a_loop", source: `function pick(n: number): string {
  let o = "";
  switch (n) { case 1: { if (o === "") break; o += "never"; break; } case 2: { o += "two"; break; } default: o += "other"; }
  return o;
}
export function run(): string {
  const press = (n: number): string => { switch (n) { case 1: if (n > 0) break; return "never"; default: return "d"; } return "after"; };
  return pick(1) + pick(2) + pick(3) + press(1) + press(2);
}`, expected: "twootherafterd" },
];
