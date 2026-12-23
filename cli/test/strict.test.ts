import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../src/index.ts";

/** KILN-25: what a target cannot repeat of the web is an error, the same for both targets. */
const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

function project(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-strict-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  return (css: string, body: string, code: string, extra = "") => {
    writeFileSync(join(root, "src/screens/Home.module.css"), css.includes(".b ") ? css : `${css} .b { opacity: 1 }`);
    writeFileSync(join(root, "src/screens/Home.tsx"), [
      `import { Box, Button, For, Show, Text, type Children, type Element } from "@plasma-media/kiln";`,
      `import s from "./Home.module.css";`,
      extra,
      `export function Home(props: { on: boolean; rows: string[] }) {`,
      `  return ${body};`,
      `}`,
      "",
    ].join("\n"));
    const found = ["compose", "dom"].map(target => build({ config: join(root, "kiln.config.json"), target,
      out: join(root, `out-${target}`) }).diagnostics.filter(d => d.level === "error"));
    assert.deepEqual(found[0], found[1], "both targets report the same");
    return found[0].filter(d => d.code === code).map(d => (d as { args?: unknown }).args ?? d.message);
  };
}

const toggled = `<Box class={[s.a, { [s.b]: props.on }]} />`;

test("KCSS0022: motion a browser shows and Compose would skip", context => {
  const run = project(context);
  const motion = (css: string) => run(css, toggled, "KCSS0022");
  const t = "transition: width 100ms;";
  // Two numbers and `auto`: between the numbers a browser animates.
  assert.deepEqual(motion(`.a { ${t} width: auto } .a:focus { width: 10px } .b { width: 20px }`), [{ property: "width", value: "auto" }]);
  // Between `auto` and one number it switches at once, and so does Compose.
  assert.deepEqual(motion(`.a { ${t} width: auto } .b { width: 20px }`), []);
  assert.deepEqual(motion(`.a { ${t} width: 10px } .b { width: 20px }`), []);
  // An inherited colour is a colour: the browser interpolates from it.
  assert.deepEqual(motion(".a { transition: color 100ms } .b { color: #ff0000 }"), [{ property: "color", value: "unset" }]);
  assert.deepEqual(motion(".a { transition: color 100ms; color: #000000 } .b { color: #ff0000 }"), []);
  assert.deepEqual(motion(".a { transition: width 0ms; width: auto } .a:focus { width: 1px } .b { width: 2px }"), []);
  // Keyframes need the value underneath only where they do not give their own.
  const frames = "@keyframes k { from { width: 0px } to { width: 40px } }";
  assert.deepEqual(motion(`.a { animation: k 100ms } ${frames}`), [{ property: "width", value: "unset" }]);
  assert.deepEqual(motion(`.a { animation: k 100ms; width: 5px } ${frames}`), []);
  assert.deepEqual(motion(".a { animation: k 100ms } @keyframes k { from { width: 0px } }"), []);
});

test("KCSS0018: keyframes with transform lists which do not match", context => {
  const run = project(context);
  const css = (to: string) => `.a { width: 10px; animation: k 100ms forwards }
    @keyframes k { from { transform: rotate(90deg) } to { transform: ${to} } }`;
  assert.equal(run(css("translate(64px, 0)"), toggled, "KCSS0018").length, 1);
  assert.equal(run(css("rotate(0deg)"), toggled, "KCSS0018").length, 0);
});

test("KCSS0023: position changes where the element cannot leave the flow", context => {
  const run = project(context);
  const css = ".w { position: relative } .a { width: 1px } .b { position: absolute }";
  const errors = (body: string, extra = "", sheet = css) => run(sheet, body, "KCSS0023", extra).length;
  const item = `<Box class={[s.a, { [s.b]: props.on }]} />`;
  assert.equal(errors(`<Box class={s.w}>${item}</Box>`), 0);
  assert.equal(errors(`<Box class={s.w}><For each={props.rows}>{(row) => <Box id={row} class={[s.a, { [s.b]: props.on }]} />}</For></Box>`), 1);
  assert.equal(errors(`<Box class={s.w}><Show when={props.on}>${item}</Show></Box>`), 1);
  const part = `function Part(props: { on: boolean }) { return <Box class={[s.a, { [s.b]: props.on }]} />; }`;
  assert.equal(errors(`<Box class={s.w}><Part on={props.on} /></Box>`, part), 1);
  const media = ".w { position: relative } .a { width: 1px } @media (min-width: 600px) { .a { position: absolute } }";
  const wide = `function Part() { return <Box class={s.a} />; }`;
  assert.equal(errors(`<Box class={s.w}><Part /></Box>`, wide, media), 0);
  assert.equal(errors(`<Box class={s.w}><Show when={props.on}><Box class={s.a} /></Show></Box>`, "", media), 0);
  assert.equal(errors(`<Box class={s.w}><For each={props.rows}>{(row) => <Box id={row} class={s.a} />}</For></Box>`, "", media), 1);
});

test("KCSS0024 and KCSS0025: values Compose cannot repeat", context => {
  const run = project(context);
  assert.deepEqual(run(".a { visibility: visible }", toggled, "KCSS0024"), [{ property: "visibility", value: "visible" }]);
  // A plain element takes no pointer input anyway; over a control the declaration would be lost.
  assert.deepEqual(run(".a { pointer-events: none }", toggled, "KCSS0024"), []);
  assert.deepEqual(run(".a { pointer-events: none }", `<Box class={s.a}><Button id="x" onClick={() => {}} /></Box>`,
    "KCSS0024"), [{ property: "pointer-events", value: "none" }]);
  assert.deepEqual(run(".a { width: inherit }", toggled, "KCSS0025"), [{ property: "width" }]);
  assert.deepEqual(run(".a { color: inherit; visibility: hidden }", toggled, "KCSS0025"), []);
});

test("KLOG0025: markup passed to a component in a property other than children", context => {
  const run = project(context);
  const card = (type: string) => `function Page(props: { ${type} }) { return <Box />; }`;
  const found = (extra: string, body: string) => run(".a { opacity: 1 }", body, "KLOG0025", extra)
    .map(message => /^Property (\w+) /.exec(String(message))?.[1]).sort();
  // Both the declaration and the place of the call.
  assert.deepEqual(found(card("tv: Element; touch?: Element"), `<Page tv={<Box />} />`), ["touch", "tv", "tv"]);
  assert.deepEqual(found(card("tv: Children"), `<Page tv="a" />`), ["tv"]);
  assert.deepEqual(found(card("row: (item: string) => Element"), `<Box />`), ["row"]);
  assert.deepEqual(found(card("slot: unknown"), `<Page slot={<Box />} />`), ["slot"]);
  // `children` and the built-in `fallback` keep working.
  assert.deepEqual(found(card("children?: Children"), `<Page><Show when={props.on} fallback={<Box />}><Box /></Show></Page>`), []);
});
