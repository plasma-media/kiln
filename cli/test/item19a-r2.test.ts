import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "@plasma-media/kiln-core/parse";
import { build } from "../src/index.ts";

const fixtures = resolve(import.meta.dirname, "../../fixtures");

function buildFixture(name: string, target: "compose" | "dom", context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), `kiln-19a-r2-${name}-${target}-`));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const result = build({ config: join(fixtures, name, "kiln.config.json"), target, out: join(root, "out") });
  return { result, root };
}

test("KILN-19a/R2-1: компонент-лесс .tsx попадает в вывод обеих целей с определениями и импортом", context => {
  const compose = buildFixture("item19a-r2", "compose", context);
  assert.deepEqual(compose.result.diagnostics, []);
  const helpersKt = readFileSync(join(compose.root, "out/compose/m_screens/m_Helpers_2e_tsx/HelpersLogic.kt"), "utf8");
  assert.match(helpersKt, /^package kiln\.generated\.m_screens\.m_Helpers_2e_tsx$/m);
  assert.match(helpersKt, /val BASE: Double = 7\.0/);
  // R2-6: константа верхнего уровня .tsx без export — private.
  assert.match(helpersKt, /private val LIMIT: Double = 7\.0/);
  assert.match(helpersKt, /fun twice\(n: Double\): Double/);
  assert.match(helpersKt, /fun scaled\(n: Double\): Double/);
  assert.match(helpersKt, /val pick: \(Double\) -> Double/);
  assert.match(helpersKt, /fun flag\(\): Boolean/);
  const mainKt = readFileSync(join(compose.root, "out/compose/m_screens/m_Main_2e_tsx/Screen_Main.kt"), "utf8");
  assert.match(mainKt, /import kiln\.generated\.m_screens\.m_Helpers_2e_tsx\.\*/);
  // компонент читает импортированную константу в JSX (пункт 1: «константа-число»).
  assert.match(mainKt, /kilnToString\(BASE\)/);

  const dom = buildFixture("item19a-r2", "dom", context);
  assert.deepEqual(dom.result.diagnostics, []);
  const helpersJsx = readFileSync(join(dom.root, "out/dom/ui/screens/Helpers.tsx"), "utf8");
  assert.match(helpersJsx, /export const BASE = 7;/);
  assert.match(helpersJsx, /export function twice\(n: number\): number/);
  const mainJsx = readFileSync(join(dom.root, "out/dom/ui/screens/Main.tsx"), "utf8");
  assert.match(mainJsx, /import \{[^}]*BASE[^}]*\} from "\.\/Helpers\.tsx"/);
});

test("KILN-19a/R2-4: колбэк-идентификатор без параметров понижается в обёртку { g() }", context => {
  const { root } = buildFixture("item19a-r2", "compose", context);
  const mainKt = readFileSync(join(root, "out/compose/m_screens/m_Main_2e_tsx/Screen_Main.kt"), "utf8");
  // 0-параметровый идентификатор в filter → обёртка { flag() }.
  assert.match(mainKt, /\.filter\(\{ __el: Double -> flag\(\) \}\)/);
  // ссылка с тем же числом параметров идёт через тот же механизм.
  assert.match(mainKt, /val (__cb\d+) = pick; __recv\d+\.map\(\{ __el: Double -> \1\(__el\) \}\)/);
  // кросс-.tsx вызов в createMemo и в обработчике onClick (пункт 2).
  assert.match(mainKt, /kilnUi_createMemo\(\{  \(twice\(2\.0\) \+ BASE\) \}\)/);
  assert.match(mainKt, /onClick = \{  twice\(3\.0\) \}/);
});

test("KILN-19a/R2-3: верхний createSignal в .tsx даёт KLOG0023 с точной позицией", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-19a-r2-neg3-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const result = analyze(join(fixtures, "item19a-r2-neg3/kiln.config.json"));
  const klog = result.diagnostics.filter(d => d.code === "KLOG0023");
  assert.equal(klog.length, 1, `ожидался один KLOG0023, получено ${klog.length}`);
  assert.equal(klog[0].file, "screens/Bad.tsx");
  assert.equal(klog[0].line, 3);
  assert.equal(klog[0].column, 34);
  assert.match(klog[0].message, /createSignal/);
});

test("KILN-19a/R2-5: parseFloat в .tsx — встроенный (чисто), isNaN даёт KLOG0023 с позицией", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-19a-r2-neg5-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const result = analyze(join(fixtures, "item19a-r2-neg5/kiln.config.json"));
  // parseFloat (верхний уровень) не даёт ошибки — он встроенный, не «Ambient function … useNavigate()».
  const parseFloatErr = result.diagnostics.filter(d => /parseFloat/.test(d.message));
  assert.deepEqual(parseFloatErr, [], "parseFloat не должен давать ошибку в .tsx");
  const ambient = result.diagnostics.filter(d => /Ambient function/.test(d.message) && /parseFloat/.test(d.message));
  assert.deepEqual(ambient, [], "parseFloat не должен получать подсказку useNavigate");
  // isNaN — вне каталога, KLOG0023 с точной позицией и подсказкой.
  const klog = result.diagnostics.filter(d => d.code === "KLOG0023");
  assert.equal(klog.length, 1, `ожидался один KLOG0023, получено ${klog.length}`);
  assert.equal(klog[0].file, "screens/Float.tsx");
  assert.equal(klog[0].line, 8);
  assert.equal(klog[0].column, 15);
  assert.match(klog[0].message, /isNaN/);
  assert.match(klog[0].message, /Number\.isNaN/);
});