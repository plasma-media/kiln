import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { kilnScrollDistance, type KilnSnapAlign } from "../src/scroll-snap.ts";

// The same table as the Kotlin formula (CompiledScrollTest) and both targets on real screens.
const table = JSON.parse(readFileSync(new URL("../../../../conformance/scroll.cases.json", import.meta.url), "utf8"));
const aligns: KilnSnapAlign[] = ["none", "start", "center", "end"];

test("the scroll formula follows the table", () => {
  for (const row of table.cases) {
    const item = Object.fromEntries(table.columns.map((column: string, i: number) => [column, row[i]]));
    const size = (i: number) => item.long && i === item.index ? table.longSize : table.itemSize;
    const sum = (length: number) => Array.from({ length }, (_, i) => size(i)).reduce((a, b) => a + b, 0);
    const [start, end] = table.paddings[item.padding];
    for (const align of aligns) {
      const distance = kilnScrollDistance(sum(item.index) - item.from, size(item.index), table.viewport, start, end, align);
      const actual = Math.min(sum(table.count) - table.viewport, Math.max(0, item.from + distance));
      assert.ok(Math.abs(actual - item[align]) <= 1,
        `${item.name} pad=${item.padding} long=${item.long} ${align}: expected ${item[align]}, was ${actual}`);
    }
  }
});

test("a shift within half a pixel is no scroll", () => {
  assert.equal(kilnScrollDistance(48.4, 100, 540, 48, 0, "start"), 0);
  assert.ok(Math.abs(kilnScrollDistance(48.6, 100, 540, 48, 0, "start") - 0.6) < 1e-9);
});
