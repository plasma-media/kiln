/**
 * F4: what a caller adds to a component whose root is a flex item.
 * F5: where the emitter lifts the Compose bound with `wrapContent*(unbounded = true)` and where it
 * must not. Geometry is compared with Chromium by CompiledVariantsParityTest.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "@plasma-media/kiln/cli";

/** Kotlin of the screen `T`; `tsx` is the body of its module. */
function kotlin(tsx: string, css: string): string {
  const root = mkdtempSync(join(tmpdir(), "kiln-overflow-"));
  try {
    const inputs = join(root, "inputs");
    cpSync(new URL("../../fixtures/basic/", import.meta.url).pathname, inputs, { recursive: true });
    rmSync(join(inputs, "src/screens"), { recursive: true });
    cpSync(new URL("../../fixtures/basic/src/screens/", import.meta.url).pathname, join(inputs, "src/screens"),
      { recursive: true, filter: source => !/\.(tsx|css)$/.test(source) });
    writeFileSync(join(inputs, "src/screens/T.tsx"),
      `import { Box, Scroll, Show, Text, VirtualList } from "@plasma-media/kiln";\nimport s from "./T.module.css";\n${tsx}`);
    writeFileSync(join(inputs, "src/screens/T.module.css"), css);
    const out = join(root, "out");
    const { diagnostics, manifest } = build({ config: join(inputs, "ui.kiln.config.json"), target: "compose", out });
    assert.ok(manifest, JSON.stringify(diagnostics));
    return readFileSync(join(out, "compose/m_screens/m_T_2e_tsx/Screen_T.kt"), "utf8")
      .split("\n").filter(line => !line.startsWith("import ")).join("\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const css = `.page { flex-direction: column } .row { flex-direction: row; height: 100px }
  .col { flex-direction: column } .sq { width: 50px; height: 50px; flex-shrink: 0 } .list { width: 100px }
  .bounded { height: 80px } .grow { flex: 1 }`;
const count = (code: string, call: string) => code.split(call).length - 1;
const lifted = (code: string) => count(code, "wrapContentHeight(");

test("a content-sized column in a bounded parent lifts the bound before its paint", () => {
  const code = kotlin(`export function T() {
    return <Box class={s.row}><Box class={[s.col]} id="c"><Box class={s.sq} /></Box></Box>;
  }`, `${css} .col { background-color: #000000 } .row { align-items: center } .sq { height: 150px }`);
  assert.match(code, /wrapContentHeight\(Alignment\.CenterVertically, unbounded = true\)\.background/);
});

test("content which is known to fit the parent keeps the plain column", () => {
  const code = kotlin(`export function T() {
    return <Box class={s.row}><Box class={s.col}><Box class={s.sq} /><Box class={s.sq} /></Box></Box>;
  }`, css);
  assert.equal(lifted(code), 0, code);
});

test("no bound is lifted above a Scroll or a list without a height of its own", () => {
  for (const inner of [
    `<Scroll><Box class={s.sq} /></Scroll>`,
    `<Scroll class={s.grow}><Box class={s.sq} /></Scroll>`,
    `<VirtualList class={s.list} items={props.items} keyed={(x: string) => x} itemSize={50}>{(x) => <Text>{x()}</Text>}</VirtualList>`,
    `<Show when={props.items.length > 0}><Scroll><Box class={s.sq} /></Scroll></Show>`,
    `<Part items={props.items} />`,
  ]) {
    const code = kotlin(`function Part(props: { items: string[] }) {
      return <Box class={s.col}><Scroll><Box class={s.sq} /></Scroll></Box>;
    }
    export function T(props: { items: string[] }) {
      return <Box class={s.page}>${inner}<Box class={s.sq} /></Box>;
    }`, css);
    assert.equal(lifted(code), 0, `${inner}\n${code}`);
  }
});

test("a Scroll with its own height and a horizontal list do not stop the lift", () => {
  for (const inner of [
    `<Scroll class={s.bounded}><Box class={s.sq} /></Scroll>`,
    `<VirtualList class={s.list} items={props.items} keyed={(x: string) => x} direction="horizontal" itemSize={50}>{(x) => <Text>{x()}</Text>}</VirtualList>`,
  ]) {
    const code = kotlin(`export function T(props: { items: string[] }) {
      return <Box class={s.page}>${inner}<Box class={s.sq} /></Box>;
    }`, css);
    assert.ok(lifted(code) > 0, `${inner}\n${code}`);
  }
});

test("a slot lifts the bound only when no caller puts a Scroll into it", () => {
  const screen = (child: string) => kotlin(`function Card(props: { children?: JSX.Element }) {
    return <Box class={s.col}>{props.children}</Box>;
  }
  export function T() { return <Card>${child}</Card>; }`, css);
  assert.ok(lifted(screen(`<Box class={s.sq} />`)) > 0);
  assert.equal(lifted(screen(`<Scroll><Box class={s.sq} /></Scroll>`)), 0);
});

test("lists and scrolls are unbounded above their items, so nothing is lifted there", () => {
  const code = kotlin(`export function T() {
    return <Box class={s.row}><Scroll class={s.bounded}><Box class={s.col}><Box class={s.sq} /></Box></Scroll></Box>;
  }`, `${css} .sq { height: 150px }`);
  assert.equal(lifted(code), 0, code);
});

test("flex-basis of a component root is applied by the caller, also in a parent without a container", () => {
  const code = kotlin(`function Part() { return <Box class={s.part}><Box class={s.sq} /></Box>; }
  export function T(props: { items: string[] }) {
    return <Box class={s.page}>
      <Box class={s.row}><Part /></Box>
      <VirtualList class={s.bounded} direction="horizontal" items={props.items} keyed={(x: string) => x} itemSize={120}>{() => <Part />}</VirtualList>
    </Box>;
  }`, `${css} .part { flex: 0 0 120px; flex-direction: column }`);
  const component = code.slice(code.indexOf("fun Ui_Part("), code.indexOf("@Composable", code.indexOf("fun Ui_Part(")));
  assert.match(component, /KilnFlex|Column/);
  assert.doesNotMatch(component, /120\.0/);
  // In the row the parent's scope gets the basis; the list item has no container scope, only a width.
  assert.match(code, /Ui_Part\(\s+modifier = Modifier\.kilnFlexItem\(KilnFlexItem\(shrink = 0\.0, basis = \(120\.0\)/);
  assert.match(code, /__item, __index ->\s+[\w.]*Ui_Part\(\s+modifier = Modifier\.width\(\(\(120\.0\)/);
});
