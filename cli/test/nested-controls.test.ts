// K129: a `button` or an `input` below a `button`, through components and their children.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

const header = 'import { createContext, createMemo, createSignal, omit, useContext, usePlatform, Errored, For, Loading, Match, Show, Switch, VirtualList, type Children } from "@plasma-media/kiln";\n' +
  'import type { JSX } from "@plasma-media/kiln/jsx-runtime";\n' +
  'import s from "./s.module.css";\n';

function project(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-nested-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  rmSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  for (const [name, text] of Object.entries({ "s.module.css": ".off { display: none; }\n.row { display: flex; }\n.dot { width: 4px; height: 4px; }\n", ...files })) {
    mkdirSync(dirname(join(root, "src", name)), { recursive: true });
    writeFileSync(join(root, "src", name), text);
  }
  return { root, config: join(root, "kiln.config.json") };
}

/**
 * `§` marks where a diagnostic is expected; the mark is removed. Every diagnostic of the project has to be
 * one of `code` at a mark, so a case cannot pass by not compiling.
 */
function expect(context: TestContext, files: Record<string, string>, code = "K129") {
  const expected: string[] = [];
  const clean = Object.fromEntries(Object.entries(files).map(([file, text]) => [file, ((file.endsWith(".tsx") ? header : "") + text + "\n")
    .split("\n").map((line, index) => {
      for (let at; (at = line.indexOf("§")) >= 0;) {
        expected.push(`${code} ${file}:${index + 1}:${at + 1}`);
        line = line.slice(0, at) + line.slice(at + 1);
      }
      return line;
    }).join("\n")]));
  const { diagnostics } = check({ config: project(context, clean).config });
  assert.deepEqual(diagnostics.map(d => `${d.code} ${d.file}:${d.line}:${d.column}`).sort(), expected.sort(),
    JSON.stringify(diagnostics, null, 1));
  return diagnostics;
}

const input = '§<input value={String("v")} />';
const screen = (body: string, setup = "", props = "flag: boolean; list: string[]") =>
  `export function S(props: { ${props} }) {\n  ${setup}\n  return ${body};\n}`;

const direct: Record<string, string> = {
  "a button in a button": "<button>§<button /></button>",
  "an input in a button": `<button>${input}</button>`,
  "at any depth": "<button><div><span /><div>§<button /></div></div></button>",
  "two elements are two errors": `<button>§<button />${input}</button>`,
  "a button below a nested button": "<button>§<button>§<button /></button></button>",
  "Show": "<button><Show when={props.flag}>§<button /></Show></button>",
  "Show fallback": `<button><Show when={props.flag} fallback={${input}}><span /></Show></button>`,
  "a function child of Show": "<button><Show when={props.flag} keyed>{() => §<button />}</Show></button>",
  "Switch and Match": "<button><Switch fallback={§<button />}><Match when={props.flag}>§<button /></Match></Switch></button>",
  "For": `<button><For each={props.list} fallback={${input}}>{item => §<button aria-label={item} />}</For></button>`,
  "VirtualList": `<button><VirtualList id="v" items={props.list} keyed={(item: string) => item} fallback={${input}}>` +
    "{item => §<button aria-label={item()} />}</VirtualList></button>",
  "Loading": `<button><Loading fallback={${input}}>§<button /></Loading></button>`,
  "Errored": `<button><Errored fallback={${input}}>§<button /></Errored></button>`,
  "a ternary": "<button>{props.flag ? §<button /> : <span />}</button>",
  "a fragment": "<button><>§<button /></></button>",
  "a dialog inside the button": "<button><dialog>§<button /></dialog></button>",
  "disabled": "<button disabled={true}>§<button disabled={true} /></button>",
  "display: none": "<button class={s.off}>§<button class={s.off} /></button>",
  "a branch of one platform": '<div>{usePlatform() === "web" ? <button>§<button /></button> : <span />}</div>',
};
for (const [name, body] of Object.entries(direct)) {
  test(`K129: ${name}`, context => { expect(context, { "S.tsx": screen(body) }); });
}

test("K129: valid markup is left alone", context => {
  expect(context, { "S.tsx": [
    "function Plain() { return <div class={s.row}><button><span /></button></div>; }",
    "function Hidden(props: { children?: Children }) { return <div />; }",
    "function Box(props: { children?: Children }) { return <div>{props.children}</div>; }",
    screen("<div class={s.row}><button><div class={s.row}><img src={String(\"a.png\")} alt={null} /><span /></div>" +
      '<svg class={s.dot} viewBox="0 0 1 1" aria-hidden="true"><path d="M0 0h1v1z" /></svg></button><button /><input value={String("v")} />' +
      "<dialog><button /></dialog><Plain /><Box><Plain /></Box><button><Hidden><button /></Hidden></button>" +
      "<button><Box><div /></Box></button></div>"),
  ].join("\n") });
});

test("K129: the error is at the call which brings the element into the button, once for all screens", context => {
  const found = expect(context, {
    "Card.tsx": "export function Card() { return <div><button /></div>; }\nexport default function Deep() { return <Card />; }",
    "S.tsx": [
      'import { Card } from "./Card";',
      'import Deep from "./Card";',
      "function Shared() { return <div class={s.row}><button>§<Card /></button></div>; }",
      "export function One() { return <div><Shared /><Card /></div>; }",
      "export function Two() { return <div><Shared /><Card /><button>§<Deep /></button></div>; }",
    ].join("\n"),
  });
  assert.match(found[0].message, /^<button> inside a <button>: HTML does not allow it\. The outer <button> is at S\.tsx:6 \(<Card>\)\. Hint: .*<div>/);
  assert.match(found[1].message, /at S\.tsx:8 \(<Deep> → <Card>\)/);
});

test("K129: two calls are two errors", context => {
  expect(context, { "S.tsx": [
    "function Card() { return <div class={s.row}><button /></div>; }",
    screen("<div class={s.row}><button>§<Card /></button><button><div>§<Card /></div></button></div>"),
  ].join("\n") });
});

test("K129: an element passed in children is the one to change", context => {
  const found = expect(context, { "S.tsx": [
    "function Wrapper(props: { children?: Children }) { return <div class={s.row}><button>{props.children}</button></div>; }",
    "function Box(props: { children?: Children }) { return <div>{props.children}</div>; }",
    "function Card() { return <div class={s.row}><button /></div>; }",
    screen(`<div class={s.row}><Wrapper>${input}</Wrapper><Wrapper>§<Card /></Wrapper><button><Box>§<button /></Box></button></div>`),
  ].join("\n") });
  assert.match(found[0].message, /The outer <button> is at S\.tsx:4\. /);
});

test("K129: a wrapper inside a button, and children through two of them", context => {
  expect(context, { "S.tsx": [
    "function Wrapper(props: { children?: Children }) { return <button>{props.children}</button>; }",
    "function Twice(props: { children?: Children }) { return <Wrapper>§<Wrapper>{props.children}</Wrapper></Wrapper>; }",
    screen("<Twice><span /></Twice>"),
  ].join("\n") });
});

test("K129: an element inside a component in a button, at the call of the outer component", context => {
  expect(context, { "S.tsx": [
    "function Box(props: { children?: Children }) { return <div>{props.children}</div>; }",
    "function Card() { return <Box><button /></Box>; }",
    "function Pass(props: { children?: Children }) { return <Box children={props.children} />; }",
    screen("<div><button>§<Card /></button><button><Pass>§<button /></Pass></button></div>"),
  ].join("\n") });
});

test("K129: three instances of one component inside each other", context => {
  expect(context, { "S.tsx": [
    "function Box(props: { children?: Children }) { return <div>{props.children}</div>; }",
    screen("<button><Box><Box><Box>§<button /></Box></Box></Box></button>"),
  ].join("\n") });
});

test("K129: a wrapper three times inside itself", context => {
  expect(context, { "S.tsx": [
    "function Wrapper(props: { children?: Children }) { return <div class={s.row}><button>{props.children}</button></div>; }",
    screen(`<Wrapper>§<Wrapper>§<Wrapper>${input}</Wrapper></Wrapper></Wrapper>`),
  ].join("\n") });
});

test("K129: one call is one error whatever it brings, and the outer button is the nearest one", context => {
  expect(context, { "S.tsx": [
    'function Card() { return <div class={s.row}><button /><input value={String("v")} /></div>; }',
    screen("<button>§<Card /></button>"),
  ].join("\n") });
  const found = expect(context, { "S.tsx": [
    "export function S() {",
    "  return <button>",
    "    §<button>",
    "      §<button />",
    "    </button>",
    "  </button>;",
    "}",
  ].join("\n") });
  assert.deepEqual(found.map(d => /at (S\.tsx:\d+)/.exec(d.message)![1]), ["S.tsx:5", "S.tsx:6"]);
});

test("K129: a recursion ends", context => {
  expect(context, { "S.tsx": [
    "export function Tree(props: { depth: number }): JSX.Element { return <button><Show when={props.depth > 0}>§<Tree depth={props.depth - 1} /></Show></button>; }",
    "export function Keep(props: { depth: number; children?: Children }): JSX.Element {",
    "  return <Show when={props.depth > 0} fallback={<button>{props.children}</button>}><Keep depth={props.depth - 1}>§<button /></Keep></Show>;",
    "}",
    "export function Grow(props: { depth: number; children?: Children }): JSX.Element {",
    "  return <Show when={props.depth > 0}><div>{props.children}<Grow depth={props.depth - 1}>§<button>{props.children}</button></Grow></div></Show>;",
    "}",
    "export function Loop(props: { depth: number }): JSX.Element { return <Show when={props.depth > 0}><Loop depth={props.depth - 1} /><button /></Show>; }",
  ].join("\n") });
});

test("K129: a re-export, a default function and an arrow component", context => {
  expect(context, {
    "Card.tsx": "export const Card = () => <button />;\nexport default function () { return <button />; }",
    "index.ts": 'export { Card as Other, default as Main } from "./Card";',
    "S.tsx": [
      'import { Other, Main } from "./index";',
      screen("<button>§<Other />§<Main /></button>"),
    ].join("\n"),
  });
});

test("K129: a spread of the props hands the children over", context => {
  const inner = "function Inner(props: { children?: Children; a?: string }) { return <div class={s.row}><button>{props.children}</button></div>; }";
  expect(context, { "S.tsx": [inner,
    "function Outer(props: { children?: Children; a?: string }) { const rest = omit(props, \"a\"); const copy = rest; return <Inner {...copy} />; }",
    "function None(props: { children?: Children; a?: string }) { const rest = omit(props, \"children\"); const copy = rest; return <Inner {...copy} />; }",
    "function Own(props: { children?: Children }) { const rest = omit(props); return <Inner {...rest}><span /></Inner>; }",
    "function Last(props: { children?: Children }) { const rest = omit(props); return <Inner {...rest} children={<span />} />; }",
    screen("<div class={s.row}><Outer>§<button /></Outer><None><button /></None><Own><button /></Own><Last><button /></Last></div>"),
  ].join("\n") });
});

for (const [name, body] of Object.entries({
  "a fallback": '<div><Show when={false} fallback={§props.children}><span /></Show></div>',
  "a condition": "<div><Show when={§props.children}><span /></Show></div>",
  "a comparison": "<div><Show when={§props.children !== undefined}><span /></Show></div>",
  "a test of ?:": "<div>{§props.children ? <span /> : null}</div>",
})) {
  for (const type of ["Children", "JSX.Element"]) {
    test(`KLOG0012: children read as a value, ${name}, ${type}`, context => {
      expect(context, { "S.tsx": `export function C(props: { children?: ${type} }) { return ${body}; }` }, "KLOG0012");
    });
  }
}

for (const [name, setup] of Object.entries({
  "a constant": "const c = §props.children;",
  "a memo": "const m = createMemo(() => §props.children);",
  "a signal": "const [c] = createSignal(§props.children);",
  "a handler": "const read = () => { const c = §props.children; };",
  "a context": "const value = { v: §props.children ?? null };",
})) {
  for (const type of ["JSX.Element", "Alias | undefined"]) {
    test(`KLOG0012: children read as a value, ${name}, ${type}`, context => {
      expect(context, { "S.tsx": `type Alias = JSX.Element;\nexport function C(props: { children?: ${type} }) { ${setup} return <div />; }` }, "KLOG0012");
    });
  }
}

test("children placed as markup builds for both targets, whatever the type is called", context => {
  const { root, config } = project(context, { "S.tsx": header + [
    "function Box(props: { children?: JSX.Element }) { return <div>{props.children}</div>; }",
    "export function C(props: { flag: boolean; children?: JSX.Element }) {",
    "  return <div>{props.children}{(props.children)}{props.flag ? props.children : null}<Box children={props.children} />",
    "    <Show when={props.flag}>{() => props.children}</Show><Errored fallback={() => props.children}><span /></Errored></div>;",
    "}",
  ].join("\n") });
  for (const target of ["compose", "dom"] as const) {
    assert.deepEqual(build({ config, target, out: join(root, target) }).diagnostics, []);
  }
});

test("K129 stops a build of both targets", context => {
  const { root, config } = project(context, { "S.tsx": "export function S() { return <button><button /></button>; }\n" });
  for (const target of ["compose", "dom"] as const) {
    const result = build({ config, target, out: join(root, target) });
    assert.deepEqual(result.diagnostics.map(d => d.code), ["K129"]);
    assert.equal(result.manifest, undefined);
  }
});
