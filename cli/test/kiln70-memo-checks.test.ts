import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/paint-cover/", import.meta.url));

test("KILN-70: a memo is checked where the markup reads it, and only there", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-memo-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  writeFileSync(join(root, "src/screens/Cover.module.css"), ".root { display: flex; flex-direction: column; }\n.on { opacity: 0.5; }\n");
  writeFileSync(join(root, "src/screens/Cover.tsx"), `import { createEffect, createMemo, Match, Show, Switch } from "@plasma-media/kiln";
import styles from "./Cover.module.css";
export function Cover(props: { n: number; onPick: (value: string) => void }) {
  const styled = createMemo(() => props.n > 0);
  const helped = createMemo(() => "helped");
  const read = () => helped();
  const branch = createMemo(() => "branch");
  const matched = createMemo(() => props.n > 1);
  const effected = createMemo(() => "effect");
  const handled = createMemo(() => "handler");
  createEffect(() => effected(), value => { props.onPick(value); });
  return <div class={[styles.root, { [styles.on]: styled() }]}>
    <span>{read()}</span>
    <Show when={props.n > 2}><span>{branch()}</span></Show>
    <Switch><Match when={matched()}><button onClick={() => props.onPick(handled())} /></Match></Switch>
  </div>;
}
`);
  const out = join(root, "out");
  const result = build({ config: join(root, "kiln.config.json"), target: "compose", out });
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
  const file = readdirSync(out, { recursive: true, encoding: "utf8" }).find(name => name.endsWith("Screen_Cover.kt"))!;
  const kotlin = readFileSync(join(out, file), "utf8");
  const checks = [...kotlin.matchAll(/kilnUiMemosReady\(([^)]*)\)/g)].map(match => match[1]);
  // The component: its class and a `Match`; then the content of `Show`. What a function reads is probed.
  assert.deepEqual(checks, ["u_styled, u_matched", "u_branch"], kotlin);
  assert.match(kotlin, /if \(!kilnUiMemosReady\(u_styled, u_matched\)\) return/);
  assert.match(kotlin, /kilnUiMemosHadValue\(u_helped\) \|\| kilnUiProbe/);
  assert.doesNotMatch(kotlin, /kilnUiMemos\w+\([^)]*u_(effected|handled)/);
});
