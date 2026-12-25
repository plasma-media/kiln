import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { checkTarget, collectUsage, type TargetInput } from "../../core/target/index.ts";
import { compose } from "../../targets/compose/index.ts";
import { dom } from "../../targets/web/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");

function setup(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-style-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) {
    rmSync(join(root, "src/screens", file), { recursive: true });
  }
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(root, "src/screens", rel), content);
  }
  const configPath = join(root, "kiln.config.json");
  const result = analyze(configPath);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources,
  };
  return { result, input };
}

test("inline style accepts width and height with % / px templates and literals", context => {
  const { result, input } = setup(context, {
    "Bar.module.css": `.track { width: 200px; height: 20px; }\n.bar { width: 40px; height: 10px; min-width: 10px; max-width: 180px; }\n`,
    "Bar.tsx": [
      'import { createSignal } from "@plasma-media/kiln";',
      'import styles from "./Bar.module.css";',
      "export function Bar() {",
      "  const [progress, setProgress] = createSignal(50);",
      "  const [h, setH] = createSignal(16);",
      "  return <div class={styles.track}>",
      "    <div class={styles.bar} style={{ width: `${progress()}%`, height: `${h()}px` }} />",
      '    <div class={styles.bar} style={{ width: "25%", height: "12px" }} />',
      "  </div>;",
      "}",
      "",
    ].join("\n"),
  });
  const errors = result.diagnostics.filter(d => d.level === "error");
  assert.deepEqual(errors, []);
  assert.deepEqual(checkTarget(compose, input), []);
  assert.deepEqual(checkTarget(dom, input), []);

  const usage = collectUsage(input);
  assert.ok(usage.capabilities.has("inlineStyle" as never), "usage records inlineStyle");

  const composeOut = compose.emit(input);
  const kt = String([...composeOut.entries()].find(([k]) => k.endsWith("Screen_Bar.kt"))?.[1] ?? "");
  assert.match(kt, /kilnDynamicSize/);

  const domOut = dom.emit(input);
  const tsx = String([...domOut.entries()].find(([k]) => k.endsWith("Bar.tsx"))?.[1] ?? "");
  assert.match(tsx, /style=\{\{/);
});

test("inline style rejects non-object, unsupported keys, unsupported units, and non-numeric templates with CSS hint", context => {
  const cases: { name: string; tsx: string }[] = [
    { name: "string style", tsx: 'export function A() { return <div style="width: 50%" />; }\n' },
    { name: "variable style", tsx: 'export function A() { const s = { width: "50%" }; return <div style={s} />; }\n' },
    { name: "unsupported key", tsx: 'export function A() { return <div style={{ color: "red" } as any} />; }\n' },
    { name: "unsupported unit em", tsx: 'export function A() { const n = 10; return <div style={{ width: `${n}em` }} />; }\n' },
    { name: "non-numeric template", tsx: 'export function A() { const s = "50"; return <div style={{ width: `${s}%` }} />; }\n' },
    { name: "invalid literal auto", tsx: 'export function A() { return <div style={{ width: "auto" }} />; }\n' },
    { name: "negative literal", tsx: 'export function A() { return <div style={{ height: "-5px" }} />; }\n' },
    { name: "NaN literal", tsx: 'export function A() { return <div style={{ width: "NaN%" }} />; }\n' },
    { name: "Infinity literal", tsx: 'export function A() { return <div style={{ width: "Infinitypx" }} />; }\n' },
    { name: "spread in style", tsx: 'export function A() { const o = { width: "50%" }; return <div style={{ ...o }} />; }\n' },
  ];
  for (const item of cases) {
    const { result } = setup(context, { "A.tsx": item.tsx });
    const k127 = result.diagnostics.filter(d => d.code === "K127");
    assert.ok(k127.length > 0, `${item.name}: expected K127, got ${JSON.stringify(result.diagnostics)}`);
    assert.match(k127[0].message, /CSS/i, `${item.name}: expected CSS hint in '${k127[0].message}'`);
  }
});

test("transition: width on element with inline style.width fails with KCSS0008", context => {
  const { result, input } = setup(context, {
    "Trans.module.css": ".bar { width: 40px; transition: width 200ms ease; }\n",
    "Trans.tsx": [
      'import { createSignal } from "@plasma-media/kiln";',
      'import styles from "./Trans.module.css";',
      "export function Trans() {",
      "  const [p] = createSignal(50);",
      "  return <div class={styles.bar} style={{ width: `${p()}%` }} />;",
      "}",
      "",
    ].join("\n"),
  });
  const errors = [
    ...result.diagnostics.filter(d => d.level === "error"),
    ...checkTarget(compose, input),
    ...checkTarget(dom, input),
  ];
  assert.ok(errors.some(d => d.code === "KCSS0008"), `expected KCSS0008, got ${JSON.stringify(errors)}`);
});
