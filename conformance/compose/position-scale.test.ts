// KILN-80: unit and compiler-level checks for single-value positions, `scale(0)`, and grammar preservation.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "@plasma-media/kiln/cli";
import { compileCss } from "@plasma-media/kiln-core/style";
import { parseTransform, resolveDeclarations } from "../../targets/compose/emit/styles/styles.ts";
import { writePositionScaleProject } from "../scripts/position-scale-project.mjs";

function compileCompose(css: string, body = '<div class={s.a} />'): { kotlin: string; diagnostics: ReturnType<typeof build>["diagnostics"] } {
  const directory = mkdtempSync(join(tmpdir(), "kiln-posscale-"));
  try {
    writePositionScaleProject(directory);
    const src = join(directory, "src");
    rmSync(src, { recursive: true });
    mkdirSync(src);
    writeFileSync(join(src, "probe.module.css"), css);
    writeFileSync(join(src, "Probe.tsx"), `import s from "./probe.module.css";\nexport function Probe() { return ${body}; }\n`);
    const out = join(directory, "out");
    const result = build({ config: join(directory, "kiln.config.json"), target: "compose", out });
    const kotlin = result.diagnostics.some(d => d.level === "error") ? "" :
      readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".kt"))
        .map(file => readFileSync(join(out, file), "utf8")).join("\n");
    return { kotlin, diagnostics: result.diagnostics };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("parsePosition: single-value background-position defaults second axis to center (50%)", () => {
  const cases: [string, { dp: number; percent: number | null }, { dp: number; percent: number | null }][] = [
    ["left", { dp: 0, percent: 0 }, { dp: 0, percent: 50 }],
    ["right", { dp: 0, percent: 100 }, { dp: 0, percent: 50 }],
    ["top", { dp: 0, percent: 50 }, { dp: 0, percent: 0 }],
    ["bottom", { dp: 0, percent: 50 }, { dp: 0, percent: 100 }],
    ["center", { dp: 0, percent: 50 }, { dp: 0, percent: 50 }],
    ["10px", { dp: 10, percent: null }, { dp: 0, percent: 50 }],
    ["25%", { dp: 0, percent: 25 }, { dp: 0, percent: 50 }],
    ["0", { dp: 0, percent: null }, { dp: 0, percent: 50 }],
    ["left center", { dp: 0, percent: 0 }, { dp: 0, percent: 50 }],
    ["center top", { dp: 0, percent: 50 }, { dp: 0, percent: 0 }],
  ];
  for (const [pos, x, y] of cases) {
    const resolved = resolveDeclarations({
      "background-image": "linear-gradient(#ff0000, #0000ff)",
      "background-position": pos,
    }, "Box");
    assert.deepEqual(resolved.backgrounds[0].posX, x, `background-position: ${pos} (x)`);
    assert.deepEqual(resolved.backgrounds[0].posY, y, `background-position: ${pos} (y)`);
  }
});

test("parsePosition: single-value radial-gradient center and transform-origin default second axis to center", () => {
  for (const [pos, x, y] of [
    ["top", { dp: 0, percent: 50 }, { dp: 0, percent: 0 }],
    ["bottom", { dp: 0, percent: 50 }, { dp: 0, percent: 100 }],
    ["left", { dp: 0, percent: 0 }, { dp: 0, percent: 50 }],
    ["right", { dp: 0, percent: 100 }, { dp: 0, percent: 50 }],
    ["10px", { dp: 10, percent: null }, { dp: 0, percent: 50 }],
    ["25%", { dp: 0, percent: 25 }, { dp: 0, percent: 50 }],
  ] as const) {
    const rad = resolveDeclarations({
      "background-image": `radial-gradient(circle at ${pos}, #ff0000, #0000ff)`,
    }, "Box");
    assert.deepEqual(rad.backgrounds[0].center, { x, y }, `radial-gradient at ${pos}`);
    const origin = resolveDeclarations({ "transform-origin": pos }, "Box").transformOrigin;
    assert.deepEqual(origin, { x, y }, `transform-origin: ${pos}`);
  }
});

test("parseTransform: scale(0), -0, 0.0, .0, scale(0, 1), scale(1, 0), scaleX(0), scaleY(0) preserve 0", () => {
  assert.deepEqual(parseTransform("scale(0)"), [{ kind: "scale", sx: 0, sy: 0 }]);
  assert.deepEqual(parseTransform("scale(-0)"), [{ kind: "scale", sx: 0, sy: 0 }]);
  assert.deepEqual(parseTransform("scale(0.0)"), [{ kind: "scale", sx: 0, sy: 0 }]);
  assert.deepEqual(parseTransform("scale(.0)"), [{ kind: "scale", sx: 0, sy: 0 }]);
  assert.deepEqual(parseTransform("scale(0, 1)"), [{ kind: "scale", sx: 0, sy: 1 }]);
  assert.deepEqual(parseTransform("scale(1, 0)"), [{ kind: "scale", sx: 1, sy: 0 }]);
  assert.deepEqual(parseTransform("scale(0, 0)"), [{ kind: "scale", sx: 0, sy: 0 }]);
  assert.deepEqual(parseTransform("scaleX(0)"), [{ kind: "scale", sx: 0, sy: 1 }]);
  assert.deepEqual(parseTransform("scaleY(0)"), [{ kind: "scale", sx: 1, sy: 0 }]);
});

test("dialect grammar is unchanged: reversed two-keyword positions still produce KCSS0002", () => {
  for (const decl of [
    "background-position: top left;",
    "background-position: center left;",
    "background-position: bottom right;",
    "transform-origin: top left;",
    "transform-origin: center left;",
    "background-image: radial-gradient(circle at top left, #ff0000, #0000ff);",
    "background-image: radial-gradient(circle at center left, #ff0000, #0000ff);",
  ]) {
    const res = compileCss([{ file: "a.module.css", source: `.a { ${decl} }` }]);
    assert.ok(
      res.diagnostics.some(d => d.code === "KCSS0002"),
      `Expected KCSS0002 for: ${decl}, got ${JSON.stringify(res.diagnostics)}`,
    );
  }
});

test("emitter emits scaleX = 0f and scaleY = 0f for scale(0) and does not drop it", () => {
  const { kotlin, diagnostics } = compileCompose(".a { width: 40px; height: 40px; transform: scale(0); }");
  assert.deepEqual(diagnostics.filter(d => d.level === "error"), []);
  assert.match(kotlin, /this\.scaleX = 0f/);
  assert.match(kotlin, /this\.scaleY = 0f/);
});
