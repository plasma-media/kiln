import assert from "node:assert/strict";
import test from "node:test";
import { capabilities, checkTarget, collectUsage, type Capability, type KilnTarget, type SupportStatus, type TargetInput } from "../../target/index.ts";
import type { UiModule, UiNode } from "../../parse/index.ts";
import type { LogicModule } from "../../logic/index.ts";
import type { CssIr } from "../../style/index.ts";

const source = [
  "export function Home() {",
  '  return <Box><Image src="x" /></Box>;',
  "}",
  "",
].join("\n");
const imageStart = source.indexOf("<Image");
const imageLine = source.slice(0, imageStart).split("\n").length;
const imageColumn = imageStart - source.lastIndexOf("\n", imageStart - 1);

const logicModule: LogicModule = {
  file: "screens/Home.tsx", imports: [], exports: [], records: [], unions: [],
  vars: [], functions: [], scopes: [], symbols: [], lineStarts: [],
};

function moduleWith(body: UiNode): UiModule {
  return {
    file: "screens/Home.tsx", source,
    components: [{ name: "Home", exported: true, props: [], setup: [], body, span: { file: "screens/Home.tsx", start: 0, end: source.length } }],
    logic: logicModule, edits: [], imports: [],
  };
}

const tag = (name: string, start: number): UiNode => ({
  kind: "tag", name, category: "primitive", children: [], attributes: {},
  span: { file: "screens/Home.tsx", start, end: start + name.length + 2 },
});

const imageNode = tag("Image", source.indexOf("<Image"));
const boxImage = moduleWith({
  kind: "tag", name: "Box", category: "primitive", children: [imageNode], attributes: {},
  span: { file: "screens/Home.tsx", start: source.indexOf("<Box"), end: source.indexOf("</Box>") + "</Box>".length },
});
const input = (extra: Partial<TargetInput> = {}): TargetInput => ({
  ir: { version: 1, modules: [] }, views: [boxImage], contractsPackage: "kiln.generated.contracts", ...extra,
});

test("collectUsage находит примитивы с точной позицией первого использования", () => {
  const usage = collectUsage(input());
  assert.equal(usage.capabilities.get("Box")?.file, "screens/Home.tsx");
  const image = usage.capabilities.get("Image");
  assert.ok(image);
  assert.equal(image!.line, imageLine);
  assert.equal(image!.column, imageColumn);
});

test("checkTarget даёт KTGT0001 на неподдержанную возможность с верной строкой", () => {
  const target: KilnTarget = {
    id: "outline",
    platforms: ["outline"],
    capabilities: Object.fromEntries(capabilities.map(c =>
      [c, c === "Image" ? { unsupported: "use Box or Text" } : "implemented"])) as Record<Capability, SupportStatus>,
    cssSupport: () => "implemented",
    check: () => [],
    emit: () => new Map(),
  };
  const diagnostics = checkTarget(target, input());
  assert.equal(diagnostics.length, 1);
  const [diagnostic] = diagnostics;
  assert.equal(diagnostic.code, "KTGT0001");
  assert.equal(diagnostic.level, "error");
  assert.equal(diagnostic.file, "screens/Home.tsx");
  assert.equal(diagnostic.line, imageLine);
  assert.equal(diagnostic.column, imageColumn);
  assert.match(diagnostic.message, /Image is not supported by target outline: use Box or Text/);
});

test("поддержанные возможности не дают диагностик", () => {
  const target: KilnTarget = {
    id: "all",
    platforms: ["all"],
    capabilities: Object.fromEntries(capabilities.map(c => [c, "implemented"])) as Record<Capability, SupportStatus>,
    cssSupport: () => "implemented",
    check: () => [],
    emit: () => new Map(),
  };
  assert.deepEqual(checkTarget(target, input()), []);
});

test("CSS-свойства собираются с позицией и проверяются cssSupport", () => {
  const css: CssIr = {
    version: 1, statePriority: [],
    modules: [{
      file: "screens/Home.module.css", classes: {}, keyframes: [],
      rules: [{
        selectors: [], declarations: {
          color: { css: "red", measurements: [], tokens: [], position: { line: 2, column: 11 }, cost: "normal", span: { start: 0, end: 3 } },
        },
        phase: "normal", media: [], sourceOrder: 0, span: { start: 0, end: 10 },
      }],
    }],
  };
  const usage = collectUsage(input({ css }));
  const color = usage.cssProperties.get("color");
  assert.ok(color);
  assert.equal(color!.line, 2);
  assert.equal(color!.column, 11);
  const target: KilnTarget = {
    id: "no-color",
    platforms: ["no-color"],
    capabilities: Object.fromEntries(capabilities.map(c => [c, "implemented"])) as Record<Capability, SupportStatus>,
    cssSupport: property => property === "color" ? { unsupported: "нет фона" } : "implemented",
    check: () => [],
    emit: () => new Map(),
  };
  const diagnostics = checkTarget(target, input({ css }));
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].code, "KTGT0001");
  assert.match(diagnostics[0].message, /color is not supported by target no-color: нет фона/);
});

test("routes, translations и таймеры в логике — возможности проекта", () => {
  const withRoutes = collectUsage(input({
    routes: [{ path: "/", parent: null, params: [], search: {}, history: true,
      component: { file: "screens/Home.tsx", name: "Home" }, span: { file: "screens/Home.tsx", start: 0, end: 5 } }],
  }));
  assert.ok(withRoutes.capabilities.has("routes"));
  const withTranslations = collectUsage(input({
    translations: { locales: ["ru"], namespaces: { home: {} },
      sources: [{ locale: "ru", namespace: "home", key: "title", category: "", span: { file: "locale/ru.json", start: 0, end: 5 } }] },
  }));
  assert.ok(withTranslations.capabilities.has("translations"));
  const timerLogic: LogicModule = {
    ...logicModule,
    vars: [{ name: "t", symbolId: 1, exported: false, mutable: false, type: { kind: "number" }, span: { file: "logic/t.ts", start: 0, end: 10 },
      init: { kind: "call", callee: { kind: "ident", name: "setTimeout", type: { kind: "unknown" }, span: { file: "logic/t.ts", start: 0, end: 10 } },
        typeArgs: [], args: [], builtin: "global.setTimeout", effects: { async: false, canThrow: false, cancellable: false },
        type: { kind: "number" }, span: { file: "logic/t.ts", start: 0, end: 10 } } }],
  };
  const withTimers = collectUsage(input({
    logic: { version: 1, modules: [{ ...timerLogic, file: "logic/t.ts" }] },
    logicSources: { "logic/t.ts": "setTimeout(() => {}, 100);" },
  }));
  assert.ok(withTimers.capabilities.has("timers"));
  assert.equal(withTimers.capabilities.get("timers")?.file, "logic/t.ts");
});