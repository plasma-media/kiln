// KILN-34/3: the class of a record without a declared name is its shape, not its place.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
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

  it("stay with the contracts of a project which has its own package for them", context => {
    const out = mkdtempSync(join(tmpdir(), "kiln-shapes-"));
    context.after(() => rmSync(out, { recursive: true, force: true }));
    const config = fileURLToPath(new URL("../hooks-project/kiln.config.json", import.meta.url));
    assert.deepEqual(build({ config, target: "compose", out }).diagnostics.filter(item => item.level === "error"), []);
    const files = readdirSync(join(out, "compose"), { recursive: true }).map(String).filter(file => file.endsWith(".kt"));
    assert.deepEqual(files.filter(file => file.endsWith("Shapes.kt")), ["kiln/generated/hooks/contracts/shapes/Shapes.kt"]);
    for (const file of files) {
      assert.doesNotMatch(readFileSync(join(out, "compose", file), "utf8"), /kiln\.generated\.shapes\b/, file);
    }
  });
});
