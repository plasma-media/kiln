import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { checkTarget, collectUsage, type TargetInput } from "../../core/target/index.ts";
import { foldPlatform } from "../../core/target/platform.ts";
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

// KILN-49: a type whose members are all numbers is a number, literal types included.
test("inline style and numeric attributes take number literal types", context => {
  const { result, input } = setup(context, {
    "N.tsx": [
      'import { createMemo, createSignal } from "@plasma-media/kiln";',
      "const BASE = 16;",
      "const AS = 12 as const;",
      "function Sizes(props: { size?: 14 | 20; wide: boolean; items: string[] }) {",
      "  const [s] = createSignal<14 | 20>(14);",
      "  const m = createMemo(() => props.wide ? 14 as const : 20 as const);",
      "  return <div>",
      "    <div style={{ width: `${BASE}px`, height: `${AS}%` }} />",
      "    <div style={{ width: `${props.size ?? 20}px`, height: `${props.wide ? 14 : BASE}px` }} />",
      "    <div style={{ width: `${s()}px`, height: `${m()}px` }} />",
      "    <VirtualList items={props.items} keyed={item => item} itemSize={props.size ?? BASE} estimatedItemSize={AS} overscan={props.wide ? 1 : 2}>",
      "      {item => <p>{item()}</p>}",
      "    </VirtualList>",
      "  </div>;",
      "}",
      'export function N() { return <Sizes wide={true} items={["a"]} />; }',
      "",
    ].join("\n").replace('createSignal }', 'createSignal, VirtualList }'),
  });
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
  assert.deepEqual(checkTarget(compose, input), []);
  assert.deepEqual(checkTarget(dom, input), []);
  const kt = String([...compose.emit(input).entries()].find(([k]) => k.endsWith("Screen_N.kt"))?.[1] ?? "");
  assert.equal(kt.match(/kilnDynamicSize/g)?.length, 3);
  dom.emit(input);
});

test("inline style rejects a size which may be absent or a string, at the expression", context => {
  for (const [name, type] of [["optional", "size?: 14 | 20"], ["undefined", "size: number | undefined"],
    ["null", "size: 14 | null"], ["string", "size: 14 | string"], ["strings", 'size: "14"']]) {
    const line = "  return <div style={{ width: `${props.size}px` }} />;";
    const { result } = setup(context, {
      "A.tsx": `export function A(props: { ${type} }) {\n${line}\n}\n`,
    });
    const found = result.diagnostics.filter(d => d.level === "error" && /must be a number/.test(d.message));
    assert.deepEqual(found.map(d => [d.code, d.line, d.column]), [["K127", 2, line.indexOf("props.size") + 1]],
      `${name}: ${JSON.stringify(result.diagnostics)}`);
  }
});

// KILN-49: the folding of the platform edits the source inside the template; the wrapper of the size must not.
test("a platform choice in an inline size builds for every web platform and keeps its branch", context => {
  const forms: [string, Record<"web" | "tizen" | "webos", number>][] = [
    ['usePlatform() === "web" ? a : b', { web: 10, tizen: 20, webos: 20 }],
    ['usePlatform() === "web" ? 11 : 22', { web: 11, tizen: 22, webos: 22 }],
    ['(usePlatform() === "tizen" ? a : b)', { web: 20, tizen: 10, webos: 20 }],
    ['usePlatform() === "web" ? a : usePlatform() === "tizen" ? b : 30', { web: 10, tizen: 20, webos: 30 }],
    ['usePlatform() === "web" ? (usePlatform() !== "tizen" ? a : 0) : b + 1', { web: 10, tizen: 21, webos: 21 }],
    ['(usePlatform() === "webos" ? a : b) + 1', { web: 21, tizen: 21, webos: 11 }],
    ['usePlatform() === "web" && on() ? a : b', { web: 10, tizen: 20, webos: 20 }],
    ["useTvMode()() ? a : b", { web: 20, tizen: 10, webos: 10 }],
  ];
  const { result, input } = setup(context, {
    "P.tsx": [
      'import { createSignal, usePlatform, useTvMode } from "@plasma-media/kiln";',
      "export function P() {",
      "  const [on] = createSignal(true);",
      "  const a: number = 10, b: number = 20;",
      "  return <div>",
      ...forms.map(([form]) => `    <div style={{ width: \`\${${form}}px\` }} />`),
      "  </div>;",
      "}",
      "",
    ].join("\n"),
  });
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
  for (const platform of ["web", "tizen", "webos"] as const) {
    const folded = foldPlatform(input, platform, platform === "web" ? undefined : true);
    const out = String([...dom.emit(folded).entries()].find(([k]) => k.endsWith("P.tsx"))?.[1] ?? "");
    const styles = [...out.matchAll(/style=\{(\{.*?\})\} \/>/g)].map(match => match[1]);
    assert.equal(styles.length, forms.length, out);
    for (const [at, style] of styles.entries()) {
      const read = new Function("a", "b", "on", "useTvMode", `return ${style};`);
      const { width } = read(10, 20, () => true, () => () => false) as { width: string };
      assert.equal(width, `${forms[at][1][platform]}px`, `${platform}: ${forms[at][0]}\n${style}`);
    }
    // Only the branch of the platform is left.
    assert.doesNotMatch(styles.join(), /usePlatform/, platform);
  }
});
