// KILN-41/R3: no user-declared type name (interface, type alias, union & variants, generic param,
// component props type) may shadow Kotlin stdlib, Compose, or app.kiln.runtime/logic types in
// either .ts logic files or .tsx screen files; components named Box/Text/Modifier/Color also work.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-r3-types-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const compose = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(out, "compose") });
  const dom = build({ config: join(root, "kiln.config.json"), target: "dom", out: join(out, "dom") });
  const ktFiles = new Map<string, string>();
  if (compose.manifest) {
    for (const f of readdirSync(join(out, "compose"), { recursive: true }).map(String)) {
      if (f.endsWith(".kt")) ktFiles.set(f, readFileSync(join(out, "compose", f), "utf8"));
    }
  }
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    ktFiles,
    allKt: () => [...ktFiles.values()].join("\n"),
  };
}

test("KILN-41/R3: probe types (Color, Modifier, Pair, Alignment in .ts; Box, Dp in .tsx) do not shadow Compose or Kotlin types", context => {
  const { composeErrors, domErrors, allKt } = compile(context, {
    "styles.module.css": `
.pageRoot { display: flex; flex-direction: column; background-color: #111111; }
.box { background-color: #ff0000; padding: 8px; color: #ffffff; }
`,
    "shapes.ts": `
export interface Color { size: number; name: string }
export interface Modifier { alpha: number }
export interface Pair { first: string }
export type Alignment = { kind: "left"; x: number } | { kind: "right"; y: number };
export function make(n: number): Color { return { size: n, name: "n" }; }
export function both(a: number, b: number): Pair { [a, b] = [b, a]; return { first: \`\${a}\${b}\` }; }
`,
    "App.tsx": `
import { For, createSignal } from "@plasma-media/kiln";
import styles from "./styles.module.css";
import { both, make, type Alignment, type Color, type Modifier } from "./shapes";

interface Box { width: number }
interface Dp { value: number }

export function RootScreen(props: { color: Color; mod: Modifier; at: Alignment; boxes: Box[] }) {
  const [box, setBox] = createSignal<Box>({ width: 1 });
  const dp: Dp = { value: 2 };
  return (
    <main class={styles.pageRoot}>
      <button class={styles.box} onClick={() => setBox({ width: box().width + dp.value })}>
        {\`\${props.color.name} \${props.mod.alpha} \${make(1).size} \${both(1, 2).first} \${props.at.kind} \${box().width}\`}
      </button>
      <For each={props.boxes}>{(item) => <p>{item.width}</p>}</For>
    </main>
  );
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = allKt();
  // User types must be prefixed with T_ so they never shadow Color, Modifier, Pair, Alignment, Box, Dp.
  assert.doesNotMatch(code, /\bdata class (Color|Modifier|Pair|Box|Dp)\b/);
  assert.doesNotMatch(code, /\bsealed interface Alignment\b/);
  assert.match(code, /\bdata class T_Color\b/);
  assert.match(code, /\bdata class T_Modifier\b/);
  assert.match(code, /\bdata class T_Pair\b/);
  assert.match(code, /\bsealed interface T_Alignment\b/);
  assert.match(code, /\bdata class T_Box\b/);
  assert.match(code, /\bdata class T_Dp\b/);
  // Public Screen_RootScreen keeps declared parameter names.
  assert.match(code, /fun Screen_RootScreen\(color: T_Color, mod: T_Modifier, at: T_Alignment, boxes: MutableList<T_Box>\)/);
});

test("KILN-41/R3: Kotlin stdlib, runtime, generic type params, and components named Box/Text/Modifier/Color are isolated", context => {
  const { composeErrors, domErrors, allKt } = compile(context, {
    "styles.module.css": `.root { display: flex; flex-direction: column; }\n`,
    "types.ts": `
export interface String { v: string }
export interface Int { v: number }
export interface Double { v: number }
export interface Boolean { v: boolean }
export interface List { v: number[] }
export interface MutableList { v: number[] }
export interface Map { v: string }
export interface Set { v: string }
export interface Any { v: string }
export interface Unit { v: number }
export interface Throwable { v: string }
export interface Result { v: number }
export interface Comparator { v: number }
export interface Error { v: string }
export interface KilnRouter { v: string }
export interface KilnScreenHost { v: string }
export type Direction = "up" | "down";
export function identity<Color>(x: Color): Color { return x; }
export function useAll(s: String, u: Unit, r: Result, d: Direction): string {
  return identity<string>(s.v) + \`\${u.v + r.v}\` + d;
}
`,
    "App.tsx": `
import styles from "./styles.module.css";
import { useAll, type String, type Unit, type Result, type Direction } from "./types";

function Box(props: { label: string }) { return <span>{props.label}</span>; }
function Text(props: { label: string }) { return <span>{props.label}</span>; }
function Modifier(props: { label: string }) { return <span>{props.label}</span>; }
function Color(props: { label: string }) { return <span>{props.label}</span>; }

export function Screen(props: { s: String; u: Unit; r: Result; d: Direction }) {
  const msg = () => useAll(props.s, props.u, props.r, props.d);
  return (
    <div class={styles.root}>
      <Box label={msg()} />
      <Text label={msg()} />
      <Modifier label={msg()} />
      <Color label={msg()} />
    </div>
  );
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = allKt();
  for (const name of ["String", "Int", "Double", "Boolean", "List", "MutableList", "Map", "Set", "Any", "Unit", "Throwable", "Result", "Comparator", "Error", "KilnRouter", "KilnScreenHost"]) {
    assert.doesNotMatch(code, new RegExp(`\\bdata class ${name}\\b`), `${name} must not be emitted unprefixed`);
    assert.match(code, new RegExp(`\\bdata class T_${name}\\b`), `expected T_${name}`);
  }
  // Generic type parameter <Color> must be emitted as <T_Color>.
  assert.match(code, /fun <T_Color> identity\(x: T_Color\): T_Color/);
  // Components named Box/Text/Modifier/Color are emitted as Ui_Box/Ui_Text/Ui_Modifier/Ui_Color.
  assert.match(code, /fun Ui_Box\(/);
  assert.match(code, /fun Ui_Text\(/);
  assert.match(code, /fun Ui_Modifier\(/);
  assert.match(code, /fun Ui_Color\(/);
});
