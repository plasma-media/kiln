import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { lookupKotlinLocation, type KotlinSourceMap } from "@plasma-media/kiln-logic";
import { build } from "../src/index.ts";

const fixture = new URL("../../../fixtures/basic/", import.meta.url);
const require = createRequire(import.meta.url);
const solidPkg = require.resolve("solid-js/package.json", { paths: [new URL("../../../fixtures/web-app/", import.meta.url).pathname] });
const solid = await import(join(dirname(solidPkg), "dist/solid.js"));

function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-08a-r1-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const inputs = join(root, "inputs");
  cpSync(fixture, inputs, { recursive: true });
  return {
    inputs,
    home: join(inputs, "src/screens/Home.tsx"),
    config: join(inputs, "ui.kiln.config.json"),
    out: join(root, "out"),
  };
}

test("F1: Solid 2.0 createEffect re-runs apply/cleanup even when compute returns an equal value", () => {
  const log: [string, number][] = [];
  let dispose!: () => void;
  let setX!: (v: number) => void;
  solid.createRoot((d: () => void) => {
    dispose = d;
    const [x, s] = solid.createSignal(0);
    setX = s;
    solid.createEffect(() => { x(); return 42; }, (v: number) => {
      log.push(["apply", v]);
      return () => log.push(["cleanup", v]);
    });
  });
  solid.flush();
  setX(1);
  solid.flush();
  dispose();
  // Solid 2.0 runs apply twice even though compute returned 42 both times.
  // Compose EffectRead.equals deduplicates equal values in snapshotFlow, suppressing the second run.
  assert.deepEqual(log, [["apply", 42], ["cleanup", 42], ["apply", 42], ["cleanup", 42]]);
});

test("F2: Solid 2.0 runs owner onCleanup in LIFO order and ignores onCleanup inside apply; Compose emits kilnUi_onCleanup for conditional setup cleanup", context => {
  const order: string[] = [];
  let dispose!: () => void;
  solid.createRoot((d: () => void) => {
    dispose = d;
    solid.onCleanup(() => order.push("first"));
    solid.onCleanup(() => order.push("second"));
  });
  dispose();
  // Solid 2.0 runs cleanups in LIFO order; Compose KilnUiOwner.dispose uses linkedMapOf.values.forEach (FIFO).
  assert.deepEqual(order, ["second", "first"]);

  const applyLog: string[] = [];
  let dispose2!: () => void;
  solid.createRoot((d: () => void) => {
    dispose2 = d;
    const [x] = solid.createSignal(0);
    solid.createEffect(() => x(), () => {
      solid.onCleanup(() => applyLog.push("from-onCleanup"));
      return () => applyLog.push("from-return");
    });
  });
  solid.flush();
  dispose2();
  // Solid 2.0 only runs returned cleanup from apply; Compose KilnUiReactive.kt:153 binds effectCleanup during apply.
  assert.deepEqual(applyLog, ["from-return"]);

  const { home, config, out } = prepare(context);
  writeFileSync(home, [
    'import { Box, onCleanup } from "@plasma-media/kiln-primitives";',
    'export function Home(props: { active: boolean }) {',
    '  if (props.active) { onCleanup(() => {}); }',
    '  return <Box />;',
    '}',
  ].join("\n"));
  const result = build({ config, target: "compose", out });
  assert.deepEqual(result.diagnostics, []);
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  // Conditional onCleanup is not hoisted to owner.cleanup(...) and emits kilnUi_onCleanup(...),
  // which throws IllegalStateException("onCleanup requires a UI owner") at runtime.
  assert.match(kt, /kilnUi_onCleanup\(/);
  assert.doesNotMatch(kt, /kilnUiOwner\(\)/);
});

test("F3: Solid 2.0 flush() executes createEffect synchronously before code following flush()", () => {
  const log: [string, number][] = [];
  let dispose!: () => void;
  let setX!: (v: number) => void;
  solid.createRoot((d: () => void) => {
    dispose = d;
    const [x, s] = solid.createSignal(0);
    setX = s;
    solid.createEffect(() => x(), (v: number) => {
      log.push(["apply", v]);
      return () => log.push(["cleanup", v]);
    });
  });
  solid.flush();
  setX(1);
  solid.flush();
  log.push(["afterFlush", 1]);
  dispose();
  assert.deepEqual(log, [["apply", 0], ["cleanup", 0], ["apply", 1], ["afterFlush", 1], ["cleanup", 1]]);
});

test("F4: lookupKotlinLocation misattributes multiline nested expression pending(signal) in Screen_Trace.kt", context => {
  const { config, out } = prepare(context);
  const result = build({ config, target: "compose", out });
  assert.deepEqual(result.diagnostics, []);
  const ktPath = join(out, "compose/m_screens/m_Trace_2e_tsx/Screen_Trace.kt");
  const ktLines = readFileSync(ktPath, "utf8").split("\n");
  const map = JSON.parse(readFileSync(ktPath + ".map.json", "utf8")) as KotlinSourceMap;
  const rowIdx = ktLines.findIndex(line => line.includes("pending(signal)"));
  assert.ok(rowIdx >= 0, "expected pending(signal) in generated Screen_Trace.kt");
  const colIdx = ktLines[rowIdx].indexOf("pending(signal)");
  const mapped = lookupKotlinLocation(map, rowIdx + 1, colIdx + 1);
  // Trace.tsx line 46 has `await pending(signal);`, line 43 has `onClick={async (signal: AbortSignal) => {`.
  // Because lookupKotlinLocation sorts only by kotlinColumn (50 > 28) ignoring kotlinLine, it returns line 43!
  assert.equal(mapped?.file, "screens/Trace.tsx");
  assert.equal(mapped?.line, 43, "reproduces F4: maps inner pending(signal) on line 46 to outer lambda on line 43");
});

test("F5: merge default on nullable prop compiles without diagnostic and turns null into default in Compose", context => {
  const { home, config, out } = prepare(context);
  writeFileSync(home, [
    'import { Box, merge } from "@plasma-media/kiln-primitives";',
    'export function Home(props: { label?: string | null }) {',
    '  const m = merge({ label: "fallback" }, props);',
    '  return <Box title={m.label ?? ""} />;',
    '}',
  ].join("\n"));
  const result = build({ config, target: "compose", out });
  assert.deepEqual(result.diagnostics, []);
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.match(kt, /\(__kiln_prop_label\(\) \?: "fallback"\)/);
});

test("F6: static duplicate keys in <For each={[1, 1]}> without selector emit no K201 diagnostic", context => {
  const { home, config, out } = prepare(context);
  writeFileSync(home, [
    'import { For, Text } from "@plasma-media/kiln-primitives";',
    'export function Home() {',
    '  return <><For each={[1, 1]}>{item => <Text>{item}</Text>}</For><For each={[2, 2]} keyed={true}>{item => <Text>{item}</Text>}</For></>;',
    '}',
  ].join("\n"));
  const result = build({ config, target: "compose", out });
  const k201 = result.diagnostics.filter(d => d.code === "K201");
  assert.equal(k201.length, 0, "reproduces F6: neither default keyed nor keyed={true} triggers K201");
});

test("F7: primitives types allow Class falsy entries, explicit children prop, and For each={false}, which emitter rejects or miscompiles", context => {
  const { home, config, out } = prepare(context);
  writeFileSync(home, [
    'import { Box } from "@plasma-media/kiln-primitives";',
    'import styles from "./Home.module.css";',
    'export function Home() {',
    '  return <Box class={[styles.root, false]} children={<Box />} />;',
    '}',
  ].join("\n"));
  const result = build({ config, target: "compose", out });
  // TypeScript (tsrs) accepts both; emitter rejects `false` in `class` and `children` attribute with K127.
  assert.equal(result.diagnostics.filter(d => d.code === "KFR0001").length, 0);
  assert.equal(result.diagnostics.filter(d => d.code === "K127").length, 2);

  // For each={false} compiles through frontend without diagnostic, emitting invalid Kotlin `false.isNullOrEmpty()`.
  writeFileSync(home, [
    'import { For, Text } from "@plasma-media/kiln-primitives";',
    'export function Home() {',
    '  return <For each={false} keyed={(item: number) => item}>{item => <Text>{item()}</Text>}</For>;',
    '}',
  ].join("\n"));
  const forResult = build({ config, target: "compose", out });
  assert.deepEqual(forResult.diagnostics, []);
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.match(kt, /val __kiln_value_\d+ = false/);
  assert.match(kt, /if \(__kiln_value_\d+\.isNullOrEmpty\(\)\)/);
});

test("F8: calling a same-file component as a plain function bypasses K128 and emits non-existent Kotlin call", context => {
  const { home, config, out } = prepare(context);
  writeFileSync(home, [
    'import { Box } from "@plasma-media/kiln-primitives";',
    'function Sub(props: { label: string }) { return <Box title={props.label} />; }',
    'export function Home() {',
    '  Sub({ label: "x" });',
    '  return <Box />;',
    '}',
  ].join("\n"));
  const result = build({ config, target: "compose", out });
  assert.equal(result.diagnostics.filter(d => d.code === "K128").length, 0, "reproduces F8: no K128 for same-file component call");
  const kt = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.match(kt, /\bSub\(/);
  assert.match(kt, /internal fun Ui_Sub\(/);
});

test("F9: production Vite bundle source map duplicates screens/screens/ segment", () => {
  const dir = new URL("../../../fixtures/web-app/dist/assets/", import.meta.url);
  const mapFile = readdirSync(dir).find(f => f.endsWith(".js.map"));
  assert.ok(mapFile, "expected built web-app bundle map");
  const raw = JSON.parse(readFileSync(new URL(mapFile, dir), "utf8")) as { sources: string[] };
  assert.ok(raw.sources.some(s => s.endsWith("screens/screens/Home.tsx")),
    `expected duplicated path segment in ${JSON.stringify(raw.sources.filter(s => s.includes("Home.tsx")))}`);
});
