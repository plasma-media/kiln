// KILN-41/3: any expression as the last statement of a handler or void-returning function
// must emit a Kotlin Unit-returning lambda/function, never () -> Unit? or () -> T.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-void-"));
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
  const kt = (pattern: RegExp) => readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => pattern.test(f)).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-41/3: void block handlers end with Unit so Kotlin never infers () -> Unit? or () -> T", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "Item.tsx": `
import { createSignal, delay } from "@plasma-media/kiln";
function num(): number { return 42; }
async function fetchNum(): Promise<number> { await delay(0); return 7; }
export function Item(props: { onFocus?: () => void; onBlur?: () => void; onClick?: () => void; flag: boolean; maybe?: string }) {
  const [n, setN] = createSignal(0);
  let x = 0;
  const side = (): number => { setN(n() + 1); return n(); };
  const sideBool = (): boolean => { setN(n() + 1); return true; };
  return (
    <div>
      <button onFocus={() => { setN(1); props.onFocus?.(); }}>{String(n())}</button>
      <button onFocus={() => props.onFocus?.()}>{String(n())}</button>
      <button onBlur={() => { num(); }}>{String(n())}</button>
      <button onClick={() => { props.flag && sideBool(); }}>{String(n())}</button>
      <button onClick={() => { props.flag ? side() : num(); }}>{String(n())}</button>
      <button onClick={() => { props.maybe ?? String(num()); }}>{String(n())}</button>
      <button onClick={() => { x = 1; }}>{String(x)}</button>
      <button onClick={async () => { await fetchNum(); }}>{String(n())}</button>
      <button onClick={() => { if (props.flag) { return props.onClick?.(); } }}>{String(n())}</button>
    </div>
  );
}
export function Home() { return <Item flag={true} />; }
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt(/Screen_Item\.kt$/);
  // Every void handler lambda (both `val __kiln_e_N = ...` and inline `onClick = ...`) must terminate with Unit.
  const handlerBlocks = [...code.matchAll(/(?:val __kiln_e_\d+ = |onClick = |invoke: suspend \(\) -> Unit = )(kilnFn_\d+@\{[\s\S]*?\n\}|\{[^\n]*\})/g)];
  assert.ok(handlerBlocks.length >= 8, `expected >= 8 handler lambdas, got ${handlerBlocks.length} in:\n${code}`);
  for (const [, lambda] of handlerBlocks) {
    assert.match(lambda, /\bUnit\s*\}$/, `handler lambda must end with Unit:\n${lambda}`);
  }
  // `return props.onClick?.()` inside a void lambda must not emit `return@kilnFn_N ...?.invoke()`.
  assert.doesNotMatch(code, /return@kilnFn_\d+ .*invoke\(\)/);
});

test("KILN-41/3: void functions returning optional-call value emit statement + bare return", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "m.ts": `
export function runVoid(cb?: () => void): void {
  return cb?.();
}
export const arrowVoid = (cb?: () => void): void => {
  return cb?.();
};
export const exprVoid = (cb?: () => void): void => cb?.();
`,
    "Home.tsx": `
import { runVoid, arrowVoid, exprVoid } from "./m";
export function Home() {
  runVoid();
  arrowVoid();
  exprVoid();
  return <p>{""}</p>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt(/MLogic\.kt$/);
  assert.doesNotMatch(code, /return(?:@kilnFn_\d+)?\s+cb\?\.invoke\(\)/);
  assert.match(code, /cb\?\.invoke\(\);\s*Unit\s*\}/);
});
