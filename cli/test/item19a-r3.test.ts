import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { analyze } from "@plasma-media/kiln-core/parse";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";
import { build } from "../src/index.ts";

const fixtures = resolve(import.meta.dirname, "../../fixtures");

/** Операторы верхнего уровня, которые не выводятся: каждый обязан дать ошибку с позицией. */
const REJECTED: [name: string, statement: string, code: string][] = [
  ["if", "if (v > 0) { v = 2; }", "KLOG0014"],
  ["for", "for (let i = 0; i < 2; i++) { v += i; }", "KLOG0014"],
  ["for-of", "for (const i of [1, 2]) { v += i; }", "KLOG0014"],
  ["for-in", "for (const i in [1, 2]) { v += 1; }", "KLOG0014"],
  ["while", "while (v < 0) { v++; }", "KLOG0014"],
  ["do-while", "do { v++; } while (v < 0);", "KLOG0014"],
  ["assignment", "v = 5;", "KLOG0014"],
  ["update", "v++;", "KLOG0014"],
  ["call", "Math.floor(v);", "KLOG0014"],
  ["block", "{ v = 1; }", "KLOG0014"],
  ["switch", "switch (v) { default: break; }", "KLOG0014"],
  ["try", "try { v = 1; } catch { v = 2; }", "KLOG0014"],
  ["throw", 'throw new Error("x");', "KLOG0014"],
  ["label", "lab: v = 1;", "KLOG0014"],
  ["enum", "enum E { A, B }", "KLOG0014"],
  ["namespace", "namespace N { export const a = 1; }", "KLOG0014"],
  ["class", "class C {}", "KLOG0001"],
  ["export-default-value", "export default 5;", "KLOG0014"],
  ["export-star", 'export * from "./Other";', "KLOG0014"],
  ["var", "var w = 1;", "KLOG0014"],
  ["uninitialized-non-nullable", "let w: number;", "KLOG0014"],
];

/** Выводятся на обеих целях. */
const ACCEPTED = [
  "const pair: [number, number] = [1, 2]; const [p, q] = pair;",
  "const r = { z: 1 }; const { z } = r;",
  "let w: number | undefined;",
  ";",
];

function project(context: { after(fn: () => void): void }, statement: string): string {
  const root = mkdtempSync(join(tmpdir(), "kiln-19a-r3-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  // Копия внутри fixtures: пакет Kiln разрешается через node_modules фикстуры.
  const dir = join(fixtures, "item19a-r3", `.tmp-${process.pid}`);
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(fixtures, "item19a-r3/app"), join(dir, "app"), { recursive: true });
  for (const file of ["kiln.config.json", "tsconfig.json"]) cpSync(join(fixtures, "item19a-r3", file), join(dir, file));
  writeFileSync(join(dir, "app/screens/Other.tsx"), "export const other = 1;\n");
  writeFileSync(join(dir, "app/screens/Main.tsx"), `import { Text } from "@plasma-media/kiln";
let v = 1;
${statement}
export function Main() {
  return <Text>{String(v)}</Text>;
}
`);
  return join(dir, "kiln.config.json");
}

test("KILN-19a/R3: операторы верхнего уровня .ts и .tsx не пропускаются молча", context => {
  for (const [name, statement, code] of REJECTED) {
    const ts = analyzeLogicSources({ "m.ts": `let v = 1;\n${statement}\n`, "Other.ts": "export const other = 1;\n" });
    const inTs = ts.diagnostics.filter(d => d.file === "m.ts" && d.line === 2);
    assert.deepEqual(inTs.map(d => d.code), [code], `.ts ${name}: ${JSON.stringify(ts.diagnostics)}`);

    const tsx = analyze(project(context, statement));
    const inTsx = tsx.diagnostics.filter(d => d.code.startsWith("KLOG") && d.file === "screens/Main.tsx" && d.line === 3);
    assert.deepEqual(inTsx.map(d => d.code), [code], `.tsx ${name}: ${JSON.stringify(tsx.diagnostics)}`);
  }
});

test("KILN-19a/R3: деструктуризация и let без значения выводятся в .ts и .tsx", context => {
  for (const statement of ACCEPTED) {
    const ts = analyzeLogicSources({ "m.ts": `${statement}\n` });
    assert.deepEqual(ts.diagnostics, [], statement);
    assert.deepEqual(analyze(project(context, statement)).diagnostics, [], statement);
  }
});

test("KILN-19a/R3: .tsx с деструктуризацией и колбэками собирается для обеих целей", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-19a-r3-build-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  for (const target of ["compose", "dom"] as const) {
    const result = build({ config: join(fixtures, "item19a-r3/kiln.config.json"), target, out: join(root, target) });
    assert.deepEqual(result.diagnostics, [], target);
  }
  const kt = readFileSync(join(root, "compose/compose/m_screens/m_Main_2e_tsx/Screen_Main.kt"), "utf8");
  for (const name of ["pair", "p", "q", "low", "high", "numbers", "first", "rest", "later", "sum", "halves"]) {
    assert.match(kt, new RegExp(`private va[lr] ${name}:`), `нет определения ${name}`);
  }
});

test("KILN-19a/R3: формы колбэка, которые цель не выдержит, — одна ошибка KLOG0023", () => {
  const cases: [name: string, source: string][] = [
    ["rest", "const g = (...x: number[]) => x.length; return [1].map(g);"],
    ["поле с тремя параметрами", "const o = { fn: (x: number, i: number, all: number[]) => x }; return [1].map(o.fn);"],
    ["ветвь с тремя параметрами", "const g = (x: number) => x; return [1].map(v > 0 ? g : (x: number, i: number, all: number[]) => x);"],
    ["скобки", "const g = (x: number, i: number, all: number[]) => x > i; return [1].some((g)) ? [1] : [];"],
    ["async predicate", "return [1].filter(async (x: number) => x > 0);"],
    ["предикат не boolean", "return [1].filter((x: number) => x);"],
  ];
  for (const [name, source] of cases) {
    const result = analyzeLogicSources({ "m.ts": `export function f(v: number): number[] { ${source} }` });
    assert.deepEqual(result.diagnostics.map(d => d.code), ["KLOG0023"], `${name}: ${JSON.stringify(result.diagnostics)}`);
  }
});

test("KILN-19a/R3: в JSX функция из каталога работает, вне каталога — ровно одна ошибка", context => {
  const inCatalog = analyze(project(context, 'const s = "1";')).diagnostics;
  assert.deepEqual(inCatalog, []);
  for (const call of ['parseFloat("1")', "Math.floor(1.5)", 'parseInt("1")']) {
    const config = project(context, "");
    writeFileSync(join(config, "../app/screens/Main.tsx"),
      `import { Text } from "@plasma-media/kiln";\nexport function Main() { return <Text>{${call}}</Text>; }\n`);
    assert.deepEqual(analyze(config).diagnostics, [], call);
  }
  for (const call of ["Math.hypot(1, 2)", 'btoa("x")', "isNaN(1)", "navigator.userAgent"]) {
    const config = project(context, "");
    writeFileSync(join(config, "../app/screens/Main.tsx"),
      `import { Text } from "@plasma-media/kiln";\nexport function Main() { return <Text>{${call}}</Text>; }\n`);
    assert.deepEqual(analyze(config).diagnostics.map(d => d.code), ["KLOG0023"], call);
  }
});

test("KILN-19a/R3: компонент под другим именем — K128; локальный компонент не ломает хелперы файла", context => {
  const alias = project(context, "");
  writeFileSync(join(alias, "../app/screens/Row.tsx"),
    'import { Text } from "@plasma-media/kiln";\nexport function Row() { return <Text>{String(1)}</Text>; }\n');
  writeFileSync(join(alias, "../app/screens/Main.tsx"), 'import { Text, createMemo } from "@plasma-media/kiln";\n' +
    'import { Row as row } from "./Row";\n' +
    'export function Main() { const v = createMemo(() => { row(); return 1; }); return <Text>{String(v())}</Text>; }\n');
  assert.deepEqual(analyze(alias).diagnostics.map(d => d.code), ["K128"]);

  const local = project(context, "");
  writeFileSync(join(local, "../app/screens/Lib.tsx"),
    'import { Text } from "@plasma-media/kiln";\nfunction Row() { return <Text>{String(1)}</Text>; }\n' +
    'export function half(x: number): number { return x / 2; }\nexport const limits = { low: 3, high: 4 };\n');
  writeFileSync(join(local, "../app/screens/Main.tsx"), 'import { Text } from "@plasma-media/kiln";\n' +
    'import { half } from "./Lib";\nexport function Main() { return <Text>{String(half(1))}</Text>; }\n');
  assert.deepEqual(analyze(local).diagnostics, []);
});

// Из настоящего analyze убираем только `builtin`: так выглядит вызов, для которого цель не имеет
// записи. Обе цели обязаны упасть, а не напечатать `obj.method(args)`.
test("KILN-19a/R3: запасного пути нет — встроенный метод без записи роняет обе цели", () => {
  const result = analyzeLogicSources({ "m.ts": "export function f(): number[] { return [1].map(x => x); }" });
  assert.deepEqual(result.diagnostics, []);
  const module = JSON.parse(JSON.stringify(result.ir.modules[0], (key, value) => (key === "builtin" ? undefined : value)));
  assert.throws(() => emitKotlinModule(module), /KILN-19a/);
  assert.throws(() => emitJsModule(module), /KILN-19a/);
});
