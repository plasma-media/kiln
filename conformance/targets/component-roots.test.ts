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

const kotlinOfHome = () => readFileSync(join(root, "out/compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
/** How many `UiN_X` each component of the screen got. */
function placed() {
  const found: Record<string, number> = {};
  for (const [, name] of kotlinOfHome().matchAll(/fun (?:\w+Scope\.)?Ui\d+_(\w+)\(/g)) found[name] = (found[name] ?? 0) + 1;
  return found;
}
const writeStyles = (...rules: string[]) => writeFileSync(join(root, "src/screens/Home.module.css"), [
  ".page { display: flex; flex-direction: column; }",
  ".holder { display: flex; flex-direction: row; align-items: center; width: 200px; height: 100px; }",
  ".turned { flex-direction: column; align-items: flex-end; }",
  ".box { display: flex; width: 50%; height: 20px; }",
  ...rules,
].join("\n"));
const AGAIN = "function Again(props: { left: number }) { return <Show when={props.left > 0}>" +
  "<div class={s.box} /><Again left={props.left - 1} /></Show>; }";

test("a recursion keeps one function under a parent with conditions", () => {
  const parents = {
    class: ['<div class={[s.holder, { [s.turned]: !on() }]}><Again left={3} /></div>'],
    "focus-visible": ['<button class={s.holder}><Again left={3} /></button>',
      ".holder:focus-visible { flex-direction: column; align-items: flex-end; }"],
    media: ['<div class={s.holder}><Again left={3} /></div>',
      "@media (min-width: 600px) { .holder { flex-direction: column; align-items: flex-end; } }"],
  };
  for (const [name, [body, rule]] of Object.entries(parents)) {
    writeStyles(...rule ? [rule] : []);
    assert.deepEqual(messages(AGAIN, body), [], name);
    assert.deepEqual(placed(), { Again: 1 }, name);
    // Called by the screen and by itself.
    assert.equal(kotlinOfHome().match(/\bPlaced\d+_1_Again\(/g)?.length, 2, name);
  }
});

test("components which call each other keep one function each", () => {
  writeStyles();
  const pair = "function A(props: { left: number }) { return <Show when={props.left > 0}>" +
    "<div class={s.box} /><B left={props.left - 1} /></Show>; }\n" +
    "function B(props: { left: number }) { return <Show when={props.left > 0}>" +
    "<div class={s.box} /><A left={props.left - 1} /></Show>; }";
  assert.deepEqual(messages(pair, "<div class={[s.holder, { [s.turned]: !on() }]}><A left={3} /></div>"), []);
  assert.deepEqual(placed(), { A: 1, B: 1 });
});

test("a chain of components has as many functions as there are kinds of parent", () => {
  writeStyles(".column { display: flex; flex-direction: column; align-items: center; width: 100px; }");
  const chain = "function C() { return <><div class={s.box} /></>; }\n" +
    "function B() { return <><C /></>; }\n" +
    "function A() { return <><B /></>; }";
  const holder = "<div class={[s.holder, { [s.turned]: !on() }]}>";
  assert.deepEqual(messages(chain, `${holder}<A /></div>${holder}<B /></div>${holder}<C /></div>` +
    "<div class={s.column}><A /></div><div class={s.column}><C /></div>"), []);
  assert.deepEqual(placed(), { A: 2, B: 2, C: 2 });
});

test("more kinds of parent than the limit is an error at the call", () => {
  // Each level is in a narrower block, so no two have the same static width.
  writeStyles(".narrow { display: flex; flex-direction: column; width: 500px; padding-left: 1px; }");
  const nest = "function Nest(props: { left: number }) { return <Show when={props.left > 0}>" +
    "<Nest left={props.left - 1} /></Show>; }";
  const many = Array.from({ length: 65 }, (_, i) => `.w${i} { display: flex; width: ${i + 1}px; }`);
  writeStyles(...many);
  const [error, ...rest] = compile(nest, many.map((_, i) => `<div class={s.w${i}}><Nest left={1} /></div>`).join(""));
  assert.equal(error.code, "KCSS0027");
  assert.match(error.message, /<Nest> is called under more than 64 kinds of parent/);
  assert.equal(error.line, 7);
  assert.match(error.file, /Home\.tsx$/);
  assert.deepEqual(rest, []);
});

test("more conditions of a parent than the limit is an error at the call", () => {
  const names = Array.from({ length: 9 }, (_, i) => `p${i}`);
  // Every class gives the children another block to be percentages of.
  writeStyles(".sized { display: flex; flex-direction: column; width: 10px; }",
    ...names.map((name, i) => `.${name} { padding-left: ${1 << i}px; }`));
  const one = "function One() { return <><div class={s.box} /></>; }";
  const list = names.map(name => `[s.${name}]: on()`).join(", ");
  const [error, ...rest] = compile(one, `<div class={[s.sized, { ${list} }]}><One /></div>`);
  assert.equal(error.code, "KCSS0033");
  assert.match(error.message, /9.*8.*<One>/);
  assert.equal(error.line, 7);
  assert.deepEqual(rest, []);
});
