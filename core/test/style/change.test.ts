import assert from "node:assert/strict";
import test from "node:test";
import { catalog, changeKinds, conditionChanges, type CssValue } from "../../style/index.ts";
import { properties } from "../../style/spec.ts";

// KILN-91: a new property without a kind of change fails here.
test("every property of the catalog has a kind of change", () => {
  assert.deepEqual(Object.keys(changeKinds).filter(name => name !== "-kiln-max-lines").sort(),
    Object.keys(properties).sort());
  assert.ok(Object.keys(catalog).length > 0);
});

// The kinds a target may answer without measuring: a size called paint would be caught here.
test("only what keeps the boxes is paint or layer", () => {
  const cheap = Object.keys(changeKinds).filter(name => ["paint", "layer"].includes(changeKinds[name]!)).sort();
  assert.deepEqual(cheap, ["background", "background-color", "background-image", "background-position",
    "background-repeat", "background-size", "border-bottom-color", "border-bottom-left-radius",
    "border-bottom-right-radius", "border-color", "border-left-color", "border-radius", "border-right-color",
    "border-top-color", "border-top-left-radius", "border-top-right-radius", "box-shadow", "caret-color",
    "clip-path", "color", "filter", "mask-image", "object-fit", "opacity", "outline", "stop-color",
    "stop-opacity", "text-decoration", "text-overflow", "transform", "transform-origin"]);
});

// `place` is what keeps every size: an offset or an alignment which can stretch is a size.
test("only the order and the distribution of boxes are a place", () => {
  assert.deepEqual(Object.keys(changeKinds).filter(name => changeKinds[name] === "place").sort(),
    ["justify-content", "z-index"]);
  for (const name of ["position", "top", "right", "bottom", "left", "align-items", "align-content"]) {
    assert.equal(changeKinds[name], "size", name);
  }
  assert.equal(changeKinds["scroll-behavior"], "motion");
});

const value = (css: string) => ({ css }) as CssValue;
const worlds = [[], ["f"], ["h"], ["f", "h"]].map(bits => ({ bits: new Set(bits) }));
const sheet = (world: { bits: Set<string> }) => ({
  color: value(world.bits.has("f") ? "red" : "blue"),
  padding: value(world.bits.has("h") ? "4px" : "0"),
  width: value("10px"),
});

test("a condition changes what differs when it alone is switched", () => {
  assert.deepEqual([...conditionChanges(worlds, "f", sheet).kinds], ["paint"]);
  assert.deepEqual([...conditionChanges(worlds, "h", sheet).kinds], ["size"]);
  assert.deepEqual([...conditionChanges(worlds, "none", sheet).kinds], []);
  assert.deepEqual([...conditionChanges(worlds, "f", () => ({ color: value("red") })).kinds], []);
  // A second box of the element, such as its placeholder.
  const second = conditionChanges(worlds, "f", () => ({}), world => ({ opacity: value(world.bits.has("f") ? "1" : "0") }));
  assert.deepEqual([...second.kinds], ["layer"]);
});

test("a condition which holds only with another is compared with the closest world without it", () => {
  const coupled = [[], ["f"], ["f", "v"]].map(bits => ({ bits: new Set(bits) }));
  const read = (world: { bits: Set<string> }) => ({ color: value(world.bits.has("v") ? "red" : "blue") });
  assert.deepEqual([...conditionChanges(coupled, "v", read).properties], ["color"]);
  // `v` never without `f`: switching `f` alone from `f v` has no world, the one without both is closest.
  assert.deepEqual([...conditionChanges([coupled[0]!, coupled[2]!], "f", read).properties], ["color"]);
});
