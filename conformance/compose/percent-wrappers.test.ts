// KILN-76: which percentages make a box measure itself (`BoxWithConstraints`, a subcomposition), seen
// from the generator; that the Kotlin lays out as Chromium does is CompiledPercentTest.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "@plasma-media/kiln/cli";
import { writePercentProject } from "../scripts/percent-project.mjs";

function compile(source: string, css: string): string {
  const directory = mkdtempSync(join(tmpdir(), "kiln-percent-"));
  try {
    writePercentProject(directory);
    const src = join(directory, "src");
    rmSync(src, { recursive: true });
    mkdirSync(src);
    writeFileSync(join(src, "probe.module.css"), css);
    writeFileSync(join(src, "Probe.tsx"), `import s from "./probe.module.css";\n${source}`);
    const out = join(directory, "out");
    const result = build({ config: join(directory, "kiln.config.json"), target: "compose", out });
    assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
    return readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".kt"))
      .map(file => readFileSync(join(out, file), "utf8")).join("\n");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const wrappers = (kotlin: string) => kotlin.split("BoxWithConstraints(").length - 1;

/** A size measured and never read is a composition paid for nothing. */
function measuredAreRead(kotlin: string) {
  const blocks = [...kotlin.matchAll(/val __kiln_bwcW_(\d+) = .*\n\s*val (__kiln_bwcH_\d+) = .*/g)];
  for (const [, number, height] of blocks) {
    const read = [`__kiln_bwcW_${number}`, height].some(name => kotlin.split(new RegExp(`${name}\\b`)).length > 2);
    assert.ok(read, `__kiln_bwcW_${number} and ${height} are measured and not read`);
  }
}

/** A box of the class `.box` in `.parent`, with one child of the class `.child`. */
const probe = (parent: string, child: string) => compile(
  `export function Probe() {\n  return <div class={s.parent}><div class={s.box}><div class={s.child} /></div></div>;\n}\n`,
  `.parent { display: flex; flex-direction: column; ${parent} }\n.box { display: flex; flex-direction: column; }\n` +
    `.child { ${child}; }\n`);

const WIDTHS = ["width: 0%", "width: 100%", "width: 150%", "min-width: 50%", "max-width: 50%", "padding: 10%",
  "width: calc(100% - 4px)", "flex-basis: 50%", "position: relative; left: 10%"];
const HEIGHTS = ["height: 50%", "min-height: 50%", "max-height: 50%", "position: relative; top: 10%"];

test("a percentage of a declared size measures nothing", () => {
  for (const child of [...WIDTHS, ...HEIGHTS]) {
    const kotlin = probe("width: 112px; height: 90px", child);
    // The box is stretched across its parent: its width is a number, its height only the layout knows.
    // `flex-basis` in a column is of the height.
    assert.equal(wrappers(kotlin), /height|top|flex-basis/.test(child) ? 1 : 0, child);
    measuredAreRead(kotlin);
  }
});

test("a percentage of a width measures nothing where only the height is unknown", () => {
  for (const child of WIDTHS.filter(child => !child.startsWith("flex-basis"))) {
    assert.equal(wrappers(probe("width: 112px", child)), 0, child);
  }
});

test("a percentage of a height which only the layout knows is measured", () => {
  for (const child of HEIGHTS) {
    const kotlin = probe("width: 112px", child);
    assert.equal(wrappers(kotlin), 1, child);
    measuredAreRead(kotlin);
  }
});

test("a height asked for further down, through boxes which take it from the parent, is measured", () => {
  const css = ".row { display: flex; width: 300px; }\n.box { display: flex; width: 112px; }\n" +
    ".middle { display: flex; width: 100%; }\n.leaf { width: 100%; height: 50%; }\n.own { height: 20px; }\n";
  const source = (middle: string) => `export function Probe() {\n  return <div class={s.row}><div class={s.box}>` +
    `<div class={${middle}}><div class={s.leaf} /></div></div></div>;\n}\n`;
  assert.ok(wrappers(compile(source("s.middle"), css)) > 0);
  // With a height of its own the box in the middle is what the percentage is of.
  assert.equal(wrappers(compile(source("[s.middle, s.own]"), css)), 0);
});

test("the cards of the report: none for known widths, one for a card which is fluid by a class", () => {
  const directory = mkdtempSync(join(tmpdir(), "kiln-percent-"));
  try {
    writePercentProject(directory);
    const out = join(directory, "out");
    build({ config: join(directory, "kiln.config.json"), target: "compose", out });
    const cards = readdirSync(out, { recursive: true, encoding: "utf8" })
      .filter(file => file.includes("Cards") && file.endsWith(".kt")).map(file => readFileSync(join(out, file), "utf8")).join("\n");
    const bodies = new Map(cards.split(/^(?=internal fun |fun )/m)
      .map(body => [body.match(/fun (\w+)\(/)?.[1], wrappers(body)]));
    assert.equal(bodies.get("Ui_Fixed"), 0);
    assert.equal(bodies.get("Ui_Percent"), 0);
    assert.equal(bodies.get("Ui_Conditional"), 1);
    // A row of a list: its item and its header measure nothing, the root of its component once.
    const rows = readdirSync(out, { recursive: true, encoding: "utf8" })
      .filter(file => file.endsWith("Screen_Rows.kt")).map(file => readFileSync(join(out, file), "utf8")).join("\n");
    const row = new Map(rows.split(/^(?=internal fun |fun )/m).map(body => [body.match(/fun (\w+)\(/)?.[1], wrappers(body)]));
    assert.equal(row.get("Ui_Shelf"), 1);
    assert.equal(row.get("Ui_Rows"), 0);
    // What stopped being a `BoxWithConstraints` still recomposes on its own.
    assert.match(cards, /KilnScope \{ Box\(/);
    // In every screen of the matrix, whatever is measured is read.
    for (const file of readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".kt"))) {
      measuredAreRead(readFileSync(join(out, file), "utf8"));
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

// The width of a vertical list is handed to its items only where it is surely the final one.
const listWidths: [string, boolean, string, string?][] = [
  ["the whole width", true, "width: 100%"],
  ["stretched", true, ""],
  ["a smaller share with a zero minimum", true, "width: 50%; min-width: 0"],
  ["a maximum", false, "width: 100%; max-width: 200px"],
  ["a minimum", false, "width: 100%; min-width: 200px"],
  ["wider than its parent", false, "width: 150%"],
  ["a length which may not fit", false, "width: 300px"],
  ["a margin beside its width", false, "width: 100%; margin-left: 20px"],
  ["a transition", false, "width: 100%; transition: width 100ms linear"],
  ["in a row with flex", false, "flex: 1", "flex-direction: row; width: 100%"],
  ["in a box which grows in a row", false, "width: 100%", "row:flex: 1; width: 100px"],
  ["in a box which shrinks in a row", false, "width: 100%", "row:width: 100%"],
  ["in a box with a maximum", false, "width: 100%", "max-width: 200px"],
];

for (const [name, handed, list, around = ""] of listWidths) {
  test(`a list ${name}: its items ${handed ? "are told" : "measure"} its width`, () => {
    const nested = around.startsWith("row:");
    const box = nested ? around.slice(4) : around;
    const kotlin = compile(
      `import { VirtualList } from "@plasma-media/kiln";\nexport function Probe() {\n  return <div class={s.root}><div class={s.fill}>` +
        `${nested ? "<div class={s.row}>" : ""}<div class={s.around}><VirtualList class={s.list} items={["x"]} keyed={(item: string) => item}>` +
        `{item => <div id={item()} class={s.entry}><div class={s.half} /></div>}</VirtualList></div>${nested ? "</div>" : ""}</div></div>;\n}\n`,
      `.root { display: flex; flex-direction: column; }\n.fill { display: flex; flex-direction: column; width: 100%; }\n` +
        `.row { display: flex; width: 100%; }\n.around { display: flex; flex-direction: column; ${box} }\n` +
        `.list { height: 100px; ${list} }\n.entry { display: flex; flex-direction: column; }\n.half { width: 50%; height: 10px; }\n`);
    // One for the root, whose width its caller alone knows; one for the item which has to ask.
    assert.equal(wrappers(kotlin), handed ? 1 : 2);
  });
}

// KILN-77: of `flex-basis: 0%` only whether the size is definite is used, which `KilnFlex` knows.
const zero = (item: string, container = "", parent = "") => compile(
  `export function Probe() {\n  return <div class={s.parent}><div class={s.box}>` +
    `<div class={s.item}><div class={s.mark} /></div><div class={s.mark} /></div></div>;\n}\n`,
  `.parent { display: flex; flex-direction: column; ${parent} }\n.box { display: flex; ${container} }\n` +
    `.item { display: flex; flex-direction: column; ${item}; }\n.mark { width: 10px; height: 10px; }\n`);

for (const item of ["flex: 1", "flex: 2", "flex: 1 0 0%", "flex: 0 0 0%", "flex-basis: 0%; width: 40px"]) {
  for (const container of ["", "flex-direction: column", "display: inline-flex", "padding: 4px; column-gap: 8px"]) {
    test(`${item} beside a sibling measures nothing (${container || "a row"})`, () => {
      const kotlin = zero(item, container);
      // An item which cannot flex leaves a column a stock `Column`, which has no one to ask but the box.
      const stock = container === "flex-direction: column" && /0 0 0%|flex-basis/.test(item);
      assert.equal(wrappers(kotlin), stock ? 1 : 0);
      // Where the container is a `KilnFlex`, it decides, and its parents are told what they were.
      if (kotlin.includes("basisIfDefinite")) {
        assert.match(kotlin, /basisIfDefinite = true/);
        assert.match(kotlin, /KilnScope \{ Box\(.*kilnSubcomposed\(\)/);
        assert.doesNotMatch(kotlin, /\.(width|height)\(\(\(0\.0\)/);
      }
    });
  }
}

test("a row with a zero basis beside a sibling is left to the KilnFlex", () => {
  assert.match(zero("flex: 1"), /basisIfDefinite = true/);
  assert.match(zero("flex: 1", "flex-direction: column"), /basisIfDefinite = true/);
});

test("another percentage of an unknown width goes on being measured", () => {
  for (const item of ["flex: 1 0 50%", "flex: 1 0 calc(0% + 10px)"]) assert.equal(wrappers(zero(item)), 1, item);
});

test("a zero basis of a size declared at build time is the number", () => {
  const kotlin = zero("flex: 1", "width: 100px");
  assert.equal(wrappers(kotlin), 0);
  assert.doesNotMatch(kotlin, /basisIfDefinite/);
});

// The `KilnFlex` of a scroll has no bound along it, which the box around it has.
test("a zero basis in a scroll is measured as before", () => {
  const kotlin = compile(
    `export function Probe() {\n  return <div class={s.parent}><div class={s.box}>` +
      `<div class={s.item} /><div class={s.mark} /></div></div>;\n}\n`,
    ".parent { display: flex; flex-direction: column; }\n.box { display: flex; flex-direction: column; height: 50%; overflow-y: auto; }\n" +
      ".item { flex: 1; }\n.mark { width: 10px; height: 10px; }\n");
  assert.equal(wrappers(kotlin), 1);
  assert.doesNotMatch(kotlin, /basisIfDefinite/);
});

test("a zero basis under a child below the flow is measured as before", () => {
  const kotlin = compile(
    `export function Probe() {\n  return <div class={s.parent}><div class={s.box}>` +
      `<div class={s.item} /><div class={s.mark} /><div class={s.under} /></div></div>;\n}\n`,
    ".parent { display: flex; flex-direction: column; }\n.box { display: flex; position: relative; }\n" +
      ".item { flex: 1; }\n.mark { width: 10px; height: 10px; }\n" +
      ".under { position: absolute; z-index: -1; left: 0; top: 0; width: 5px; height: 5px; }\n");
  assert.equal(wrappers(kotlin), 1);
  assert.doesNotMatch(kotlin, /basisIfDefinite/);
});
