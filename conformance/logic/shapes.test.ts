// KILN-34/3: the class of a record without a declared name is its shape, not its place.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { emitKotlinModule, emitShapes } from "@plasma-media/kiln-target-compose/emit/logic";

const sources: [string, string][] = [
  ["a.ts", `export const make = (n: number) => ({ w: n, h: n });
export const other = () => ({ id: "a", on: true });`],
  ["b.ts", `export function grow(s: { h: number; w: number }) { return { w: s.w + 1, h: s.h + 1 }; }`],
  ["c.ts", `export function read(s: { on: boolean | null; id?: string }): string { return s.id ?? ""; }`],
];

function shapes(order: [string, string][]): string {
  const result = analyzeLogicSources(Object.fromEntries(order));
  assert.deepEqual(result.diagnostics, []);
  const modules = result.ir.modules;
  return emitShapes(modules, modules.map(module => emitKotlinModule(module).code)) ?? "";
}

describe("shape classes", () => {
  it("are one per set of field names, with the same text in any order of the files", () => {
    const text = shapes(sources);
    assert.deepEqual([...text.matchAll(/class (\w+)/g)].map(match => match[1].replace(/_[0-9a-f]{8}$/, "")),
      ["Shape_h_w", "Shape_id_on"]);
    assert.equal(shapes([...sources].reverse()), text);
    assert.equal(shapes([sources[1], sources[2], sources[0]]), text);
  });
});
