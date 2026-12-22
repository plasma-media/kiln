import { test } from "node:test";
import assert from "node:assert/strict";
import { StyleVariants, mediaAxis, type VariantAxis, type World } from "../emit/styles/variants.ts";
import type { ResolvedElementStyle } from "../emit/styles/styles.ts";

const cls = (name: string): VariantAxis => ({ id: `c:${name}`, kind: "class", kt: name, owner: "e" });
const state = (name: string, kt: string, owner = "e"): VariantAxis =>
  ({ id: `s:${owner}:${name}`, kind: "state", kt, owner, state: name });
const none = {} as ResolvedElementStyle;
const has = (world: World, axis: VariantAxis) => world.bits.has(axis.id);

/** Evaluates a generated expression for concrete values of the axis variables. */
function run(expression: string, variables: Record<string, boolean>): unknown {
  const js = (source: string): string => {
    const match = /^\(if \((\w+)\) /.exec(source);
    if (!match) return source;
    let depth = 0;
    for (let i = match[0].length; i < source.length; i++) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")") depth--;
      else if (depth === 0 && source.startsWith(" else ", i)) {
        return `(${match[1]} ? ${js(source.slice(match[0].length, i))} : ${js(source.slice(i + 6, -1))})`;
      }
    }
    throw new Error(source);
  };
  return new Function(...Object.keys(variables), `return ${js(expression)};`)(...Object.values(variables));
}

test("no axes give a constant", () => {
  const variants = new StyleVariants([], () => none);
  assert.equal(variants.worlds.length, 1);
  assert.equal(variants.expr(() => "100.dp"), "100.dp");
  assert.equal(variants.varies(() => "100.dp"), false);
});

test("one class axis selects between two values", () => {
  const big = cls("big");
  const variants = new StyleVariants([big], () => none);
  assert.equal(variants.expr((_, world) => has(world, big) ? "150.dp" : "100.dp"), "(if (big) 150.dp else 100.dp)");
});

test("three class axes keep the value of every combination", () => {
  const axes = [cls("a"), cls("b"), cls("c")];
  const variants = new StyleVariants(axes, () => none);
  assert.equal(variants.worlds.length, 8);
  const value = (a: boolean, b: boolean, c: boolean) => String(c ? 3 : b ? 2 : a ? 1 : 0);
  const expression = variants.expr((_, world) => value(has(world, axes[0]), has(world, axes[1]), has(world, axes[2])));
  for (let mask = 0; mask < 8; mask++) {
    const [a, b, c] = [1, 2, 4].map(bit => (mask & bit) !== 0);
    assert.equal(String(run(expression, { a, b, c })), value(a, b, c), `${mask}: ${expression}`);
  }
});

test("min-width and max-width yield only reachable combinations, including fractional widths", () => {
  const wide = mediaAxis({ feature: "min-width", value: "600px" }, "wide");
  const narrow = mediaAxis({ feature: "max-width", value: "599px" }, "narrow");
  const variants = new StyleVariants([wide, narrow], () => none);
  const reached = variants.worlds.map(world => `${Number(has(world, wide))}${Number(has(world, narrow))}`).sort();
  // 599.5 dp matches neither; no width matches both.
  assert.deepEqual(reached, ["00", "01", "10"]);
  const expression = variants.expr((_, world) => has(world, wide) ? "3" : has(world, narrow) ? "1" : "2");
  assert.equal(run(expression, { wide: true, narrow: false }), 3);
  assert.equal(run(expression, { wide: false, narrow: true }), 1);
  assert.equal(run(expression, { wide: false, narrow: false }), 2);
});

test("unreachable media combinations add no conditions", () => {
  const small = mediaAxis({ feature: "min-width", value: "600px" }, "w600");
  const large = mediaAxis({ feature: "min-width", value: "900px" }, "w900");
  const variants = new StyleVariants([small, large], () => none);
  assert.equal(variants.worlds.length, 3);
  assert.equal(variants.expr((_, world) => has(world, large) ? "2" : "1"), "(if (w900) 2 else 1)");
});

test("a state wins over a class in the fixed axis order", () => {
  const visible = state("focus-visible", "fv");
  const focus = state("focus", "foc");
  const on = cls("on");
  const variants = new StyleVariants([on, focus, visible], () => none);
  assert.deepEqual(variants.axes.map(axis => axis.kt), ["fv", "foc", "on"]);
  assert.ok(variants.worlds.every(world => !has(world, visible) || has(world, focus)));
  assert.equal(
    variants.expr((_, world) => has(world, visible) ? "red" : has(world, on) ? "yellow" : "white"),
    "(if (fv) red else (if (on) yellow else white))",
  );
  // A rule of `:focus` alone needs no test of `:focus-visible`.
  assert.equal(variants.expr((_, world) => has(world, focus) ? "1" : "0"), "(if (foc) 1 else 0)");
});

test("an irrelevant axis is absent from the expression", () => {
  const axes = [state("hover", "hov"), cls("a"), cls("b")];
  const variants = new StyleVariants(axes, () => none);
  assert.equal(variants.expr((_, world) => has(world, axes[2]) ? "x" : "y"), "(if (b) x else y)");
});

test("restrict keeps the expression of one branch minimal", () => {
  const a = cls("a");
  const b = cls("b");
  const variants = new StyleVariants([a, b], () => none).restrict((_, world) => has(world, a));
  assert.equal(variants.expr((_, world) => `${has(world, a)}-${has(world, b)}`), "(if (b) true-true else true-false)");
});

test("more than 12 axes fail loudly with the place of the element", () => {
  const axes = Array.from({ length: 13 }, (_, index) => cls(`a${index}`));
  assert.throws(() => new StyleVariants(axes, () => none, "Screen.tsx:7"), /Screen\.tsx:7 has 13 style variant axes/);
});
