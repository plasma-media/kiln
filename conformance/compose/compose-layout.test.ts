import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "@plasma-media/kiln/cli";
import { pickStockContainer, type ParentLayoutContext } from "@plasma-media/kiln-target-compose/emit/styles/layout";
import { resolveDeclarations } from "@plasma-media/kiln-target-compose/emit/styles/styles";

const basicFixture = new URL("../../fixtures/basic/", import.meta.url);
const kilnHomeConfig = new URL("../../bench/ui-proto/kiln-home/kiln.config.json", import.meta.url).pathname;

function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-compose-layout-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const inputs = join(root, "inputs");
  cpSync(basicFixture, inputs, { recursive: true });
  return {
    inputs,
    config: join(inputs, "ui.kiln.config.json"),
    out: join(root, "out"),
  };
}

const rootParent: ParentLayoutContext = {
  kind: "root",
  isRow: true,
  wraps: false,
  alignItems: "start",
  justifyContent: "start",
  basisWExpr: null,
  basisHExpr: null,
  staticW: null,
  staticH: null,
  openW: false,
  openH: true,
  definiteCross: false,
  parentBorder: [0, 0, 0, 0],
  parentPad: [0, 0, 0, 0],
  singleFlexMax: false,
};

test("symbolic Rule A/B/C picks KilnFlex for auto-width Row in bounded parent with two long texts", () => {
  const rowStyle = resolveDeclarations({ display: "flex", "flex-direction": "row", "align-items": "start", "column-gap": "12px" }, "Box");
  const textStyle = resolveDeclarations({ display: "block" }, "Text"); // default flex-shrink: 1
  const decision = pickStockContainer(
    [rowStyle],
    rootParent,
    [
      { id: "a", isText: true, isEmptyLeaf: false, isDynamicCount: false, variants: [textStyle] },
      { id: "b", isText: true, isEmptyLeaf: false, isDynamicCount: false, variants: [textStyle] },
    ],
    false,
    false,
  );
  assert.equal(decision.kind, "flex");
  assert.equal(decision.reason, "bounded-unknown-may-shrink");
});

test("symbolic Rule A/B/C picks Column for auto-height unbounded Column with no growing children", () => {
  const colStyle = resolveDeclarations({ display: "flex", "flex-direction": "column", "row-gap": "8px", width: "408px" }, "Box");
  const textStyle = resolveDeclarations({ display: "block" }, "Text");
  const decision = pickStockContainer(
    [colStyle],
    rootParent,
    [
      { id: "t1", isText: true, isEmptyLeaf: false, isDynamicCount: false, variants: [textStyle] },
      { id: "t2", isText: true, isEmptyLeaf: false, isDynamicCount: false, variants: [textStyle] },
    ],
    false,
    true,
  );
  assert.equal(decision.kind, "column");
  assert.equal(decision.reason, "A:unbounded-indefinite-no-grow");
});

test("symbolic Rule A/B/C emits same component cleanly under both Row and KilnFlex parents", context => {
  const { inputs, config, out } = prepare(context);
  writeFileSync(join(inputs, "src/screens/Home.module.css"), [
    ".page { display: flex; width: 320px; flex-direction: column; row-gap: 12px; }",
    ".stockRow { display: flex; width: 320px; flex-direction: row; column-gap: 8px; }",
    ".wrapRow { display: flex; width: 320px; flex-direction: row; flex-wrap: wrap; column-gap: 8px; }",
    ".chip { display: flex; width: 80px; height: 28px; flex-shrink: 0; background-color: #222233; }",
  ].join("\n"));
  writeFileSync(join(inputs, "src/screens/Home.tsx"), [
    '',
    'import styles from "./Home.module.css";',
    "function Chip(props: { text: string }) {",
    "  return <div class={styles.chip}><span>{props.text}</span></div>;",
    "}",
    "export function Home(props: { label: string }) {",
    "  return (",
    "    <div class={styles.page}>",
    "      <div class={styles.stockRow}><Chip text={props.label} /><Chip text={props.label} /></div>",
    "      <div class={styles.wrapRow}><Chip text={props.label} /><Chip text={props.label} /></div>",
    "    </div>",
    "  );",
    "}",
  ].join("\n"));
  const res = build({ config, target: "compose", out });
  assert.deepEqual(res.diagnostics, []);
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  // KILN-17: `Ui_Chip` takes `text` as a read function, and the caller passes the expression
  // inside `{ … }` instead of reading it in its own scope.
  assert.match(kt, /internal fun Ui_Chip\(u_text: \(\) -> String, modifier: Modifier = Modifier\)/);
  assert.match(kt, /Ui_Chip\([\s\S]*text = \{ __kiln_prop_label\(\) \}/);
  assert.match(kt, /Row\(/);
  assert.match(kt, /KilnFlex\(/);
  // A KilnFlex caller passes the item data in Chip's modifier.
  assert.match(kt, /Ui_Chip\([\s\S]*modifier = Modifier\.kilnFlexItem\(/);
  assert.doesNotMatch(kt, /LayoutNode|KilnLayout|KilnUiRule|kilnUiNode|FlexLayout|SubcomposeLayout|KilnShadowCache|FlexBox/);
});

test("KILN-17-4: -webkit-line-clamp text emits maxLines with TextOverflow.Ellipsis", context => {
  const { inputs, config, out } = prepare(context);
  writeFileSync(join(inputs, "src/screens/Home.module.css"), [
    ".page { display: flex; width: 320px; flex-direction: column; }",
    ".clamped { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }",
  ].join("\n"));
  writeFileSync(join(inputs, "src/screens/Home.tsx"), [
    '',
    'import styles from "./Home.module.css";',
    "export function Home(props: { label: string }) {",
    "  return <div class={styles.page}><span class={styles.clamped}>{props.label}</span></div>;",
    "}",
  ].join("\n"));
  const res = build({ config, target: "compose", out });
  assert.deepEqual(res.diagnostics, []);
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.match(kt, /maxLines = 3/);
  assert.match(kt, /TextOverflow\.Ellipsis/);

  // Plain `overflow: hidden` stays clipped without ellipsis.
  writeFileSync(join(inputs, "src/screens/Home.module.css"), [
    ".page { display: flex; width: 320px; flex-direction: column; }",
    ".clamped { overflow: hidden; }",
  ].join("\n"));
  const res2 = build({ config, target: "compose", out: join(inputs, "out-plain") });
  assert.deepEqual(res2.diagnostics, []);
  const kt2 = readFileSync(join(inputs, "out-plain/compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.match(kt2, /TextOverflow\.Clip/);
  assert.doesNotMatch(kt2, /TextOverflow\.Ellipsis/);
  assert.doesNotMatch(kt2, /maxLines = /);
});

test("generated TV Home contains zero legacy interpreter symbols and stock containers on the hot path", context => {
  const out = mkdtempSync(join(tmpdir(), "kiln-home-check-"));
  context.after(() => rmSync(out, { force: true, recursive: true }));
  const res = build({ config: kilnHomeConfig, target: "compose", out });
  assert.deepEqual(res.diagnostics.filter(d => d.level === "error"), []);
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.doesNotMatch(kt, /LayoutNode|KilnLayout|KilnUiRule|kilnUiNode|FlexLayout|SubcomposeLayout|KilnShadowCache|FlexBox/);
  // PosterCard uses Box + direct stock dropShadow before clip
  assert.match(kt, /internal fun Ui_PosterCard\(/);
  assert.match(kt, /\.dropShadow\([\s\S]*\.clip\(/);
  // RailItem inside the Rail KilnFlex is a stock Row.
  assert.match(kt, /Row\(modifier = Modifier\.kilnFlexItem\(/);
});
