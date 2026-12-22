import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import registry from "../../../spec/diagnostics.json" with { type: "json" };
import { analyze } from "../../parse/index.ts";

const fixtures = resolve(import.meta.dirname, "../../../fixtures");

test("diagnoses a statically known in-flow child in an isolated block", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-block-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.tsx"),
      'import styles from "./Home.module.css";\n' +
      'export function Home() { return <><Box class={styles.block}><Box /></Box>' +
      '<Box class={styles.block}><Box class={styles.absolute} /></Box>' +
      '<Box class={styles.block}><Box class={styles.hidden} /></Box></>; }\n');
    writeFileSync(resolve(copy, "src/screens/Home.module.css"),
      ".block { display: block; position: relative; }\n.absolute { position: absolute; }\n.hidden { display: none; }\n");
    const blockErrors = analyze(resolve(copy, "kiln.config.json")).diagnostics;
    assert.equal(blockErrors.length, 1);
    assert.equal(blockErrors[0].code, "KCSS0002");
    assert.equal(blockErrors[0].file, "screens/Home.module.css");
    assert.equal(blockErrors[0].line, 1);
    writeFileSync(resolve(copy, "src/screens/Home.tsx"),
      'import styles from "./Home.module.css";\n' +
      'export function Home() { return <Box class={styles.block}><Box class={styles.absolute} />' +
      '<Box class={styles.hidden} /></Box>; }\n');
    assert.deepEqual(analyze(resolve(copy, "kiln.config.json")).diagnostics, []);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("diagnoses position: absolute inside a static direct parent", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-abs-parent-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.tsx"),
      'import styles from "./Home.module.css";\n' +
      'export function Home() { return <Box class={styles.staticBox}><Box class={styles.abs} /></Box>; }\n');
    writeFileSync(resolve(copy, "src/screens/Home.module.css"),
      ".staticBox { width: 100px; }\n.abs { position: absolute; left: 0; top: 0; }\n");
    const errors = analyze(resolve(copy, "kiln.config.json")).diagnostics;
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, "KCSS0002");
    assert.match(errors[0].message, /position: relative or position: absolute/);

    writeFileSync(resolve(copy, "src/screens/Home.module.css"),
      ".staticBox { position: relative; width: 100px; }\n.abs { position: absolute; left: 0; top: 0; }\n");
    assert.deepEqual(analyze(resolve(copy, "kiln.config.json")).diagnostics, []);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("resolves paths, re-exports and props through the checker", () => {
  const { ir, diagnostics, inputFiles } = analyze(resolve(fixtures, "basic/kiln.config.json"));
  assert.deepEqual(diagnostics, []);
  const home = ir.modules.find(module => module.file === "screens/Home.tsx")!;
  const barrel = ir.modules.find(module => module.file === "routes/types.ts")!;
  assert.deepEqual(home.imports, [{ specifier: "@model/types", file: "routes/types.ts" }]);
  assert.deepEqual(barrel.imports, [{ specifier: "../model/options", file: "model/options.ts" }]);
  assert.deepEqual(home.components[0].props, [
    { name: "count", type: "number | undefined", optional: true },
    { name: "label", type: "string", optional: false },
  ]);
  assert.deepEqual(home.cssModules, ["screens/Home.module.css"]);
  assert.ok(inputFiles.some(file => file.endsWith("/Home.module.css")));

  const [node] = home.components[0].roots;
  assert.equal(node.kind, "primitive");
  assert.equal(node.name, "Box");
  assert.equal(node.children[0].name, "Button");
  const source = readFileSync(resolve(fixtures, "basic/src/screens/Home.tsx"), "utf8");
  const attrStart = source.indexOf("class=");
  assert.equal(node.attributes[0].value, '{props.label}');
  assert.equal(node.attributes[1].span.start, attrStart);
  assert.equal(source.slice(attrStart, node.attributes[1].span.end),
    "class={[styles.root, { [styles.expanded]: Boolean(props.label) }]}");
  assert.deepEqual(node.attributes[1].cssClasses?.map(({ module, name, span }) =>
    [module, name, source.slice(span.start, span.end)]), [
    ["screens/Home.module.css", "root", "root"],
    ["screens/Home.module.css", "expanded", "expanded"],
  ]);
  assert.notEqual(attrStart, Buffer.byteLength(source.slice(0, attrStart)));
});

test("reports a registered error at a relative, one-based UTF-16 position", () => {
  const { diagnostics } = analyze(resolve(fixtures, "broken/kiln.config.json"));
  assert.equal(diagnostics.length, 1);
  const [diagnostic] = diagnostics;
  assert.equal(registry.diagnostics[diagnostic.code as keyof typeof registry.diagnostics].level, "error");
  assert.deepEqual(diagnostic, {
    code: "KFR0001", level: "error", file: "Broken.tsx", line: 1, column: 42,
    span: { file: "Broken.tsx", start: 41, end: 48 },
    message: "TS2322: Type 'number' is not assignable to type 'string'.",
  });
  const source = readFileSync(resolve(fixtures, "broken/src/Broken.tsx"), "utf8");
  assert.equal(diagnostic.column, source.indexOf("invalid") + 1);
  assert.notEqual(diagnostic.column, Array.from(source.slice(0, source.indexOf("invalid"))).length + 1);
});

test("reports missing CSS imports with one-based UTF-16 positions across CRLF and BOM", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-position-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    const file = resolve(copy, "src/screens/Home.tsx");
    writeFileSync(file, '\ufeff// кириллица 😀\r\nimport x from "./missing.module.css";\r\nexport function Home() { return <Box />; }\r\n');
    const diagnostic = analyze(resolve(copy, "kiln.config.json")).diagnostics.find(d => d.code === "KFR0004");
    assert.ok(diagnostic);
    assert.equal(diagnostic.line, 2);
    assert.equal(diagnostic.column, 15);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("reports UTF-16 columns after Cyrillic and emoji with CRLF and BOM", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-crlf-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.tsx"),
      '\ufeff// BOM\r\nexport function Home() { const text = "Ё😀"; const invalid: string = 123; return <Box />; }\r\n');
    const diagnostic = analyze(resolve(copy, "kiln.config.json")).diagnostics.find(d => d.code === "KFR0001");
    assert.ok(diagnostic);
    assert.equal(diagnostic.line, 2);
    assert.equal(diagnostic.column, 52);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("KCSS0014 diagnoses multiple growing flex items with max-width, but allows single flex:1 + max-width", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-kcss0014-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.module.css"), [
      ".row { width: 240px; }",
      ".a { flex-grow: 1; flex-basis: 40px; max-width: 60px; }",
      ".b { flex-grow: 1; flex-basis: 40px; }",
      ".singleGrow { flex: 1; max-width: 180px; }",
      ".fixed { width: 60px; flex-shrink: 0; }",
    ].join("\n"));
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home() {",
      "  return <Box class={styles.row}><Box class={styles.a} /><Box class={styles.b} /></Box>;",
      "}",
    ].join("\n"));
    const bad = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0014");
    assert.equal(bad.length, 1);
    assert.equal(bad[0].level, "error");

    // Passing example: single flex:1 with max-width next to fixed sibling
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home() {",
      "  return <Box class={styles.row}><Box class={styles.singleGrow} /><Box class={styles.fixed} /></Box>;",
      "}",
    ].join("\n"));
    const good = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0014");
    assert.deepEqual(good, []);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("KCSS0015 warns on overflow:hidden shrinkable child without zero flex-basis, but passes with flex:1", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-kcss0015-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.module.css"), [
      ".row { width: 240px; }",
      ".chip { overflow: hidden; }",
      ".flexTitle { flex: 1; overflow: hidden; }",
      ".badge { width: 64px; flex-shrink: 0; }",
    ].join("\n"));
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box, Text } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home(props: { label: string }) {",
      "  return <Box class={styles.row}><Text class={styles.chip}>{props.label}</Text><Box class={styles.badge} /></Box>;",
      "}",
    ].join("\n"));
    const warn = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0015");
    assert.equal(warn.length, 1);
    assert.equal(warn[0].level, "warning");

    // Passing example: flex: 1 (zero flex-basis)
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box, Text } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home(props: { label: string }) {",
      "  return <Box class={styles.row}><Text class={styles.flexTitle}>{props.label}</Text><Box class={styles.badge} /></Box>;",
      "}",
    ].join("\n"));
    const clean = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0015");
    assert.deepEqual(clean, []);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("KCSS0016 diagnoses nested container with flow children under baseline, but allows Text and leaf boxes/icons", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-kcss0016-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.module.css"), [
      ".row { width: 240px; align-items: baseline; }",
      ".group { width: 80px; height: 40px; }",
      ".inner { width: 30px; height: 12px; }",
      ".icon { width: 18px; height: 18px; }",
      ".title { font-size: 20px; }",
    ].join("\n"));
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box, Text } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home(props: { label: string }) {",
      "  return <Box class={styles.row}><Box class={styles.group}><Box class={styles.inner} /></Box><Text class={styles.title}>{props.label}</Text></Box>;",
      "}",
    ].join("\n"));
    const bad = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0016");
    assert.equal(bad.length, 1);
    assert.equal(bad[0].level, "error");

    // Passing example: leaf icon/box + Text under align-items: baseline
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box, Text } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home(props: { label: string }) {",
      "  return <Box class={styles.row}><Box class={styles.icon} /><Text class={styles.title}>{props.label}</Text></Box>;",
      "}",
    ].join("\n"));
    const good = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0016");
    assert.deepEqual(good, []);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("KCSS0017 diagnoses negative z-index behind parent background, but allows non-negative z-index or stacking context", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-kcss0017-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.module.css"), [
      ".root { position: relative; width: 200px; height: 100px; background-color: #14141d; }",
      ".rootScoped { position: relative; width: 200px; height: 100px; background-color: #14141d; z-index: 0; }",
      ".under { position: absolute; left: 0; top: 0; width: 40px; height: 40px; z-index: -1; }",
      ".over { position: absolute; left: 0; top: 0; width: 40px; height: 40px; z-index: 1; }",
    ].join("\n"));
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home() {",
      "  return <Box class={styles.root}><Box class={styles.under} /></Box>;",
      "}",
    ].join("\n"));
    const bad = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0017");
    assert.equal(bad.length, 1);
    assert.equal(bad[0].level, "error");

    // Passing example: non-negative z-index or parent with stacking context
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box } from "@plasma-media/kiln";',
      'import styles from "./Home.module.css";',
      "export function Home() {",
      "  return <Box class={styles.root}><Box class={styles.over} /><Box class={styles.rootScoped}><Box class={styles.under} /></Box></Box>;",
      "}",
    ].join("\n"));
    const good = analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0017");
    assert.deepEqual(good, []);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("KCSS0018 diagnoses a transition between transform lists which cannot be interpolated", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-kcss0018-"));
  try {
    cpSync(resolve(fixtures, "basic"), copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), [
      'import { Box, createSignal } from "@plasma-media/kiln";',
      'import s from "./Home.module.css";',
      "export function Home() {",
      "  const [on] = createSignal(false);",
      "  return <Box class={[s.box, { [s.on]: on() }]} />;",
      "}",
    ].join("\n"));
    const check = (css: string) => {
      writeFileSync(resolve(copy, "src/screens/Home.module.css"), `${css}\n`);
      return analyze(resolve(copy, "kiln.config.json")).diagnostics.filter(d => d.code === "KCSS0018");
    };
    const moving = ".box { width: 40px; height: 40px; transition: transform 1s }";
    const pair = (from: string, to: string) => `${moving} .box { transform: ${from} } .on { transform: ${to} }`;

    const bad = check(pair("rotate(90deg)", "translate(40px, 0)"));
    assert.equal(bad.length, 1);
    assert.equal(bad[0].level, "error");
    assert.match(bad[0].message, /rotate\(90deg\).*translate\(40px, 0\)/);
    assert.equal(check(pair("translateX(1px) scale(1)", "scale(1) translateY(1px)")).length, 1, "order");
    assert.equal(check(pair("rotate(10deg) scale(1)", "scale(2)")).length, 1, "a tail is not a start");
    assert.equal(check(`.box { width: 40px; transform: rotate(10deg); transition: transform 0s 1s } .on { transform: scale(2) }`).length, 1,
      "a delay alone");
    assert.equal(check(`${moving} .box { transform: rotate(9deg) } .box:focus { transform: scale(2) }`).length, 1, "state");
    assert.equal(check(`${moving} .box { transform: rotate(9deg) } @starting-style { .box { transform: scale(2) } }`).length, 1,
      "@starting-style");
    assert.equal(check(`${moving} .box { transform: rotate(9deg) } .box:leaving { transform: scale(2) }`).length, 1, ":leaving");
    assert.equal(check(`${moving} @media (max-width: 599px) { .box { transform: rotate(9deg) } }
      @media (min-width: 600px) { .box { transform: scale(2) } }`).length, 1, "a resize starts a transition too");

    assert.deepEqual(check(pair("scale(1)", "scale(1.1)")), []);
    assert.deepEqual(check(pair("none", "rotate(90deg)")), []);
    assert.deepEqual(check(pair("translate(1px, 0)", "translateX(2px) rotate(3deg)")), [], "a shorter start");
    assert.deepEqual(check(`.box { width: 40px; transform: rotate(90deg) } .on { transform: translate(40px, 0) }`), [],
      "no transition");
    assert.deepEqual(check(`.box { width: 40px; transform: rotate(90deg); transition: opacity 1s }
      .on { transform: translate(40px, 0) }`), [], "another property");
    assert.deepEqual(check(`${moving} .box:disabled { transform: rotate(9deg) } .on { transform: scale(2) }`), [],
      "the element is never disabled");
    assert.deepEqual(check(`${moving} .box { transform: rotate(9deg) } .on { display: none; transform: scale(2) }`), [],
      "a hidden element does not move");
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
