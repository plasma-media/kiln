// KILN-41/2: no user identifier (prop, signal, local var, function, For param) may shadow
// Compose receiver members (DrawScope, GraphicsLayerScope, SemanticsPropertyReceiver, Density, BoxScope)
// or Compose imports (remember, key, Box, Column, Row, Modifier, Color, dp, sp, ...), and vice versa.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-shadow-"));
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
  const kt = () => readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => f.endsWith(".kt")).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-41/2: receiver lambdas use explicit this. and user identifiers in Ui_* are isolated from Compose scope", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "Card.module.css": `
.btn {
  display: flex;
  height: 40px;
  border-radius: 8px;
  background-color: #88aacc;
  color: #111118;
  opacity: 0.9;
  transform: translate(10px, 20%) scale(1.1);
  transform-origin: 10px 25%;
  transition: background-color 120ms ease-out;
}
.btn:hover { background-color: #cc8866; }
`,
    "helpers.ts": `
export function Box(): string { return "from-ts"; }
export function remember(): number { return 7; }
`,
    "Card.tsx": `
import { createSignal, For } from "@plasma-media/kiln";
import { Box, remember } from "./helpers";
import styles from "./Card.module.css";

function Color(): string { return "fn-color"; }

export function Card(props: {
  size?: string;
  modifier?: string;
  layoutDirection?: string;
  alpha?: number;
  density?: number;
  contentDescription?: string;
  dp?: number;
  rememberUpdatedState?: string;
}) {
  const [key, setKey] = createSignal(1);
  const [Modifier] = createSignal("m");
  const [heading] = createSignal("h");
  const [scaleX] = createSignal(2);
  const items = ["a", "b"];
  return (
    <div>
      <button
        class={styles.btn}
        aria-label={props.contentDescription}
        onClick={() => setKey(key() + 1)}
      >
        {(props.size ?? "") + (props.modifier ?? "") + (props.layoutDirection ?? "") + String(props.alpha ?? 0) + String(props.density ?? 0) + String(props.dp ?? 0) + (props.rememberUpdatedState ?? "") + String(key()) + Modifier() + heading() + String(scaleX()) + Box() + String(remember()) + Color()}
      </button>
      <h1>{heading()}</h1>
      <For each={items} keyed={x => x}>{(size, key) => <span class={styles.btn}>{size() + String(key())}</span>}</For>
    </div>
  );
}

export function Home() {
  return <Card size="sm" modifier="x" />;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  // 1. Explicit `this.` inside drawBehind, graphicsLayer, semantics
  assert.match(code, /\.drawBehind \{ this\.drawOutline\(RoundedCornerShape\(8\.dp\)\.createOutline\(this\.size, this\.layoutDirection, this\)/);
  assert.match(code, /\.graphicsLayer \{ [^}]*this\.alpha = /);
  assert.match(code, /\.semantics \{ this\.heading\(\) \}/);
  // 2. Ui_Card props are isolated (no duplicate `modifier` parameter, no bare `size` parameter)
  assert.match(code, /internal fun Ui_Card\(u_size:/);
  assert.match(code, /u_modifier: \(\) -> String\? = \{ null \}.*modifier: Modifier = Modifier/);
  // 3. Signals, For params, local functions, and imported helpers are isolated with `u_`
  assert.match(code, /val u_key: \(\) -> Double =/);
  assert.match(code, /val u_Modifier: \(\) -> String =/);
  assert.match(code, /private fun u_Color\(\): String/);
  assert.match(code, /val u_size = __item/);
  assert.match(code, /import kiln\.generated\.logic\.m_helpers\.Box as u_Box/);
  assert.match(code, /import kiln\.generated\.logic\.m_helpers\.remember as u_remember/);
  assert.match(code, /u_Box\(\)/);
  assert.match(code, /u_remember\(\)/);
  assert.match(code, /u_Color\(\)/);
  // 4. Screen_Card qualifies rememberUpdatedState and KilnScreenHost
  assert.match(code, /androidx\.compose\.runtime\.rememberUpdatedState\(rememberUpdatedState\)/);
});

test("KILN-41/2: a name used above its declaration is isolated as well", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "Forward.tsx": `
export function Forward() {
  const run = () => pick("a");
  function pick(id: string) { later(id); }
  const later = (id: string) => { id.length; };
  return <button onClick={() => run()}>{\`\${1}\`}</button>;
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = kt();
  assert.match(code, /\bu_pick\("a"\)/);
  assert.doesNotMatch(code, /(?<![\w.])(pick|later)\(/);
});
