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

// A call which decides a condition of the component closes the branch.
const props = "a?: boolean; b?: boolean; t?: string; n?: number; x?: string | null; o?: boolean";

/** `<C attributes />` in a button, where `C` draws a button when `condition` holds. */
function call(context: TestContext, condition: string, attributes: string, errors: boolean, body?: string, setup = "") {
  expect(context, { "S.tsx": [
    `function C(props: { ${props} }) { ${setup} return <div class={s.row}>${body ?? `<Show when={${condition}}><button /></Show>`}</div>; }`,
    "export function S(outer: { q?: boolean }) { const [sig] = createSignal(false);",
    `  return <div class={s.row}><button>${errors ? "§" : ""}<C ${attributes} /></button></div>; }`,
  ].join("\n") });
}

type Case = [condition: string, attributes: string, errors: boolean];
const groups: Record<string, Case[]> = {
  "a literal prop": [
    ["props.a", "a={false}", false], ["props.a", "a={true}", true], ["props.a", "a", true],
    ["props.t", 't=""', false], ["props.t", 't="x"', true], ["props.t", 't={""}', false],
    ["props.n", "n={0}", false], ["props.n", "n={2}", true], ["props.n === -1", "n={-1}", true], ["props.n === -1", "n={1}", false],
    ["props.x", "x={null}", false], ["props.x === null", "x={null}", true], ["props.x === undefined", "x={null}", false],
    ["props.x === undefined", "x={undefined}", true], ["props.x === null", "x={undefined}", false],
  ],
  "a prop which is not passed is undefined": [
    ["props.a", "", false], ["props.a === true", "", false], ["props.a !== false", "", true],
    ["props.a === undefined", "", true], ["props.x === null", "", false], ["props.x === undefined", "", true],
  ],
  "an unknown prop": [
    ["props.a", "a={sig()}", true], ["props.a === true", "a={sig()}", true], ["props.a === false", "a={sig()}", true],
    ["props.a", "a={outer.q}", true], ["props.a", "a={!sig()}", true], ["props.a", 'a={usePlatform() === "web"}', true],
  ],
  "operators": [
    ["props.a !== true", "a={true}", false], ["!(props.a === true)", "a={true}", false], ["!(props.a === true)", "a={false}", true],
    ["props.a === true && props.o === true", "a={false} o={sig()}", false],
    ["props.o === true && props.a === true", "a={false} o={sig()}", true],
    ["props.a === true && props.b === true", "a b={false}", false], ["props.a === true && props.b === true", "a b", true],
    ["props.a === true || props.o === true", "a o={sig()}", true],
    ["props.a === true || props.b === true", "a={false} b={false}", false],
    ["props.a === true || props.o === true", "a={false} o={sig()}", true],
    ["props.a ?? true", "", true], ["props.a ?? true", "a={false}", false], ["props.a ?? false", "", false],
    ['(props.x ?? "d") === "d"', "x={null}", true], ['(props.t ?? "d") === "d"', 't=""', false],
    ["props.a === true ? props.b === true : true", "a b={false}", false],
    ["props.a === true ? false : props.o === true", "a={true} o={sig()}", false],
    ["(props.a === true)", "a={false}", false], ["props.a === props.b", "a b={false}", false],
    ["props.n === 1", "n={1}", true], ["props.n === 2", "n={1}", false],
    ["false && props.o === true", "o={sig()}", false],
    // Arithmetic is not evaluated: both branches.
    ["(props.n ?? 1) + 1 === 0", "", true],
  ],
  "a condition without props of the call": [
    ["false", "", true], ['usePlatform() === "web"', "", true], ['usePlatform() !== "web"', "", true], ["sig()", "", true], ["false", "a={false}", true],
  ],
};
for (const [group, cases] of Object.entries(groups)) {
  for (const [condition, attributes, errors] of cases) {
    test(`K129, ${group}: when={${condition}} with <C ${attributes}/> ${errors ? "errs" : "is closed"}`, context => {
      call(context, condition, attributes, errors, undefined,
        condition.includes("sig()") ? "const [sig] = createSignal(false);" : "");
    });
  }
}

for (const [name, setup, condition] of [
  ["an arrow", "const on = () => props.a !== false;", "on()"],
  ["a block arrow", "const on = () => { return props.a !== false; };", "on()"],
  ["a memo", "const on = createMemo(() => props.a !== false);", "on()"],
  ["an arrow through an arrow", "const first = () => props.a; const on = () => first() !== false;", "on()"],
]) {
  test(`K129: ${name} of the component is followed`, context => { call(context, condition, "a={false}", false, undefined, setup); });
  test(`K129: ${name} of the component keeps a reachable branch`, context => { call(context, condition, "", true, undefined, setup); });
}

const branches: [name: string, body: string, attributes: string, errors: boolean][] = [
  ["the fallback of a closed Show", "<Show when={props.a} fallback={<button />}><span /></Show>", "a={false}", true],
  ["the fallback of an open Show", "<Show when={props.a} fallback={<button />}><span /></Show>", "a", false],
  ["the true branch of ?:", "{props.a ? <button /> : <span />}", "a", true],
  ["the false branch left out", "{props.a ? <button /> : <span />}", "a={false}", false],
  ["the false branch of ?:", "{props.a ? <span /> : <button />}", "a={false}", true],
  ["the true branch left out", "{props.a ? <span /> : <button />}", "a", false],
  ["a Match which does not hold", "<Switch><Match when={props.a}><button /></Match></Switch>", "", false],
  ["a Match which holds", "<Switch><Match when={props.a}><button /></Match></Switch>", "a", true],
  ["a Match after one which holds", "<Switch fallback={<button />}><Match when={props.a}><span /></Match><Match when={props.o}><button /></Match></Switch>",
    "a o={sig()}", false],
  ["a Match after an unknown one", "<Switch><Match when={props.o}><span /></Match><Match when={props.a}><button /></Match></Switch>",
    "a o={sig()}", true],
  ["a Match before one which holds", "<Switch><Match when={props.o}><button /></Match><Match when={props.a}><span /></Match></Switch>",
    "a o={sig()}", true],
  ["the fallback of a Switch with every Match closed", "<Switch fallback={<button />}><Match when={props.a}><span /></Match></Switch>",
    "a={false}", true],
  ["the fallback after an unknown Match", "<Switch fallback={<button />}><Match when={props.o}><span /></Match></Switch>",
    "o={sig()}", true],
];
for (const [name, body, attributes, errors] of branches) {
  test(`K129: ${name}`, context => { call(context, "", attributes, errors, body); });
}

test("K129: a passed prop stays known through components, each call by its own props", context => {
  expect(context, { "S.tsx": [
    "function Inner(props: { on?: boolean }) { return <Show when={props.on !== false}><button /></Show>; }",
    "function Middle(props: { on?: boolean }) { return <Inner on={props.on} />; }",
    "export function S() { return <div class={s.row}>",
    "  <button><Middle on={false} /></button>",
    "  <button>§<Middle on={true} /></button>",
    "  <button><Inner on={false} /></button>",
    // Passed on although absent: `Inner` gets `undefined`.
    "  <button>§<Middle /></button>",
    "</div>; }",
  ].join("\n") });
});

test("K129: a prop from a spread is unknown, a later attribute is not", context => {
  expect(context, { "S.tsx": [
    "function Inner(props: { on?: boolean }) { return <Show when={props.on === true}><button /></Show>; }",
    "function Spread(props: { on?: boolean }) { const rest = omit(props); return <Inner {...rest} />; }",
    "function Over(props: { on?: boolean }) { const rest = omit(props); return <Inner {...rest} on={false} />; }",
    "export function S() { return <div class={s.row}>",
    "  <button>§<Spread on={false} /></button>",
    "  <button><Over on={true} /></button>",
    "</div>; }",
  ].join("\n") });
});

test("K129: a default of merge applies to a prop which is not passed, and not for sure to a passed undefined", context => {
  const inner = 'function Inner(props: { on?: boolean }) { const all = merge({ on: false }, props); ' +
    "return <Show when={all.on !== false}><button /></Show>; }";
  expect(context, { "S.tsx": [
    'import { merge } from "@plasma-media/kiln";',
    inner,
    "function Pass(props: { on?: boolean }) { return <Inner on={props.on} />; }",
    "export function S() { return <div class={s.row}>",
    "  <button><Inner /></button>",
    "  <button>§<Inner on={undefined} /></button>",
    // Passed on, an absent prop is a passed `undefined`.
    "  <button>§<Pass /></button>",
    "</div>; }",
  ].join("\n") });
});

test("K129: children of a call are judged by the props where they are written", context => {
  expect(context, { "S.tsx": [
    "function Box(props: { on?: boolean; children?: Children }) { return <Show when={props.on}>{props.children}</Show>; }",
    "function Card(props: { inner?: boolean }) { return <Box on={true}><Show when={props.inner}><button /></Show></Box>; }",
    "export function S() { return <div class={s.row}>",
    "  <button><Box><button /></Box></button>",
    "  <button><Box on={true}>§<button /></Box></button>",
    "  <button><Card /></button>",
    "  <button>§<Card inner /></button>",
    "</div>; }",
  ].join("\n") });
});

test("K129: a component which nothing calls, and a screen of a route, have unknown props", context => {
  const row = "export function Row(props: { on?: boolean }) { return <button><Show when={props.on}>§<button /></Show></button>; }";
  expect(context, { "S.tsx": row });
  // Called with `false` everywhere, `Row` is judged by its calls.
  expect(context, { "S.tsx": [row.replace("§", ""), "export function S() { return <div class={s.row}><Row on={false} /></div>; }"].join("\n") });
});

test("K129: a route screen is judged by itself too", context => {
  const { root, config } = project(context, {
    "routes/index.tsx": 'import { createFileRoute, Show } from "@plasma-media/kiln";\n' +
      "export const Route = createFileRoute(\"/\")({ component: Home });\n" +
      "export function Home(props: { on?: boolean }) { return <button><Show when={props.on}><button /></Show></button>; }\n" +
      "export function Other() { return <div><Home on={false} /></div>; }\n",
  });
  writeFileSync(config, JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", routeRoot: "src/routes" }));
  assert.ok(root);
  assert.deepEqual(check({ config }).diagnostics.filter(d => d.code === "K129").map(d => d.line), [3]);
});

test("K129: a recursion whose props change is followed until they repeat", context => {
  expect(context, { "S.tsx": [
    "export function Turn(props: { at?: string }): JSX.Element {",
    '  return <div class={s.row}><Show when={props.at === "c"}><button /></Show>',
    '    <Show when={props.at !== "c"}><Turn at={props.at === undefined ? "a" : props.at === "a" ? "b" : "c"} /></Show></div>;',
    "}",
    "export function S() { return <div class={s.row}><button>§<Turn /></button></div>; }",
  ].join("\n") });
});
