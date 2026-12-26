/**
 * KILN-47: a component with no root element of its own. Where it cannot be right it is a build error.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "kiln-component-roots-"));
cpSync(fixture, root, { recursive: true });
test.after(() => rmSync(root, { force: true, recursive: true }));

writeFileSync(join(root, "src/screens/Home.module.css"), [
  ".page { display: flex; flex-direction: column; align-items: center; }",
  ".holder { display: flex; position: relative; width: 200px; height: 100px; }",
  ".pinned { display: flex; position: absolute; left: 0; top: 0; }",
  ".box { display: flex; width: 20px; height: 20px; }",
].join("\n"));

function compile(components: string, body: string) {
  writeFileSync(join(root, "src/screens/Home.tsx"), [
    'import { Show, createSignal } from "@plasma-media/kiln";',
    'import type { Children } from "@plasma-media/kiln";',
    'import s from "./Home.module.css";',
    components,
    "export function Home() {",
    "  const [on] = createSignal(true);",
    `  return <div class={s.page}>${body}</div>;`,
    "}",
  ].join("\n"));
  const result = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(root, "out") });
  return result.diagnostics.filter(item => item.level === "error");
}
const messages = (components: string, body: string) => compile(components, body).map(item => item.message);

test("roots both in flow and absolute are an error at the call", () => {
  const two = "function Two() { return <><div class={s.box} /><div class={s.pinned} /></>; }";
  const [error, ...rest] = compile(two, "<Two />");
  assert.equal(error.code, "KCSS0027");
  assert.match(error.message, /<Two> has roots both in flow and `position: absolute`/);
  assert.equal(error.line, 7);
  assert.deepEqual(rest, []);
  const branches = "function Or(props: { on: boolean }) { return <Show when={props.on} fallback={<div class={s.box} />}>" +
    "<div class={s.pinned} /></Show>; }";
  assert.match(messages(branches, "<Or on={on()} />").join(), /both in flow and/);
  const through = "function Outer() { return <Two />; }";
  assert.match(messages(`${two}\n${through}`, "<Outer />").join(), /<Outer> has roots both/);
});

test("absolute roots alone build, also through children with no element around", () => {
  const pinned = "function Pinned(props: { on: boolean }) { return <Show when={props.on}><div class={s.pinned} /></Show>; }";
  assert.deepEqual(messages(pinned, "<div class={s.holder}><Pinned on={on()} /></div>"), []);
  const pass = "function Pass(props: { children?: Children }) { return <>{props.children}</>; }";
  assert.deepEqual(messages(pass, "<div class={s.holder}><Pass><div class={s.pinned} /></Pass></div>"), []);
  const holder = "function Holder(props: { children?: Children }) { return <div class={s.holder}>{props.children}</div>; }";
  assert.match(messages(holder, "<Holder><div class={s.pinned} /></Holder>").join(), /passed as `children`/);
});

test("a component which calls itself at its root builds one function per kind of parent", () => {
  const list = "function Chain(props: { left: number }) { return <Show when={props.left > 0}>" +
    "<div class={s.box} /><Chain left={props.left - 1} /></Show>; }";
  assert.deepEqual(messages(list, "<Chain left={3} />"), []);
  const kotlin = readFileSync(join(root, "out/compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.deepEqual(kotlin.match(/fun ColumnScope\.Ui\d+_Chain/g), ["fun ColumnScope.Ui1_Chain"]);
});

test("an absolute root drawn below its siblings is, through a component too", () => {
  writeFileSync(join(root, "src/screens/Home.module.css"), [
    ".page { display: flex; flex-direction: column; }",
    ".holder { display: flex; position: relative; }",
    ".under { display: flex; position: absolute; left: 0; top: 0; width: 100px; height: 40px; z-index: -1; }",
    ".box { display: flex; width: 20px; height: 20px; }",
  ].join("\n"));
  const layered = (components: string, child: string) => {
    assert.deepEqual(messages(components, `<div class={s.holder}>${child}<div class={s.box} /></div>`), []);
    const kotlin = readFileSync(join(root, "out/compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
    // The layer of the absolute children is above the flow: a child under it must not be in one.
    return kotlin.includes("Box(modifier = Modifier.matchParentSize()) {");
  };
  assert.equal(layered("", "<div class={s.under} />"), false);
  assert.equal(layered("function One() { return <div class={s.under} />; }", "<One />"), false);
  assert.equal(layered("function Both() { return <><div class={s.under} /><div class={s.under} /></>; }", "<Both />"), false);
});
