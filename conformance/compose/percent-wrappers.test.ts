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
  ["in a row with flex", false, "flex: 1", "display: flex; width: 100%"],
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
