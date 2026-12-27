import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { lookupKotlinLocation, type KotlinSourceMap } from "@plasma-media/kiln-target-compose/emit/source-map";
import { build } from "../src/index.ts";

const fixture = new URL("../../fixtures/basic/", import.meta.url);
const dom = "dom/ui/screens/Home.tsx";
const compose = "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt";

function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-ui-tests-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const inputs = join(root, "inputs");
  cpSync(fixture, inputs, { recursive: true });
  return {
    source: join(inputs, "src/screens/Home.tsx"),
    config: join(inputs, "ui.kiln.config.json"),
    out: join(root, "out"),
  };
}

for (const eol of ["\n", "\r\n"]) test(`UI maps authored UTF-16 spans with ${eol.length === 1 ? "LF" : "CRLF"}`, context => {
  const { source, config, out } = prepare(context);
  const original = readFileSync(source, "utf8").replaceAll("\n", eol);
  writeFileSync(source, original);
  const sourceLine = original.split(eol).findIndex(line => line.includes("Ё😀"));
  const line = original.split(eol)[sourceLine];
  const authored = [...line.matchAll(/props\.label/g)].map(match => match.index);
  assert.equal(authored.length, 3);
  for (const target of ["compose", "dom"] as const) {
    const result = build({ config, target, out });
    assert.deepEqual(result.diagnostics, []);
    const file = target === "dom" ? dom : compose;
    const generated = readFileSync(join(out, file), "utf8");
    if (target === "compose") {
      const map = JSON.parse(readFileSync(join(out, file + ".map.json"), "utf8")) as KotlinSourceMap;
      const matches = generated.split("\n").flatMap((code, row) => {
        const col = code.indexOf("__kiln_prop_label()");
        return col < 0 ? [] : [lookupKotlinLocation(map, row + 1, col + 1)];
      });
      assert.equal(matches.length, 3);
      assert.deepEqual(matches.map(location => [location?.file, location?.line, location?.column])
        .sort((a, b) => Number(a[2]) - Number(b[2])),
      authored.map(column => ["screens/Home.tsx", sourceLine + 1, column + 1]));
      assert.equal(lookupKotlinLocation(map, 1, 1), undefined);
    } else {
      const v3 = JSON.parse(readFileSync(join(out, file + ".map"), "utf8"));
      assert.deepEqual(v3.sourcesContent, [original]);
      const map = new SourceMap({ ...v3, sourceRoot: "" });
      const generatedLines = generated.split("\n");
      const row = generatedLines.findIndex(line => line.includes("Ё😀"));
      const positions = [...generatedLines[row].matchAll(/props\.label/g)].map(match => match.index);
      assert.deepEqual(positions.map(column => {
        const mapped = map.findEntry(row, column);
        assert.ok("originalSource" in mapped);
        return [mapped.originalSource, mapped.originalLine, mapped.originalColumn];
      }), authored.map(column => ["Home.tsx", sourceLine, column]));
    }
  }
});

test("diagnoses dialect boundaries and duplicate static keys at authored positions", context => {
  const { source, config, out } = prepare(context);
  const text = [
    'import { For } from "@plasma-media/kiln";',
    'import { Label } from "./Label";',
    'export function Bad() {',
    '  const Dynamic = Box;',
    '  Label({ label: "" });',
    '  return <><Dynamic /><div missing /><For each={[1, 1]} keyed={item => item}>{item => <div aria-label={String(item())} />}</For></>;',
    '}',
  ].join("\n");
  writeFileSync(source, text);
  const { diagnostics, manifest } = build({ config, target: "compose", out });
  assert.equal(manifest, undefined);
  const k = diagnostics.filter(diagnostic => /^K\d{3}$/.test(diagnostic.code));
  assert.deepEqual(k.map(diagnostic => diagnostic.code).sort(), ["K126", "K127", "K128", "K201"]);
  assert.deepEqual(k.map(diagnostic => text.slice(diagnostic.span!.start, diagnostic.span!.end).split(" ")[0]).sort(),
    ["<For", "Dynamic", "Label", "missing"]);
});

test("KILN-08a-R1 regressions: F2 conditional onCleanup, F4 multiline span, F5 nullable merge, F6 For without selector, F7 primitives, F8 same-file component", context => {
  const { source, config, out } = prepare(context);

  // F4: multiline nested expression pending(signal) in Trace.tsx maps to line 43, not outer lambda line 40.
  const baseBuild = build({ config, target: "compose", out });
  assert.deepEqual(baseBuild.diagnostics, []);
  const traceKtPath = join(out, "compose/m_screens/m_Trace_2e_tsx/Screen_Trace.kt");
  const traceLines = readFileSync(traceKtPath, "utf8").split("\n");
  const traceMap = JSON.parse(readFileSync(traceKtPath + ".map.json", "utf8")) as KotlinSourceMap;
  const pendingRow = traceLines.findIndex(line => line.includes("u_pending(u_signal)"));
  assert.ok(pendingRow >= 0);
  const pendingCol = traceLines[pendingRow].indexOf("u_pending(u_signal)");
  const mappedPending = lookupKotlinLocation(traceMap, pendingRow + 1, pendingCol + 1);
  assert.equal(mappedPending?.file, "screens/Trace.tsx");
  assert.equal(mappedPending?.line, 43);

  // F2: conditional onCleanup in component body wraps setup with kilnUiOwner().withActive.
  writeFileSync(source, [
    'import { onCleanup, untrack } from "@plasma-media/kiln";',
    'export function Home(props: { active: boolean }) {',
    '  if (untrack(() => props.active)) { onCleanup(() => {}); }',
    '  return <div />;',
    '}',
  ].join("\n"));
  const f2 = build({ config, target: "compose", out });
  assert.deepEqual(f2.diagnostics, []);
  const f2Kt = readFileSync(join(out, compose), "utf8");
  assert.match(f2Kt, /kilnUiOwner\(\)/);
  assert.match(f2Kt, /\.enter\(\)/);

  // F5: merge default on nullable prop is rejected with KLOG0019 and ?? hint.
  writeFileSync(source, [
    'import { merge } from "@plasma-media/kiln";',
    'export function Home(props: { label?: string | null }) {',
    '  const m = merge({ label: "fallback" }, props);',
    '  return <div aria-label={m.label ?? ""} />;',
    '}',
  ].join("\n"));
  const f5 = build({ config, target: "compose", out });
  const klog19 = f5.diagnostics.filter(d => d.code === "KLOG0019");
  assert.equal(klog19.length, 1);
  assert.match(klog19[0].message, /\?\?/);

  // F6: static duplicate keys in <For> without selector and with keyed={true} both emit K201.
  writeFileSync(source, [
    'import { For } from "@plasma-media/kiln";',
    'export function Home() {',
    '  return <><For each={[1, 1]}>{item => <span>{item}</span>}</For><For each={[2, 2]} keyed={true}>{item => <span>{item}</span>}</For></>;',
    '}',
  ].join("\n"));
  const f6 = build({ config, target: "compose", out });
  assert.equal(f6.diagnostics.filter(d => d.code === "K201").length, 2);

  // F7: narrowed Class and For.each reject false via tsrs; explicit children prop compiles cleanly.
  writeFileSync(source, [
    '',
    'import styles from "./Home.module.css";',
    'export function Home() {',
    '  return <div class={[styles.root]} children={<div />} />;',
    '}',
  ].join("\n"));
  const f7Ok = build({ config, target: "compose", out });
  assert.deepEqual(f7Ok.diagnostics, []);

  writeFileSync(source, [
    'import { For } from "@plasma-media/kiln";',
    'export function Home() {',
    '  return <For each={false as any} keyed={(item: number) => item}>{item => <span>{item()}</span>}</For>;',
    '}',
  ].join("\n"));
  const f7For = build({ config, target: "compose", out });
  assert.ok(f7For.diagnostics.length > 0);

  // F8: calling same-file component as plain function emits K128.
  writeFileSync(source, [
    '',
    'function Sub(props: { label: string }) { return <div aria-label={props.label} />; }',
    'export function Home() {',
    '  Sub({ label: "x" });',
    '  return <div />;',
    '}',
  ].join("\n"));
  const f8 = build({ config, target: "compose", out });
  assert.equal(f8.diagnostics.filter(d => d.code === "K128").length, 1);
});

test("UI golden Kotlin and Oxc/Solid JavaScript compile from the same fixture", async context => {
  const { transform } = await import("@solidjs/compiler");
  const { stripTypeScriptTypes } = await import("node:module");
  const { config, out } = prepare(context);
  const goldenDir = new URL("golden/ui/", import.meta.url);
  for (const target of ["compose", "dom"] as const) {
    const { manifest, diagnostics } = build({ config, target, out });
    assert.deepEqual(diagnostics, []);
    const paths = manifest!.outputs.filter(file => target === "compose"
      ? file.startsWith("compose/m_screens/") && file.endsWith(".kt")
      : file.startsWith("dom/") && file.endsWith(".tsx"));
    assert.equal(paths.length, target === "compose" ? 4 : 6);
    for (const path of paths) {
      const source = readFileSync(join(out, path), "utf8");
      const file = path.split("/").at(-1)!;
      const code = (target === "dom"
        ? stripTypeScriptTypes(transform(source.replace(/\/\/# sourceMappingURL=.*\n$/, ""), {
          filename: path, generate: "dom", dev: false,
        }).code) : source).replace(/[ \t]+$/gm, "");
      const golden = new URL(file.replace(/\.tsx$/, ".mjs"), goldenDir);
      if (process.env.KILN_UPDATE_UI_GOLDENS === "1") writeFileSync(golden, code);
      else assert.equal(code, readFileSync(golden, "utf8"), file);
    }
  }
});

test("Image primitive compiles onLoad and onError for both Compose and DOM", context => {
  const { config, out } = prepare(context);
  const screenPath = join(out, "../inputs/src/screens/ImageCard.tsx");
  writeFileSync(screenPath, `
import { createSignal } from "@plasma-media/kiln";
export function ImageCard(props: { url: string; alt: string }) {
  const [loaded, setLoaded] = createSignal(false);
  return <img src={props.url} alt={loaded() ? props.alt : ""} onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />;
}
`);
  for (const target of ["compose", "dom"] as const) {
    const { manifest, diagnostics } = build({ config, target, out });
    assert.deepEqual(diagnostics, []);
    const file = manifest!.outputs.find(p => p.includes("ImageCard") && (target === "compose" ? p.endsWith(".kt") : p.endsWith(".tsx")));
    assert.ok(file, `Expected ImageCard output for ${target}`);
    const code = readFileSync(join(out, file!), "utf8");
    if (target === "compose") {
      assert.match(code, /KilnImageContent\(/);
      assert.match(code, /onLoad =/);
      assert.match(code, /onError =/);
      assert.doesNotMatch(code, /kilnUiNode|LayoutNode|KilnUiRule/);
    } else {
      assert.match(code, /<img data-kiln-ui=""/);
      assert.match(code, /onLoad=/);
      assert.match(code, /onError=/);
    }
  }
});

test("KLOG0022 rejects async work in focus/lifecycle handlers and createEffect, keeps onClick", context => {
  const { source, config, out } = prepare(context);
  // onFocus with an async handler is rejected with KLOG0022.
  writeFileSync(source, [
    '',
    'export function Home() {',
    '  return <div aria-label={"t"}><button onFocus={async () => { }}>{"t"}</button></div>;',
    '}',
  ].join("\n"));
  const focus = build({ config, target: "compose", out });
  const k22Focus = focus.diagnostics.filter(d => d.code === "KLOG0022");
  assert.equal(k22Focus.length, 1);
  assert.match(k22Focus[0].message, /onFocus/);

  // onClick keeps compiling with an async handler (no KLOG0022).
  writeFileSync(source, [
    '',
    'async function load(): Promise<string> { return "x"; }',
    'export function Home() {',
    '  return <div aria-label={"t"}><button onClick={async () => { await load(); }}>{"t"}</button></div>;',
    '}',
  ].join("\n"));
  const click = build({ config, target: "compose", out });
  assert.equal(click.diagnostics.filter(d => d.code === "KLOG0022").length, 0);

  // createEffect with an async apply is rejected with KLOG0022.
  writeFileSync(source, [
    'import { createEffect } from "@plasma-media/kiln";',
    'async function load(): Promise<string> { return "x"; }',
    'export function Home() {',
    '  createEffect(() => 1, async (v) => { await load(); });',
    '  return <div aria-label={"t"} />;',
    '}',
  ].join("\n"));
  const effect = build({ config, target: "compose", out });
  const k22Effect = effect.diagnostics.filter(d => d.code === "KLOG0022");
  assert.equal(k22Effect.length, 1);
  assert.match(k22Effect[0].message, /createEffect/);
});

// KILN-15-R1 P2-4: пропуски и ложные срабатывания KLOG0022.

test("KLOG0022 detects onFocus={asyncFnRef} (ссылка на async-функцию)", context => {
  const { source, config, out } = prepare(context);
  writeFileSync(source, [
    '',
    'async function load(): Promise<string> { return "x"; }',
    'export function Home() {',
    '  return <div aria-label={"t"}><button onFocus={load}>{"t"}</button></div>;',
    '}',
  ].join("\n"));
  const res = build({ config, target: "compose", out });
  const k22 = res.diagnostics.filter(d => d.code === "KLOG0022");
  assert.equal(k22.length, 1, `ожидался KLOG0022 для onFocus={load}, получено: ${JSON.stringify(res.diagnostics)}`);
  assert.match(k22[0].message, /onFocus/);
});

test("KLOG0022 detects call typed Promise<T> | undefined", context => {
  const { source, config, out } = prepare(context);
  writeFileSync(source, [
    '',
    'function maybeLoad(): Promise<string> | undefined { return undefined; }',
    'export function Home() {',
    '  return <div aria-label={"t"}><button onFocus={() => { maybeLoad(); }}>{"t"}</button></div>;',
    '}',
  ].join("\n"));
  const res = build({ config, target: "compose", out });
  const k22 = res.diagnostics.filter(d => d.code === "KLOG0022");
  assert.equal(k22.length, 1, `ожидался KLOG0022 для вызова Promise<string>|undefined, получено: ${JSON.stringify(res.diagnostics)}`);
});

test("KLOG0022 does not false-positive on async declaration that is never called", context => {
  const { source, config, out } = prepare(context);
  writeFileSync(source, [
    '',
    'export function Home() {',
    '  return <div aria-label={"t"}><button onFocus={() => { const f = async () => {}; }}>{"t"}</button></div>;',
    '}',
  ].join("\n"));
  const res = build({ config, target: "compose", out });
  const k22 = res.diagnostics.filter(d => d.code === "KLOG0022");
  assert.equal(k22.length, 0, `ложное срабатывание KLOG0022 на необъявленный вызов: ${JSON.stringify(res.diagnostics)}`);
});

test("timer component emits clearAll-on-unmount cleanup for DOM", context => {
  const { source, config, out } = prepare(context);
  writeFileSync(source, [
    'import type { HomeProps as Props } from "@model/types";',
    '',
    'export function Home(props: Props) {',
    '  const id = setTimeout(() => {}, 700);',
    '  clearTimeout(id);',
    '  return <div aria-label={props.label}><button>{props.label}</button></div>;',
    '}',
  ].join("\n"));
  const res = build({ config, target: "dom", out });
  assert.deepEqual(res.diagnostics, []);
  const code = readFileSync(join(out, dom), "utf8");
  assert.match(code, /createKilnTimers/);
  assert.match(code, /onCleanup\(\(\) => __kiln_timers\.clearAll\(\)\)/);
});

test("diagnoses deprecated internal Kiln imports with KFR0006 and hint", context => {
  const { source, config, out } = prepare(context);
  writeFileSync(source, [
    'import { Box } from "@plasma-media/kiln-primitives";',
    'export function Home() { return <div />; }',
  ].join("\n"));
  const uiRes = build({ config, target: "compose", out });
  const kfr = uiRes.diagnostics.filter(d => d.code === "KFR0006");
  assert.equal(kfr.length, 1);
  assert.match(kfr[0].message, /@plasma-media\/kiln/);
});

test("KILN-56: onContextMenu is synchronous, belongs to <button> and passes through a component prop", context => {
  const { source, config, out } = prepare(context);
  const screen = (...lines: string[]) => {
    writeFileSync(source, lines.join("\n"));
    return build({ config, target: "compose", out }).diagnostics;
  };
  const home = (body: string) => ["", "async function load(): Promise<string> { return \"x\"; }",
    `export function Home() {`, `  return <div aria-label={"t"}>${body}</div>;`, "}"];
  for (const handler of ["{async () => {}}", "{load}", "{() => { load(); }}"]) {
    const found = screen(...home(`<button onContextMenu=${handler}>{"t"}</button>`)).filter(d => d.code === "KLOG0022");
    assert.equal(found.length, 1, handler);
    assert.match(found[0].message, /onContextMenu/);
  }
  const elsewhere = screen(...home(`<div onContextMenu={() => {}}>{"t"}</div>`)).filter(d => d.code === "K127");
  assert.equal(elsewhere.length, 1);
  assert.match(elsewhere[0].message, /only <button> takes onContextMenu/);
  assert.equal(elsewhere[0].line, 4);

  const card = ["", "function Card(props: { menu: () => void }) {",
    "  return <button onContextMenu={props.menu} />;", "}",
    "export function Home() {", "  return <Card menu={() => {}} />;", "}"];
  writeFileSync(source, card.join("\n"));
  for (const target of ["compose", "dom"] as const) {
    const { manifest, diagnostics } = build({ config, target, out });
    assert.deepEqual(diagnostics, []);
    const code = manifest!.outputs.filter(p => p.endsWith(".kt") || p.endsWith(".tsx"))
      .map(p => readFileSync(join(out, p), "utf8")).join("\n");
    assert.match(code, target === "compose" ? /onContextMenu = / : /<__kilnContextButton/);
  }
});

test("KILN-59: checks button handlers and key names, and emits media registration at the caller", context => {
  const { source, config, out } = prepare(context);
  const importLine = 'import { useKeyHandler } from "@plasma-media/kiln";';
  const compile = (body: string, setup = "", platform = "tizen") => {
    writeFileSync(source, `${importLine}\n${setup}\nexport function Home() {\n  ${body}\n}\n`);
    return build({ config, target: "dom", platform, out });
  };
  for (const name of ["onKeyDown", "onKeyUp"]) {
    const async = compile(`return <button ${name}={async () => {}} />;`);
    assert.ok(async.diagnostics.some(d => d.code === "KLOG0022" && d.line === 4 && d.message.includes(name)));
    const elsewhere = compile(`return <div ${name}={() => {}} />;`);
    assert.ok(elsewhere.diagnostics.some(d => d.code === "K127" && d.line === 4 && d.message.includes(name)));
  }
  const typo = compile('useKeyHandler(event => event.key === "MediaPlayPauze"); return <div />;');
  assert.ok(typo.diagnostics.some(d => d.message.includes("TS2367") && d.line === 4));
  const used = compile(
    'useKeyHandler(event => event.key === toggle, 2); useKeyHandler(() => false); return <div />;',
    'const toggle = "MediaPlayPause";',
  );
  assert.deepEqual(used.diagnostics, []);
  const code = readFileSync(join(out, dom), "utf8");
  assert.match(code, /useKeyHandler\(event => event\.key === toggle, 2, \["MediaPlayPause"\]\)/);
  assert.match(code, /useKeyHandler\(\(\) => false\)/);
  const unused = compile('return <button onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />;');
  assert.deepEqual(unused.diagnostics, []);
  assert.match(readFileSync(join(out, dom), "utf8"), /keys=\{\[\]\}/);
  const normal = compile("return <button />;");
  assert.deepEqual(normal.diagnostics, []);
  assert.ok(!normal.manifest!.outputs.includes("dom/ui-keys.tsx"));
});
