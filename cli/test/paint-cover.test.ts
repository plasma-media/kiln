import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/paint-cover/", import.meta.url));
const source = readFileSync(join(fixture, "src/screens/Cover.tsx"), "utf8");
const styles = readFileSync(join(fixture, "src/screens/Cover.module.css"), "utf8");

/** Compiles the fixture screen with edits of its TSX and CSS; returns the Kotlin of the screen. */
function compile(context: TestContext, edit: { tsx?: [string, string][]; css?: string; mode?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), "kiln-paint-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  let tsx = source;
  for (const [from, to] of edit.tsx ?? []) {
    assert.ok(tsx.includes(from), from);
    tsx = tsx.replace(from, to);
  }
  writeFileSync(join(root, "src/screens/Cover.tsx"), tsx);
  writeFileSync(join(root, "src/screens/Cover.module.css"), styles + (edit.css ?? ""));
  delete process.env.KILN_FLEX_CONTAINER;
  if (edit.mode === undefined) delete process.env.KILN_PAINT;
  else process.env.KILN_PAINT = edit.mode;
  try {
    const out = join(root, "out");
    const result = build({ config: join(root, "kiln.config.json"), target: "compose", out });
    assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
    const file = readdirSync(out, { recursive: true, encoding: "utf8" }).find(name => name.endsWith("Screen_Cover.kt"))!;
    return readFileSync(join(out, file), "utf8");
  } finally {
    delete process.env.KILN_PAINT;
  }
}

const count = (text: string, part: string) => text.split(part).length - 1;
const baked = (kotlin: string) => count(kotlin, ".kilnBakedScrim(");

const between = "      <Box class={styles.scrimLeft} />\n";

const accepted: [string, Parameters<typeof compile>[1], number][] = [
  ["the hero shape", {}, 2],
  ["an element which is never shown does not stand between", {
    tsx: [[between, "      <Box class={styles.gone} />\n" + between]], css: ".gone { display: none; }",
  }, 2],
  ["pictures without a wrapper", { tsx: [["<Box class={styles.hero}>", "<>"], ["      </Box>\n      <Box class={styles.scrimLeft}", "      </>\n      <Box class={styles.scrimLeft}"]] }, 2],
  ["a solid colour as a scrim", { css: ".scrimBottom { background-image: none; background-color: #00000080; }" }, 2],
];

for (const [name, edit, scrims] of accepted) {
  test(`KILN-22 bakes: ${name}`, context => {
    const kotlin = compile(context, edit);
    assert.equal(baked(kotlin), scrims, kotlin);
    assert.equal(count(kotlin, "KilnPictureImage("), 2);
  });
}

/** Every refusal on its own: the scrim in question stays an ordinary element. */
const refused: [string, Parameters<typeof compile>[1], number][] = [
  ["a transition on a scrim", { css: ".scrimLeft { transition: opacity 100ms linear; }" }, 0],
  ["an animation on a scrim", {
    css: "@keyframes blink { from { opacity: 0; } to { opacity: 1; } } .scrimLeft { animation: blink 1s; }",
  }, 0],
  ["opacity below one", { css: ".scrimLeft { opacity: 0.5; }" }, 0],
  ["a handler", { tsx: [[between, "      <Button class={styles.scrimLeft} onClick={() => {}} />\n"],
    ["Box, Image", "Box, Button, Image"]] }, 0],
  ["a condition", { tsx: [[between, "      <Show when={props.current.length > 0}><Box class={styles.scrimLeft} /></Show>\n"]] }, 0],
  ["a signal in the class", { tsx: [[between,
    "      <Box class={[styles.scrimLeft, { [styles.wide]: props.current.length > 0 }]} />\n"]],
    css: ".wide { width: 70px; }" }, 0],
  ["children", { tsx: [[between, "      <Box class={styles.scrimLeft}><Box /></Box>\n"]] }, 0],
  ["reaching beyond the picture", { css: ".scrimLeft { width: 97px; }" }, 0],
  ["a size from the parent", { css: ".scrimLeft { width: 50%; }" }, 0],
  ["an element between", { tsx: [[between, "      <Box class={styles.other} />\n" + between]],
    css: ".other { position: absolute; left: 0; top: 0; width: 4px; height: 4px; }" }, 0],
  ["rounded corners of the scrim", { css: ".scrimLeft { border-radius: 4px; }" }, 0],
  ["rounded corners of the wrapper", { css: ".hero { border-radius: 4px; }" }, 0],
  ["rounded corners of the container", { css: ".root { border-radius: 4px; }" }, 0],
  ["a border", { css: ".scrimLeft { border: 1px solid #ffffff; }" }, 0],
  ["a z-index", { css: ".scrimLeft { z-index: 1; }" }, 0],
  ["a transform", { css: ".scrimLeft { transform: translate(1px, 0); }" }, 0],
  ["a radial gradient", { css: ".scrimLeft { background-image: radial-gradient(#000000, #ffffff00); }" }, 0],
  ["a slanted gradient", { css: ".scrimLeft { background-image: linear-gradient(45deg, #000000, #ffffff00); }" }, 0],
  ["a picture which does not cover", { css: ".current { object-fit: contain; }" }, 0],
  ["a picture of another size", { css: ".current { width: 90px; }" }, 0],
  ["a picture which changes size", { css: ".current { transition: width 100ms linear; }" }, 0],
  ["a rounded picture", { css: ".current { border-radius: 4px; }" }, 0],
  // Only the run of scrims which directly follows the pictures is baked.
  ["the second scrim after a refused element", { css: ".scrimBottom { opacity: 0.5; }" }, 1],
];

for (const [name, edit, scrims] of refused) {
  test(`KILN-22 refuses: ${name}`, context => {
    const kotlin = compile(context, edit);
    assert.equal(baked(kotlin), scrims, kotlin);
  });
}

test("KILN-22: different values by @media are chosen at run time", context => {
  const kotlin = compile(context, { css: "@media (min-width: 600px) { .scrimLeft { width: 70px; } }" });
  assert.equal(baked(kotlin), 2);
  assert.match(kotlin, /scrims = \(if \(.+\) listOf\(.*width = 70\.0.*else listOf\(.*width = 61\.0/);
});

test("KILN-22: an opaque solid box covers the pictures below", context => {
  const kotlin = compile(context, {
    tsx: [["      </Box>\n      <Box class={styles.scrimLeft}", "        <Box class={styles.lid} />\n      </Box>\n      <Box class={styles.scrimLeft}"]],
    css: ".lid { position: absolute; left: 0; top: 0; width: 96px; height: 36px; background-color: #000000; }",
  });
  assert.match(kotlin, /KilnPaintSolid\(__kiln_pg_\d+, layer = 2\)/);
});

test("KILN_PAINT selects the parts", context => {
  const parts = (mode: string) => {
    const kotlin = compile(context, { mode });
    return [kotlin.includes("rememberKilnPaintGroup("), kotlin.includes("cull = true"), baked(kotlin) > 0,
      kotlin.includes(".kilnCoveredFill(")];
  };
  assert.deepEqual(parts("none"), [false, false, false, false]);
  assert.deepEqual(parts("cull"), [true, true, false, true]);
  assert.deepEqual(parts("bake"), [true, false, true, false]);
  assert.deepEqual(parts("all"), [true, true, true, true]);
  assert.throws(() => compile(context, { mode: "some" }), /KILN_PAINT must be/);
});

// A blend mode would break the linearity which baking relies on; the dialect does not have it at all.
test("KILN-22: mix-blend-mode does not compile", context => {
  assert.throws(() => compile(context, { css: ".scrimLeft { mix-blend-mode: multiply; }" }), /KCSS0001/);
});
