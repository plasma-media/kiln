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
      'export function Home() { return <><button class={styles.block}><div /></button>' +
      '<button class={styles.block}><div class={styles.absolute} /></button>' +
      '<button class={styles.block}><div class={styles.hidden} /></button></>; }\n');
    writeFileSync(resolve(copy, "src/screens/Home.module.css"),
      ".block { display: block; position: relative; }\n.absolute { position: absolute; }\n.hidden { display: none; }\n");
    const blockErrors = analyze(resolve(copy, "kiln.config.json")).diagnostics;
    assert.equal(blockErrors.length, 1);
    assert.equal(blockErrors[0].code, "KCSS0002");
    assert.equal(blockErrors[0].file, "screens/Home.module.css");
    assert.equal(blockErrors[0].line, 1);
    writeFileSync(resolve(copy, "src/screens/Home.tsx"),
      'import styles from "./Home.module.css";\n' +
      'export function Home() { return <button class={styles.block}><div class={styles.absolute} />' +
      '<div class={styles.hidden} /></button>; }\n');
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
      'export function Home() { return <div class={styles.staticBox}><div class={styles.abs} /></div>; }\n');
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
    writeFileSync(file, '\ufeff// кириллица 😀\r\nimport x from "./missing.module.css";\r\nexport function Home() { return <div />; }\r\n');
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
      '\ufeff// BOM\r\nexport function Home() { const text = "Ё😀"; const invalid: string = 123; return <div />; }\r\n');
    const diagnostic = analyze(resolve(copy, "kiln.config.json")).diagnostics.find(d => d.code === "KFR0001");
    assert.ok(diagnostic);
    assert.equal(diagnostic.line, 2);
    assert.equal(diagnostic.column, 52);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

