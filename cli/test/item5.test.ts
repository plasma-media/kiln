import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "@plasma-media/kiln-core/parse";
import { build } from "../src/index.ts";

const fixtures = resolve(import.meta.dirname, "../../fixtures");
const repoRoot = resolve(import.meta.dirname, "../..");

test("KILN-19a/5: верхние функции и константы .tsx понижаются, кросс-.tsx импорт работает", () => {
  const result = analyze(join(fixtures, "item5/kiln.config.json"));
  assert.deepEqual(result.diagnostics, []);
  const byFile = new Map((result.ui ?? []).map(view => [view.file, view]));

  const helpers = byFile.get("screens/Helpers.tsx");
  assert.ok(helpers, "Helpers.tsx должен быть разобран");
  assert.deepEqual(helpers.logic.functions.map(fn => fn.name), ["computeScore", "doubleValue"]);
  assert.deepEqual(helpers.logic.vars.map(v => v.name), ["BASE_SCORE"]);

  const main = byFile.get("screens/Main.tsx");
  assert.ok(main, "Main.tsx должен быть разобран");
  assert.deepEqual(main.logic.functions.map(fn => fn.name), ["quadrupleScore"]);
  assert.ok(main.logic.imports.some(imp => imp.specifier === "./Helpers" && imp.resolvedFile === "screens/Helpers.tsx"),
    "кросс-.tsx импорт doubleValue должен попасть в logic.imports");
});

test("KILN-19a/5: запрещённые конструкции в функциях верхнего уровня дают KLOG0023 с точной позицией", () => {
  const result = analyze(join(fixtures, "item5-negative/kiln.config.json"));
  const got = result.diagnostics.map(d => `${d.code}@${d.file}:${d.line}:${d.column}`).sort();
  const want = [
    "KLOG0023@screens/Bad.tsx:4:3",
    "KLOG0023@screens/Bad.tsx:9:14",
    "KLOG0023@screens/Bad.tsx:14:3",
    "KLOG0023@screens/Bad.tsx:19:3",
    "KLOG0023@screens/Bad.tsx:24:3",
    "KLOG0023@screens/Bad.tsx:29:3",
    "KLOG0023@screens/Bad.tsx:34:3",
    "KLOG0023@screens/Bad.tsx:39:3",
  ].sort();
  assert.deepEqual(got, want);
});

test("KILN-19a/5: функция с JSX и именем со строчной буквы — KLOG0024 без каскада", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-item5-klog24-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(fixtures, "item5"), root, { recursive: true });
  rmSync(join(root, "node_modules/@plasma-media/kiln"), { force: true });
  symlinkSync(join(repoRoot, "cli"), join(root, "node_modules/@plasma-media/kiln"), "dir");
  const helpers = join(root, "app/screens/Helpers.tsx");
  writeFileSync(helpers, readFileSync(helpers, "utf8") +
    "\nexport function posterCard(props: { value: number }) {\n  return <Text>{String(props.value)}</Text>;\n}\n");
  const result = analyze(join(root, "kiln.config.json"));
  const klog24 = result.diagnostics.filter(d => d.code === "KLOG0024");
  assert.equal(klog24.length, 1);
  assert.equal(klog24[0].file, "screens/Helpers.tsx");
  assert.equal(klog24[0].line, 17);
  assert.equal(klog24[0].column, 1);
  assert.match(klog24[0].message, /posterCard/);
  // без каскада: не должно быть KLOG0014 (JSX в логе) на это же место
  assert.ok(!result.diagnostics.some(d => d.code === "KLOG0014" && d.line === 17), "каскад KLOG0014 на JSX-теле");
});

test("KILN-19a/5: сборка compose — функции и константы верхнего уровня в Kotlin, импорт кросс-.tsx", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-item5-build-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const result = build({ config: join(fixtures, "item5/kiln.config.json"), target: "compose", out: root });
  assert.deepEqual(result.diagnostics, []);
  const helpersKt = readFileSync(join(root, "compose/m_screens/m_Helpers_2e_tsx/Screen_HelpersPanel.kt"), "utf8");
  assert.match(helpersKt, /val BASE_SCORE: Double = 10\.0/);
  assert.match(helpersKt, /fun computeScore\(value: Double\): Double/);
  assert.match(helpersKt, /fun doubleValue\(value: Double\): Double/);
  const mainKt = readFileSync(join(root, "compose/m_screens/m_Main_2e_tsx/Screen_Main.kt"), "utf8");
  assert.match(mainKt, /import kiln\.generated\.m_screens\.m_Helpers_2e_tsx\.\*/);
  assert.match(mainKt, /fun quadrupleScore\(value: Double\): Double/);
});