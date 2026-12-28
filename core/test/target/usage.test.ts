import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../parse/index.ts";
import { capabilities, collectUsage, type Capability, type ProjectUsage, type TargetInput } from "../../target/index.ts";

const fixture = join(import.meta.dirname, "../../../fixtures/basic");

/** Точная позиция вхождения в исходнике — та же формула, что в `lineColumn` цели. */
function position(source: string, needle: string): { line: number; column: number } {
  const start = source.indexOf(needle);
  assert.ok(start >= 0, `в исходнике нет «${needle}»`);
  const lines = source.slice(0, start).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

function assertSite(usage: ProjectUsage, capability: Capability, source: string, needle: string): void {
  const site = usage.capabilities.get(capability);
  assert.ok(site, `возможность «${capability}» не найдена`);
  const expected = position(source, needle);
  assert.equal(site.line, expected.line, `${capability}: строка «${needle}»`);
  assert.equal(site.column, expected.column, `${capability}: столбец «${needle}»`);
}

/**
 * Один временный проект; экраны пишутся партиями, каждая разбирается одним
 * `analyze` на несколько файлов. Дефолтные экраны фикстуры удалены — первая
 * позиция возможности должна быть наша, а не фикстуры.
 */
function project(context: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "kiln-usage-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  clearScreens(root);
  return root;
}

function clearScreens(root: string): void {
  for (const file of readdirSync(join(root, "src/screens"))) rmSync(join(root, "src/screens", file), { recursive: true });
}

function analyzeScreens(context: TestContext, root: string, screens: Record<string, string>, extra: Record<string, string> = {}, configPatch: Record<string, unknown> = {}): { usage: ProjectUsage; sources: Record<string, string> } {
  for (const [name, source] of Object.entries(screens)) writeFileSync(join(root, "src/screens", name), source);
  for (const [path, source] of Object.entries(extra)) writeFileSync(join(root, path), source);
  const configPath = join(root, "kiln.config.json");
  if (Object.keys(configPatch).length) {
    const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
    for (const [key, value] of Object.entries(configPatch)) {
      if (value === undefined) delete config[key];
      else config[key] = value;
    }
    writeFileSync(configPath, JSON.stringify(config));
  }
  const result = analyze(configPath);
  // KI18N0008 («литеральный текст в разметке») не зависит от настройки переводов
  // и срабатывает на зонде ревью (`<span>x</span>`); он не мешает проверке возможностей.
  const errors = result.diagnostics.filter(d => d.level === "error" && d.code !== "KI18N0008");
  assert.deepEqual(errors, [], `ошибки разбора партии: ${JSON.stringify(errors)}`);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources,
  };
  return { usage: collectUsage(input), sources: result.sources ?? {} };
}

// Зонд ревью (KILN-18-R1): все использования в одном экране.
const probeSource = [
  'import { useNavigate as nav, useGoBack, logFrame } from "@plasma-media/kiln";',
  "export function Home() {",
  "  const go = nav();",
  "  const back = useGoBack();",
  "  return <div><button onClick={() => {",
  '    logFrame("a", "b"); back();',
  "    setTimeout(() => {}, 5);",
  '  }}><span>x</span></button></div>;',
  "}",
  "",
].join("\n");

// Оставшиеся возможности каталога — по одному экрану на возможность.
const batch1: Record<string, string> = {
  "000-probe.tsx": probeSource,
  "010-input.tsx": ['import s from "./input.module.css";', "export function InputScreen() {", '  const v = "";', "  return <input class={s.i} value={v} />;", "}", ""].join("\n"),
  "020-scroll.tsx": ['import s from "./scroll.module.css";', "export function ScrollScreen() {", '  return <div class={s.s} />;', "}", ""].join("\n"),
  "030-overlay.tsx": ['', "export function OverlayScreen() {", "  return <dialog />;", "}", ""].join("\n"),
  "040-switch.tsx": ['import { Match, Switch } from "@plasma-media/kiln";', "export function SwitchScreen() {", "  const ok = true;", "  return <Switch><Match when={ok}><div /></Match></Switch>;", "}", ""].join("\n"),
  "050-for.tsx": ['import { For } from "@plasma-media/kiln";', "export function ForScreen() {", '  return <For each={["a", "b"]} keyed={false}>{(item) => <div />}</For>;', "}", ""].join("\n"),
  "060-loading.tsx": ['import { Loading } from "@plasma-media/kiln";', "export function LoadingScreen() {", "  const ok = true;", "  return <Loading when={ok} fallback={<div />} />;", "}", ""].join("\n"),
  "070-errored.tsx": ['import { Errored } from "@plasma-media/kiln";', "export function ErroredScreen() {", '  const err = "ошибка";', "  return <Errored error={err} fallback={<div />} />;", "}", ""].join("\n"),
  "080-query.tsx": ['import { useQuery } from "@plasma-media/kiln";', "export function QueryScreen() {", '  const data = useQuery({ queryKey: ["k"], queryFn: async () => "x" });', "  return <div />;", "}", ""].join("\n"),
  "090-infinite.tsx": ['import { useInfiniteQuery } from "@plasma-media/kiln";', "export function InfiniteScreen() {", "  const data = useInfiniteQuery<number, number>({", '    queryKey: ["k"],', "    initialPageParam: 1,", "    queryFn: async (page: number) => page,", "    getNextPageParam: (last: number) => last + 1,", "  });", "  return <div />;", "}", ""].join("\n"),
  "101-keys.tsx": ['import { useKeyHandler } from "@plasma-media/kiln";', "export function KeysScreen() {", "  useKeyHandler(() => false);", "  return <div />;", "}"].join("\n"),
  "100-back.tsx": ['import { useBackHandler } from "@plasma-media/kiln";', "export function BackScreen() {", "  useBackHandler(() => false);", "  return <div />;", "}", ""].join("\n"),
  "110-params.tsx": ['import { useRouteParams } from "@plasma-media/kiln";', "export function ParamsScreen() {", "  const params = useRouteParams();", "  return <div />;", "}", ""].join("\n"),
  "111-search.tsx": ['import { useSearch } from "@plasma-media/kiln";', "export function SearchScreen() {", "  const search = useSearch<{ from?: string }>();", "  return <div />;", "}", ""].join("\n"),
  "120-context.tsx": ['import { useRouteContext } from "@plasma-media/kiln";', "export function ContextScreen() {", "  const ctx = useRouteContext();", "  return <div />;", "}", ""].join("\n"),
  "130-focus.tsx": ['import { FocusGroup } from "@plasma-media/kiln";', "export function FocusScreen() {", "  return <FocusGroup><div /></FocusGroup>;", "}", ""].join("\n"),
  "150-shared.tsx": ['import { createContext, useContext, useQueryClient } from "@plasma-media/kiln";', 'const Theme = createContext<string>("light");', "export function SharedScreen() {", "  const theme = useContext(Theme);", "  const client = useQueryClient();", '  return <Theme value="dark"><div id={theme} /></Theme>;', "}", ""].join("\n"),
  "160-style.tsx": ['export function StyleScreen() {', '  return <div style={{ width: "50%" }} />;', "}", ""].join("\n"),
  "170-svg.tsx": ['export function SvgScreen() {', '  return <svg style={{ width: "24px", height: "24px" }} viewBox="0 0 24 24" aria-hidden="true"><path d="M0 0L24 24" /></svg>;', "}", ""].join("\n"),
  "140-platform.tsx": ['import { setTvMode, usePlatform, useTvMode, useWindowClass } from "@plasma-media/kiln";', "export function PlatformScreen() {", "  const platform = usePlatform();", "  const tv = useTvMode();", "  const size = useWindowClass();", "  setTvMode(null);", "  return <div id={platform === \"web\" || size() === \"compact\" || tv() ? \"a\" : \"b\"} />;", "}", ""].join("\n"),
};

const routeSource = [
  'import { Home } from "../screens/000-probe";',
  'import { createFileRoute } from "@plasma-media/kiln";',
  'export const Route = createFileRoute("/")({ component: Home, search: { from: "string?" } });',
  "",
].join("\n");

// Обязательные случаи второй партии (отдельный разбор: возможности зонда заняты;
// конфиг с переводами — экраны без литерального текста в разметке).
const effectSource = ['import { createEffect } from "@plasma-media/kiln";', "export function EffectScreen() {", "  createEffect(() => { setTimeout(() => {}, 5); }, () => {});", "  return <div />;", "}", ""].join("\n");
const nestedSource = ['import { logFrame } from "@plasma-media/kiln";', "export function NestedScreen() {", '  return <button onClick={() => { const inner = () => logFrame("a", "b"); inner(); }} />;', "}", ""].join("\n");
const translationSource = ['import { useTranslation } from "@plasma-media/kiln";', "export function TranslationScreen() {", '  const { t } = useTranslation("common");', '  return <div>{t("home")}</div>;', "}", ""].join("\n");
const virtualSource = ['import { VirtualList } from "@plasma-media/kiln";', "export function VirtualScreen() {", '  return <VirtualList items={["a", "b"]} keyed={(item) => item}>{(item) => <button />}</VirtualList>;', "}", ""].join("\n");
const showSource = ['import { Show } from "@plasma-media/kiln";', "export function ShowScreen() {", "  const ok = true;", '  const src = "poster.png";', "  return <Show when={ok} fallback={<img src={src} />}><div /></Show>;", "}", ""].join("\n");
const ternarySource = ['import { logFrame } from "@plasma-media/kiln";', "export function TernaryScreen() {", "  const ok = true;", '  return <button onClick={() => ok ? logFrame("a", "b") : logFrame("c", "d")} />;', "}", ""].join("\n");
const batch2: Record<string, string> = {
  "200-effect.tsx": effectSource,
  "210-nested.tsx": nestedSource,
  "220-translation.tsx": translationSource,
  "230-virtual.tsx": virtualSource,
  "240-show.tsx": showSource,
  "250-ternary.tsx": ternarySource,
};

test("зонд ревью: все использования одного экрана найдены с точными позициями", context => {
  const root = project(context);
  const { usage } = analyzeScreens(context, root, { "000-probe.tsx": probeSource }, { "src/routes/index.ts": routeSource }, { translations: undefined });
  assertSite(usage, "useNavigate", probeSource, "nav()");
  assertSite(usage, "useGoBack", probeSource, "useGoBack()");
  assertSite(usage, "Box", probeSource, "<div");
  assertSite(usage, "Button", probeSource, "<button");
  assertSite(usage, "Text", probeSource, "<span");
  assertSite(usage, "logFrame", probeSource, "logFrame(");
  assertSite(usage, "timers", probeSource, "setTimeout(");
  assertSite(usage, "routes", routeSource, 'createFileRoute("/")');
});

test("все возможности каталога найдены через analyze с точными позициями", context => {
  const root = project(context);
  const inputCss = '@font-face { font-family: "Test"; src: url("./test.ttf"); }\n.i::placeholder { color: #999; }';
  const first = analyzeScreens(context, root, batch1, { "src/routes/index.ts": routeSource, "src/screens/scroll.module.css": ".s { overflow-y: auto }", "src/screens/test.ttf": "dummy", "src/screens/input.module.css": inputCss }, { translations: undefined });
  assertSite(first.usage, "Input", batch1["010-input.tsx"], "<input");
  assertSite(first.usage, "placeholder", inputCss, ".i::placeholder");
  assertSite(first.usage, "fontFace", inputCss, "@font-face");
  assertSite(first.usage, "Scroll", batch1["020-scroll.tsx"], "<div");
  assertSite(first.usage, "Overlay", batch1["030-overlay.tsx"], "<dialog");
  assertSite(first.usage, "Switch", batch1["040-switch.tsx"], "<Switch");
  assertSite(first.usage, "Match", batch1["040-switch.tsx"], "<Match");
  assertSite(first.usage, "For", batch1["050-for.tsx"], "<For");
  assertSite(first.usage, "Loading", batch1["060-loading.tsx"], "<Loading");
  assertSite(first.usage, "Errored", batch1["070-errored.tsx"], "<Errored");
  assertSite(first.usage, "useQuery", batch1["080-query.tsx"], "useQuery(");
  assertSite(first.usage, "useInfiniteQuery", batch1["090-infinite.tsx"], "useInfiniteQuery<");
  assertSite(first.usage, "useKeyHandler", batch1["101-keys.tsx"], "useKeyHandler(");
  assertSite(first.usage, "useBackHandler", batch1["100-back.tsx"], "useBackHandler(");
  assertSite(first.usage, "useRouteParams", batch1["110-params.tsx"], "useRouteParams(");
  assertSite(first.usage, "useSearch", batch1["111-search.tsx"], "useSearch<");
  assertSite(first.usage, "useRouteContext", batch1["120-context.tsx"], "useRouteContext(");
  for (const hook of ["usePlatform", "useTvMode", "useWindowClass", "setTvMode"] as const) {
    assertSite(first.usage, hook, batch1["140-platform.tsx"], `${hook}(`);
  }
  assertSite(first.usage, "focus", batch1["130-focus.tsx"], "<FocusGroup");
  assertSite(first.usage, "createContext", batch1["150-shared.tsx"], "createContext<");
  assertSite(first.usage, "useContext", batch1["150-shared.tsx"], "useContext(");
  assertSite(first.usage, "useQueryClient", batch1["150-shared.tsx"], "useQueryClient(");
  assertSite(first.usage, "inlineStyle", batch1["160-style.tsx"], "<div");
  assertSite(first.usage, "Svg", batch1["170-svg.tsx"], "<svg");
  assertSite(first.usage, "routes", routeSource, 'createFileRoute("/")');
  clearScreens(root);
  rmSync(join(root, "src/routes/index.ts"), { force: true });
  // Партия 1 разбиралась без переводов; партия 2 — с ними (кириллические экраны без литерального текста).
  const second = analyzeScreens(context, root, batch2, {}, { translations: "locale" });
  assertSite(second.usage, "useTranslation", batch2["220-translation.tsx"], "useTranslation(");
  assertSite(second.usage, "virtualList", batch2["230-virtual.tsx"], "<VirtualList");
  assertSite(second.usage, "Show", batch2["240-show.tsx"], "<Show");
  assertSite(second.usage, "Image", batch2["240-show.tsx"], "<img");
  const trSource = second.sources["locale/ru.json"];
  assert.ok(trSource, "исходник перевода не передан");
  assertSite(second.usage, "translations", trSource, '"home"');
  // Полный охват каталога: пропуск возможности роняет тест.
  const all = new Map([...first.usage.capabilities, ...second.usage.capabilities]);
  for (const capability of capabilities) assert.ok(all.has(capability), `возможность «${capability}» не найдена через analyze`);
});

test("обязательные случаи: вложенная стрелочная функция, createEffect, тернарный JSX, VirtualList, Show", context => {
  const root = project(context);
  // VirtualList отдельно: Button внутри children-функции — первая позиция возможности.
  clearScreens(root);
  const virtualOnly = analyzeScreens(context, root, { "230-virtual.tsx": virtualSource });
  assertSite(virtualOnly.usage, "virtualList", virtualSource, "<VirtualList");
  assertSite(virtualOnly.usage, "Button", virtualSource, "<button");
  // Остальные случаи одной партией: возможность фиксируется в первом экране по порядку.
  clearScreens(root);
  const rest: Record<string, string> = {};
  for (const [name, source] of Object.entries(batch2)) if (name !== "250-ternary.tsx" && name !== "230-virtual.tsx") rest[name] = source;
  const { usage } = analyzeScreens(context, root, rest);
  assertSite(usage, "timers", effectSource, "setTimeout(");
  assertSite(usage, "logFrame", nestedSource, "logFrame(");
  assertSite(usage, "useTranslation", translationSource, "useTranslation(");
  assertSite(usage, "Show", showSource, "<Show");
  assertSite(usage, "Image", showSource, "<img");
  // Тернарный JSX внутри onClick — отдельный разбор: logFrame больше нигде не встречается.
  clearScreens(root);
  const single = analyzeScreens(context, root, { "250-ternary.tsx": ternarySource });
  assertSite(single.usage, "logFrame", ternarySource, 'logFrame("a"');
});