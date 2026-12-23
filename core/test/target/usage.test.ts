import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../parse/index.ts";
import type { UiClass, UiComponent, UiModule, UiNode, UiValue } from "../../parse/index.ts";
import type { LogicExpr, LogicImportDecl, LogicModule, LogicStmt, LogicType } from "../../logic/index.ts";
import type { Span } from "../../ir/index.ts";
import { capabilities, collectUsage, type Capability, type TargetInput } from "../../target/index.ts";

const FILE = "screens/Home.tsx";
const unknownType: LogicType = { kind: "unknown" };
const effects = { async: false, canThrow: false, cancellable: false };

function position(source: string, needle: string): { line: number; column: number } {
  const start = source.indexOf(needle);
  assert.ok(start >= 0, `в исходнике нет «${needle}»`);
  const lines = source.slice(0, start).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

function span(file: string, source: string, needle: string): Span {
  const start = source.indexOf(needle);
  assert.ok(start >= 0, `в исходнике нет «${needle}»`);
  return { file, start, end: start + needle.length };
}

function call(file: string, source: string, needle: string, name: string, args: LogicExpr[] = [], builtin?: Extract<LogicExpr, { kind: "call" }>["builtin"]): LogicExpr {
  const s = span(file, source, needle);
  return { kind: "call", callee: { kind: "ident", name, type: unknownType, span: s }, typeArgs: [], args, builtin, effects, type: unknownType, span: s };
}

type TagCategory = Extract<UiNode, { kind: "tag" }>["category"];

function tag(file: string, source: string, needle: string, name: string, category: TagCategory = "primitive", children: UiNode[] = [], attributes: Record<string, UiValue> = {}): UiNode {
  return { kind: "tag", name, category, children, attributes, span: span(file, source, needle) };
}

function booleanValue(file: string, source: string, needle: string): UiValue {
  return { kind: "value", expression: { kind: "booleanLiteral", value: true, type: { kind: "boolean" }, span: span(file, source, needle) } };
}

function varDecl(name: string, init: LogicExpr, file: string, source: string, needle: string): LogicStmt {
  return { kind: "varDecl", name, symbolId: 1, mutable: false, type: unknownType, init, span: span(file, source, needle) };
}

function componentInput(file: string, source: string, setup: LogicStmt[], body: UiNode, extra: Partial<TargetInput> = {}): TargetInput {
  const logic: LogicModule = { file, imports: [], exports: [], records: [], unions: [], vars: [], functions: [], scopes: [], symbols: [], lineStarts: [] };
  const component: UiComponent = { name: "Home", exported: true, props: [], setup, body, span: { file, start: 0, end: source.length } };
  const view: UiModule = { file, source, components: [component], logic, edits: [], imports: [] };
  return { ir: { version: 1, modules: [] }, views: [view], contractsPackage: "kiln.generated.contracts", ...extra };
}

function screen(body: string): string {
  return `export function Home() {\n  return ${body};\n}\n`;
}

interface TestCase {
  input: TargetInput;
  source: string;
  needle: string;
  file: string;
}

function tagCase(name: string, category: TagCategory, children: UiNode[] = [], attributes: Record<string, UiValue> = {}): TestCase {
  const source = screen(`<${name} />`);
  return { input: componentInput(FILE, source, [], tag(FILE, source, `<${name}`, name, category, children)), source, needle: `<${name}`, file: FILE };
}

function hookCase(name: Capability): TestCase {
  const source = `export function Home() {\n  const value = ${name}();\n  return <Box />;\n}\n`;
  return { input: componentInput(FILE, source, [varDecl("value", call(FILE, source, name, name), FILE, source, name)], tag(FILE, source, "<Box", "Box")), source, needle: name, file: FILE };
}

function nodeCase(source: string, needle: string, body: UiNode, extra: Partial<TargetInput> = {}): TestCase {
  return { input: componentInput(FILE, source, [], body, extra), source, needle, file: FILE };
}

// Один маленький исходник на каждую возможность каталога; позиция — точная строка и столбец.
const cases: Record<Capability, TestCase> = {
  Box: tagCase("Box", "primitive"),
  Text: nodeCase(screen("<Text>привет</Text>"), "<Text", tag(FILE, screen("<Text>привет</Text>"), "<Text", "Text")),
  Image: tagCase("Image", "primitive"),
  Button: tagCase("Button", "primitive"),
  Input: tagCase("Input", "primitive"),
  Scroll: tagCase("Scroll", "primitive"),
  Overlay: tagCase("Overlay", "primitive"),
  Show: nodeCase(screen("<Show when={ok}><Box /></Show>"), "<Show", tag(FILE, screen("<Show when={ok}><Box /></Show>"), "<Show", "Show", "flow", [tag(FILE, screen("<Show when={ok}><Box /></Show>"), "<Box", "Box")], { when: booleanValue(FILE, screen("<Show when={ok}><Box /></Show>"), "ok") })),
  Switch: nodeCase(screen("<Switch><Match when={ok}><Box /></Match></Switch>"), "<Switch", tag(FILE, screen("<Switch><Match when={ok}><Box /></Match></Switch>"), "<Switch", "Switch", "flow", [tag(FILE, screen("<Switch><Match when={ok}><Box /></Match></Switch>"), "<Match", "Match", "flow")])),
  Match: nodeCase(screen("<Switch><Match when={ok}><Box /></Match></Switch>"), "<Match", tag(FILE, screen("<Switch><Match when={ok}><Box /></Match></Switch>"), "<Match", "Match", "flow")),
  For: nodeCase(screen("<For each={items}><Box /></For>"), "<For", tag(FILE, screen("<For each={items}><Box /></For>"), "<For", "For", "flow", [tag(FILE, screen("<For each={items}><Box /></For>"), "<Box", "Box")])),
  Loading: nodeCase(screen('<Loading when={ok} fallback={<Box />} />'), "<Loading", tag(FILE, screen('<Loading when={ok} fallback={<Box />} />'), "<Loading", "Loading", "flow", [], {
    when: booleanValue(FILE, screen('<Loading when={ok} fallback={<Box />} />'), "ok"),
    fallback: { kind: "node", node: tag(FILE, screen('<Loading when={ok} fallback={<Box />} />'), "<Box", "Box") },
  })),
  Errored: nodeCase(screen('<Errored error={err} fallback={<Box />} />'), "<Errored", tag(FILE, screen('<Errored error={err} fallback={<Box />} />'), "<Errored", "Errored", "flow", [], {
    error: booleanValue(FILE, screen('<Errored error={err} fallback={<Box />} />'), "err"),
    fallback: { kind: "node", node: tag(FILE, screen('<Errored error={err} fallback={<Box />} />'), "<Box", "Box") },
  })),
  useQuery: hookCase("useQuery"),
  useInfiniteQuery: hookCase("useInfiniteQuery"),
  useTranslation: hookCase("useTranslation"),
  useNavigate: hookCase("useNavigate"),
  useGoBack: hookCase("useGoBack"),
  useBackHandler: hookCase("useBackHandler"),
  useRouteParams: hookCase("useRouteParams"),
  useRouteContext: hookCase("useRouteContext"),
  logFrame: hookCase("logFrame"),
  routes: (() => {
    const source = screen("<Box />");
    const routeSource = 'export const Route = createFileRoute("/")({ component: Home });\n';
    return {
      input: componentInput(FILE, source, [], tag(FILE, source, "<Box", "Box"), {
        routes: [{ path: "/", parent: null, params: [], search: {}, history: false, component: { file: FILE, name: "Home" }, span: span("routes/index.ts", routeSource, "createFileRoute") }],
        sources: { "routes/index.ts": routeSource },
      }),
      source: routeSource, needle: "createFileRoute", file: "routes/index.ts",
    };
  })(),
  translations: (() => {
    const source = screen("<Box />");
    const trSource = '{ "home": "Главная" }\n';
    return {
      input: componentInput(FILE, source, [], tag(FILE, source, "<Box", "Box"), {
        translations: { locales: ["ru"], namespaces: { common: {} }, sources: [{ locale: "ru", namespace: "common", key: "home", category: "", span: span("locale/ru.json", trSource, '"home"') }] },
        sources: { "locale/ru.json": trSource },
      }),
      source: trSource, needle: '"home"', file: "locale/ru.json",
    };
  })(),
  timers: (() => {
    const source = `export function Home() {\n  const id = setTimeout(() => {}, 100);\n  return <Box />;\n}\n`;
    return {
      input: componentInput(FILE, source, [varDecl("id", call(FILE, source, "setTimeout", "setTimeout", [], "setTimeout"), FILE, source, "setTimeout")], tag(FILE, source, "<Box", "Box")),
      source, needle: "setTimeout", file: FILE,
    };
  })(),
  virtualList: nodeCase(screen("<VirtualList items={items}><Box /></VirtualList>"), "<VirtualList", tag(FILE, screen("<VirtualList items={items}><Box /></VirtualList>"), "<VirtualList", "VirtualList", "primitive", [tag(FILE, screen("<VirtualList items={items}><Box /></VirtualList>"), "<Box", "Box")])),
  focus: nodeCase(screen("<FocusGroup><Box /></FocusGroup>"), "<FocusGroup", tag(FILE, screen("<FocusGroup><Box /></FocusGroup>"), "<FocusGroup", "FocusGroup", "primitive", [tag(FILE, screen("<FocusGroup><Box /></FocusGroup>"), "<Box", "Box")])),
};

test("каждая возможность каталога находится с точной строкой и столбцом", () => {
  for (const capability of capabilities) {
    const testCase = cases[capability];
    assert.ok(testCase, `нет тестового исходника для возможности «${capability}»`);
    const usage = collectUsage(testCase.input);
    const site = usage.capabilities.get(capability);
    assert.ok(site, `возможность «${capability}» не найдена`);
    const expected = position(testCase.source, testCase.needle);
    assert.equal(site.file, testCase.file, `${capability}: файл`);
    assert.equal(site.line, expected.line, `${capability}: строка ${testCase.needle}`);
    assert.equal(site.column, expected.column, `${capability}: столбец ${testCase.needle}`);
  }
});

test("псевдоним импорта: хук под другим именем находится", () => {
  const source = `export function Home() {\n  const go = nav();\n  return <Box />;\n}\n`;
  const imports: LogicImportDecl[] = [{
    specifier: "@plasma-media/kiln", resolvedFile: null, kind: "kiln",
    names: [{ imported: "useNavigate", local: "nav", symbolId: 1, isTypeOnly: false }],
    span: { file: FILE, start: 0, end: source.indexOf("import") },
  }];
  const logic: LogicModule = { file: FILE, imports, exports: [], records: [], unions: [], vars: [], functions: [], scopes: [], symbols: [], lineStarts: [] };
  const component: UiComponent = { name: "Home", exported: true, props: [], setup: [varDecl("go", call(FILE, source, "nav", "nav"), FILE, source, "nav")], body: tag(FILE, source, "<Box", "Box"), span: { file: FILE, start: 0, end: source.length } };
  const input: TargetInput = { ir: { version: 1, modules: [] }, views: [{ file: FILE, source, components: [component], logic, edits: [], imports: [] }], contractsPackage: "kiln.generated.contracts" };
  const site = collectUsage(input).capabilities.get("useNavigate");
  assert.ok(site, "псевдоним импорта не развёрнут");
  const expected = position(source, "nav");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("таймер в обработчике кнопки находится с точной позицией", () => {
  const source = `export function Home() {\n  return <Button onClick={() => setTimeout(() => {}, 100)} />;\n}\n`;
  const body = tag(FILE, source, "<Button", "Button", "primitive", [], { onClick: { kind: "value", expression: call(FILE, source, "setTimeout", "setTimeout", [], "setTimeout") } });
  const usage = collectUsage(componentInput(FILE, source, [], body));
  const site = usage.capabilities.get("timers");
  assert.ok(site, "таймер в обработчике не найден");
  const expected = position(source, "setTimeout");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("таймер внутри createEffect находится с точной позицией", () => {
  const source = `export function Home() {\n  createEffect(() => { setTimeout(() => {}, 100); }, () => {});\n  return <Box />;\n}\n`;
  const inner = call(FILE, source, "setTimeout", "setTimeout", [], "setTimeout");
  const effect = call(FILE, source, "createEffect", "createEffect", [{
    kind: "arrowFn", params: [], returnType: unknownType, effects, scopeId: 0,
    body: { kind: "block", statements: [{ kind: "expr", expr: inner, span: span(FILE, source, "setTimeout") }] },
    type: unknownType, span: span(FILE, source, "createEffect"),
  }, {
    kind: "arrowFn", params: [], returnType: unknownType, effects, scopeId: 0,
    body: { kind: "expr", expr: { kind: "booleanLiteral", value: true, type: { kind: "boolean" }, span: span(FILE, source, "() => {}") } },
    type: unknownType, span: span(FILE, source, "createEffect"),
  }]);
  const usage = collectUsage(componentInput(FILE, source, [{ kind: "expr", expr: effect, span: span(FILE, source, "createEffect") }], tag(FILE, source, "<Box", "Box")));
  const site = usage.capabilities.get("timers");
  assert.ok(site, "таймер в createEffect не найден");
  const expected = position(source, "setTimeout");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("Image внутри fallback у Show находится", () => {
  const source = `export function Home() {\n  return <Show when={ok} fallback={<Image src="x" />} />;\n}\n`;
  const body = tag(FILE, source, "<Show", "Show", "flow", [], {
    when: booleanValue(FILE, source, "ok"),
    fallback: { kind: "node", node: tag(FILE, source, "<Image", "Image", "primitive") },
  });
  const usage = collectUsage(componentInput(FILE, source, [], body));
  assert.ok(usage.capabilities.has("Show"));
  const site = usage.capabilities.get("Image");
  assert.ok(site, "Image в fallback не найден");
  const expected = position(source, "<Image");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("Button внутри VirtualList и сам VirtualList находятся", () => {
  const source = `export function Home() {\n  return <VirtualList items={items}><Button /></VirtualList>;\n}\n`;
  const body = tag(FILE, source, "<VirtualList", "VirtualList", "primitive", [tag(FILE, source, "<Button", "Button", "primitive")]);
  const usage = collectUsage(componentInput(FILE, source, [], body));
  assert.ok(usage.capabilities.has("virtualList"), "VirtualList не найден");
  const site = usage.capabilities.get("Button");
  assert.ok(site, "Button внутри VirtualList не найден");
  const expected = position(source, "<Button");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("вызов в тернарном операторе JSX обходится", () => {
  const source = `export function Home() {\n  return <>{logFrame("a", "b") ? <Box /> : <Text>t</Text>}</>;\n}\n`;
  const body: UiNode = {
    kind: "fragment", children: [{
      kind: "conditional", test: call(FILE, source, "logFrame", "logFrame"),
      yes: tag(FILE, source, "<Box", "Box"), no: tag(FILE, source, "<Text", "Text"),
      span: span(FILE, source, "?"),
    }],
    span: span(FILE, source, "<>"),
  };
  const usage = collectUsage(componentInput(FILE, source, [], body));
  const site = usage.capabilities.get("logFrame");
  assert.ok(site, "вызов в тернарном операторе не найден");
  const expected = position(source, "logFrame");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("выражение в условном классе (classes[].test) обходится", () => {
  const source = `export function Home() {\n  return <Box class={[styles.root, { [styles.big]: logFrame("a", "b") }]} />;\n}\n`;
  const entries: UiClass[] = [
    { module: "styles", name: "root" },
    { module: "styles", name: "big", test: call(FILE, source, "logFrame", "logFrame") },
  ];
  const body = tag(FILE, source, "<Box", "Box", "primitive", [], { class: { kind: "classes", entries } });
  const usage = collectUsage(componentInput(FILE, source, [], body));
  const site = usage.capabilities.get("logFrame");
  assert.ok(site, "выражение в условном классе не найдено");
  const expected = position(source, "logFrame");
  assert.equal(site.line, expected.line);
  assert.equal(site.column, expected.column);
});

test("анализ даёт точные позиции маршрутов и переводов", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-usage-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(join(import.meta.dirname, "../../../fixtures/basic"), root, { recursive: true });
  for (const name of ["Controls", "Trace", "Label"]) rmSync(join(root, "src/screens", `${name}.tsx`), { force: true });
  writeFileSync(join(root, "src/screens/Home.tsx"), "export function Home() {\n  return <Box />;\n}\n");
  writeFileSync(join(root, "src/routes/index.ts"), 'import { Home } from "../screens/Home";\nimport { createFileRoute } from "@plasma-media/kiln";\nexport const Route = createFileRoute("/")({ component: Home });\n');
  const configPath = join(root, "kiln.config.json");
  const result = analyze(configPath);
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources,
  };
  const usage = collectUsage(input);
  const routeSource = result.sources?.["routes/index.ts"];
  assert.ok(routeSource, "исходник маршрута не передан");
  const routeSite = usage.capabilities.get("routes");
  assert.ok(routeSite, "маршрут не найден");
  const routeExpected = position(routeSource, 'createFileRoute("/")');
  assert.equal(routeSite.file, "routes/index.ts");
  assert.equal(routeSite.line, routeExpected.line);
  assert.equal(routeSite.column, routeExpected.column);
  const trSource = result.sources?.["locale/ru.json"];
  assert.ok(trSource, "исходник перевода не передан");
  const trSite = usage.capabilities.get("translations");
  assert.ok(trSite, "перевод не найден");
  const trExpected = position(trSource, '"home"');
  assert.equal(trSite.file, "locale/ru.json");
  assert.equal(trSite.line, trExpected.line);
  assert.equal(trSite.column, trExpected.column);
});