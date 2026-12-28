// KILN-74: an absolute component root which the component places itself, seen from the generator;
// that the Kotlin compiles and lays out as Chromium does is CompiledPlacedRootTest.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "@plasma-media/kiln/cli";
import { GEOMETRY, STATES, writePlacedProject } from "../scripts/placed-project.mjs";

function withProject(edit: (source: string) => void, use: (errors: { code: string; message: string }[], kotlin: string) => void) {
  const directory = mkdtempSync(join(tmpdir(), "kiln-placed-"));
  try {
    writePlacedProject(directory);
    edit(join(directory, "src"));
    const out = join(directory, "out");
    const result = build({ config: join(directory, "kiln.config.json"), target: "compose", out });
    const errors = result.diagnostics.filter(d => d.level === "error");
    const kotlin = errors.length ? "" : readdirSync(out, { recursive: true, encoding: "utf8" })
      .filter(file => file.endsWith(".kt")).map(file => readFileSync(join(out, file), "utf8")).join("\n");
    use(errors, kotlin);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("no argument of an absolute slot reads the state of the component under it", () => {
  withProject(() => {}, (errors, kotlin) => {
    assert.deepEqual(errors, []);
    const slots = kotlin.split("\n").filter(line => line.includes("KilnAbsoluteSlot("));
    assert.deepEqual(slots.filter(line => line.includes("__kiln_v")), []);
    assert.ok(kotlin.includes("kilnAbsolutePlace("));
    assert.ok(Object.keys(GEOMETRY).length * Object.keys(STATES).length >= 128);
  });
});

for (const [name, limits] of [["width", "min-width: 60%; max-height: 10px"], ["height", "min-height: 10px; max-width: 50%"]]) {
  test(`a ratio between a min ${name} and a max size of the other side is an error`, () => {
    withProject(source => {
      const file = join(source, "placed.module.css");
      writeFileSync(file, readFileSync(file, "utf8").replace(".ratio_colorOn {", `.ratio_colorOn { ${limits};`));
    }, errors => {
      assert.deepEqual(errors.map(error => error.code), ["KCSS0027"]);
      assert.match(errors[0].message, /aspect-ratio/);
    });
  });
}
