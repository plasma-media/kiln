import assert from "node:assert/strict";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { checkTarget, collectUsage, type TargetInput } from "../../core/target/index.ts";
import { compose } from "../../targets/compose/index.ts";
import { dom } from "../../targets/web/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");
const interRegular = join(import.meta.dirname, "../../targets/compose/runtime/ui/src/main/assets/inter/inter_regular.ttf");
const interBold = join(import.meta.dirname, "../../targets/compose/runtime/ui/src/main/assets/inter/inter_bold.ttf");

function setup(context: TestContext, files: Record<string, string>, fonts: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "kiln-font-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) {
    rmSync(join(root, "src/screens", file), { recursive: true });
  }
  for (const [rel, srcPath] of Object.entries(fonts)) {
    const dest = join(root, "src/screens", rel);
    mkdirSync(join(dest, ".."), { recursive: true });
    copyFileSync(srcPath, dest);
  }
  for (const [rel, content] of Object.entries(files)) {
    const dest = join(root, "src/screens", rel);
    mkdirSync(join(dest, ".."), { recursive: true });
    writeFileSync(dest, content);
  }
  const configPath = join(root, "kiln.config.json");
  const result = analyze(configPath);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources, ...(result.fontAssets ? { fontAssets: result.fontAssets } : {}),
  };
  return { root, result, input };
}

test("@font-face works across modules, emits only used fonts on both targets, and supports shorthand + inheritance", context => {
  const { result, input } = setup(context, {
    "Fonts.module.css": [
      '@font-face { font-family: "Golos"; src: url("./fonts/golos-regular.ttf") format("truetype"); font-weight: 400; font-style: normal; font-display: swap; }',
      '@font-face { font-family: "Golos"; src: url("./fonts/golos-bold.ttf") format("truetype"); font-weight: bold; font-style: normal; }',
      '@font-face { font-family: "UnusedFont"; src: url("./fonts/unused.ttf"); font-weight: 400; }',
      ".anchor { display: flex; }",
      "",
    ].join("\n"),
    "Title.module.css": [
      '.wrap { font-family: "Golos", sans-serif; }',
      '.heading { font: 700 24px "Golos", sans-serif; }',
      ".field { width: 200px; }",
      "",
    ].join("\n"),
    "Title.tsx": [
      'import fonts from "./Fonts.module.css";',
      'import styles from "./Title.module.css";',
      "export function Title(props: { text: string }) {",
      "  return <div class={[fonts.anchor, styles.wrap]}>",
      "    <h1 class={styles.heading}>{props.text}</h1>",
      "    <span>{props.text}</span>",
      "    <input class={styles.field} value={props.text} placeholder={props.text} />",
      "  </div>;",
      "}",
      "",
    ].join("\n"),
  }, {
    "fonts/golos-regular.ttf": interRegular,
    "fonts/golos-bold.ttf": interBold,
    "fonts/unused.ttf": interRegular,
  });

  const errors = [
    ...result.diagnostics.filter(d => d.level === "error"),
    ...checkTarget(compose, input),
    ...checkTarget(dom, input),
  ];
  assert.deepEqual(errors, []);

  const usage = collectUsage(input);
  assert.ok(usage.capabilities.has("fontFace" as never), "usage records fontFace");

  const composeOut = compose.emit(input);
  const composeFontAssets = [...composeOut.keys()].filter(k => k.startsWith("assets/kiln-fonts/"));
  assert.equal(composeFontAssets.length, 2, `expected 2 used font assets (no unused), got ${JSON.stringify(composeFontAssets)}`);
  const kt = [...composeOut.entries()].find(([k]) => k.endsWith("Screen_Title.kt"))?.[1];
  assert.ok(typeof kt === "string" && kt.includes("Golos"), "Compose screen references Golos font family");

  const domOut = dom.emit(input);
  const domFontAssets = [...domOut.keys()].filter(k => k.startsWith("fonts/"));
  assert.equal(domFontAssets.length, 2, `expected 2 used web font assets, got ${JSON.stringify(domFontAssets)}`);
  const css = domOut.get("styles.css");
  assert.ok(typeof css === "string" && css.includes("@font-face") && css.includes('"Golos"') && css.includes("font-display: swap;"));
  assert.ok(!css.includes("UnusedFont"), "unused font must not be emitted in styles.css");
});

test("@font-face rejects undeclared family, woff2, missing file, external URL, local(), weight range, unicode-range, and conflicts", context => {
  const cases: { name: string; css: string; expectedCode: string }[] = [
    { name: "undeclared family", css: '.a { font-family: "NoSuchFont", sans-serif; }\n', expectedCode: "KCSS0002" },
    { name: "woff2 format", css: '@font-face { font-family: "G"; src: url("./fonts/a.woff2") format("woff2"); }\n.a { font-family: "G"; }\n', expectedCode: "KCSS0002" },
    { name: "missing file", css: '@font-face { font-family: "G"; src: url("./fonts/missing.ttf"); }\n.a { font-family: "G"; }\n', expectedCode: "KCSS0002" },
    { name: "external URL", css: '@font-face { font-family: "G"; src: url("https://example.com/a.ttf"); }\n.a { font-family: "G"; }\n', expectedCode: "KCSS0002" },
    { name: "local()", css: '@font-face { font-family: "G"; src: local("Arial"); }\n.a { font-family: "G"; }\n', expectedCode: "KCSS0002" },
    { name: "weight range", css: '@font-face { font-family: "G"; src: url("./fonts/ok.ttf"); font-weight: 100 900; }\n.a { font-family: "G"; }\n', expectedCode: "KCSS0002" },
    { name: "unicode-range", css: '@font-face { font-family: "G"; src: url("./fonts/ok.ttf"); unicode-range: U+0000-00FF; }\n.a { font-family: "G"; }\n', expectedCode: "KCSS0001" },
    {
      name: "conflicting duplicate face",
      css: '@font-face { font-family: "G"; src: url("./fonts/ok.ttf"); font-weight: 400; }\n@font-face { font-family: "G"; src: url("./fonts/other.ttf"); font-weight: 400; }\n.a { font-family: "G"; }\n',
      expectedCode: "KCSS0002",
    },
    { name: "@font-face inside @media", css: '@media (min-width: 800px) { @font-face { font-family: "G"; src: url("./fonts/ok.ttf"); } }\n.a { color: #fff; }\n', expectedCode: "KCSS0007" },
  ];
  for (const item of cases) {
    const { result } = setup(context, {
      "A.module.css": item.css,
      "A.tsx": 'import s from "./A.module.css"; export function A() { return <div class={s.a} />; }\n',
    }, {
      "fonts/ok.ttf": interRegular,
      "fonts/other.ttf": interBold,
      "fonts/a.woff2": interRegular,
    });
    const errors = result.diagnostics.filter(d => d.level === "error");
    assert.ok(errors.some(d => d.code === item.expectedCode), `${item.name}: expected ${item.expectedCode}, got ${JSON.stringify(errors)}`);
  }
});
