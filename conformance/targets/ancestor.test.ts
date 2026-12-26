// KILN-52: `.a:state .b`. A rule is built only where the browser and Android give the same, and every
// other one is refused at its selector.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { build } from "../../cli/src/index.ts";
import { cascade, compileCss, emitCss } from "../../core/style/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");

function errors(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-ancestor-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) rmSync(join(root, "src/screens", file), { recursive: true });
  for (const [rel, content] of Object.entries(files)) writeFileSync(join(root, "src/screens", rel), content);
  return analyze(join(root, "kiln.config.json")).diagnostics.filter(item => item.level === "error");
}

/** The errors of a build for Android. */
function compose(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-ancestor-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) rmSync(join(root, "src/screens", file), { recursive: true });
  for (const [rel, content] of Object.entries(files)) writeFileSync(join(root, "src/screens", rel), content);
  return build({ config: join(root, "kiln.config.json"), target: "compose", out: join(root, "out") })
    .diagnostics.filter(item => item.level === "error");
}

const screen = (markup: string, rest = "") => ({
  "s.module.css": ".a { color: #f00; } .f { display: flex; }\n.a:hover .b { color: #00f; }\n",
  "S.tsx": `import { For, Show, type Children } from "@plasma-media/kiln";
import s from "./s.module.css";
${rest}
export function S() { return ${markup}; }
`,
});

const refused: [string, Record<string, string>, RegExp][] = [
  ["the child is nowhere inside the ancestor", screen("<div class={s.f}><div class={s.a} /><div class={s.b} /></div>"),
    /\.b is never inside \.a in one component/],
  ["one element with both classes is not below itself", screen("<div class={[s.a, s.b]} />"), /never inside/],
  ["the child is in a component inside the ancestor", screen("<div class={[s.a, s.f]}><Child /></div>",
    "function Child() { return <div class={s.b} />; }"), /inside \.a of another component/],
  ["a second ancestor in a component refuses the lexical one too",
    screen("<div class={[s.a, s.f]}><Frame><div class={s.b} /></Frame></div>",
      "function Frame(props: { children?: Children }) { return <div class={[s.a, s.f]}>{props.children}</div>; }"),
    /another component/],
  ["the ancestor is around the children of another component", screen("<Frame><div class={s.b} /></Frame>",
    "function Frame(props: { children?: Children }) { return <div class={[s.a, s.f]}>{props.children}</div>; }"),
  /another component/],
  ["the relation passes through two components", screen("<div class={[s.a, s.f]}><Outer /></div>",
    "function Child() { return <div class={s.b} />; }\nfunction Outer() { return <div class={s.f}><Show when={true}><Child /></Show></div>; }"),
  /another component/],
];

for (const [name, files, reason] of refused) {
  test(`refused: ${name}`, context => {
    const found = errors(context, files);
    assert.deepEqual(found.map(item => [item.code, item.file, item.line, item.column]), [["KCSS0035", "screens/s.module.css", 2, 1]]);
    assert.match(found[0].message, reason);
    assert.match(found[0].message, /pass the state to the child as a prop/);
  });
}

const built: [string, Record<string, string>][] = [
  ["a child deep inside", screen("<div class={[s.a, s.f]}><div class={s.f}><span class={s.b} /></div></div>")],
  ["inside Show, its fallback, For and a ternary", screen(
    "<div class={[s.a, s.f]}><Show when={true} fallback={<span class={s.b} />}><For each={[1]}>{() => <span class={s.b} />}</For></Show>" +
    "{true ? <span class={s.b} /> : null}</div>")],
  ["markup given to a component inside the ancestor", screen("<div class={[s.a, s.f]}><Frame><span class={s.b} /></Frame></div>",
    "function Frame(props: { children?: Children }) { return <div class={s.f}>{props.children}</div>; }")],
  ["the ancestor on a conditional class", screen("<div class={[{ [s.a]: true }]}><span class={s.b} /></div>")],
  ["a component which holds itself", screen("<Tree depth={2} />",
    "function Tree(props: { depth: number }) { return <div class={[s.a, s.f]}><span class={s.b} /></div>; }")],
];

for (const [name, files] of built) {
  test(`built: ${name}`, context => assert.deepEqual(errors(context, files), []));
}

test("a class of the selector on a component call is refused", context => {
  const found = errors(context, screen("<div class={[s.a, s.f]}><Child class={s.b} /></div>",
    "function Child(props: { class?: string }) { return <div />; }"));
  assert.ok(found.some(item => item.code === "KCSS0035" && /on <Child>, which is a component/.test(item.message)),
    JSON.stringify(found));
});

const shapes: [string, RegExp][] = [
  [".a .b", /the ancestor needs a state/],
  [".a .b:hover", /the ancestor needs a state/],
  [".a:hover .b .c", /not a chain/],
  [".a:hover > .b", /combinator >/],
  [".a:hover + .b", /combinator \+/],
  [".a:hover ~ .b", /combinator ~/],
  [".a:hover>.b", /combinator >/],
  [".a:has(.b)", /:has\(\)/],
  [".a:hover .b:focus", /takes no state/],
  [".a:hover .b::placeholder", /takes no state and no pseudo-element/],
  [".a:hover .b.c", /takes no state/],
  [".a:hover div", /both sides are one class/],
  ["div .b", /both sides are one class/],
  [".a:leaving .b", /state of the ancestor/],
  [".a:visited .b", /state of the ancestor/],
  [".a:hover:focus .b", /state of the ancestor/],
];

for (const [selector, reason] of shapes) {
  test(`refused: ${selector}`, () => {
    for (const source of [`${selector} { color: #f00; }`, `@media (min-width: 1px) {\n.x, ${selector} { color: #f00; } }`]) {
      const { diagnostics } = compileCss([{ file: "a.module.css", source }]);
      assert.deepEqual(diagnostics.map(item => item.code), ["KCSS0034"], source);
      assert.match(diagnostics[0].message, reason);
      assert.equal(diagnostics[0].line, source.startsWith("@media") ? 2 : 1);
      assert.equal(diagnostics[0].column, source.startsWith("@media") ? 5 : 1);
    }
  });
}

test("refused: an ancestor in @starting-style", () => {
  const { diagnostics } = compileCss([{ file: "a.module.css", source: "@starting-style { .a:hover .b { opacity: 0; } }" }]);
  assert.deepEqual(diagnostics.map(item => item.code), ["KCSS0034"]);
});

const source = `.b { color: #f00; width: 1px; }
.a:hover .b, .a:focus-visible .b { color: #00f; width: 2px; }
.a:focus-within .b { color: #0f0; }
.b:focus { width: 3px; }
@media (min-width: 500px) { .a:disabled .b { width: 4px; } }
.a:focus-within { color: #fff; }`;

test("the rule of an ancestor beats the rules of the element and loses to its states, in source order", () => {
  const { ir, diagnostics } = compileCss([{ file: "a.module.css", source }]);
  assert.deepEqual(diagnostics, []);
  const [a, b] = [ir.modules[0].classes.a, ir.modules[0].classes.b];
  const at = (ancestors: string[], states: string[] = []) => {
    const style = cascade(ir, { classes: [b], states, ancestors: ancestors.map(state => `${a}:${state}`), width: 960 });
    return [style.color.css, style.width.css];
  };
  assert.deepEqual(at([]), ["#f00", "1px"]);
  assert.deepEqual(at(["hover"]), ["#00f", "2px"]);
  assert.deepEqual(at(["hover", "focus-within"]), ["#0f0", "2px"]);
  assert.deepEqual(at(["hover", "focus-within"], ["focus"]), ["#0f0", "3px"]);
  assert.deepEqual(at(["disabled", "hover"]), ["#00f", "4px"]);
});

test("on the web an ancestor's rule is in the base layer and hovers by a pointer only", () => {
  const { ir } = compileCss([{ file: "a.module.css", source }]);
  const [a, b] = [ir.modules[0].classes.a, ir.modules[0].classes.b];
  const output = emitCss(ir);
  const present = ":where(:not([data-kiln-leaving]))";
  assert.ok(output.includes(`@layer kiln-normal-base {\n  @media (hover: hover) {\n    .${a}:hover${present} .${b} {`), output);
  assert.ok(output.includes(`@layer kiln-normal-base {\n  .${a}:focus-within${present} .${b} {`), output);
  assert.ok(output.includes(`.${a}:is([data-kiln-focus-visible], :focus-visible:where(:not([data-kiln-focus-target])))${present} .${b} {`), output);
  assert.ok(output.includes(`@media (min-width: 500px) {\n    .${a}:disabled${present} .${b} {`), output);
  assert.ok(output.includes(`@layer kiln-normal-focus-within {\n  .${a}:focus-within${present} {`), output);
  assert.match(output, /@layer kiln-normal-base, kiln-normal-focus-within, kiln-normal-focus,/);
  // A sheet without `:focus-within` keeps its layers as they were.
  assert.doesNotMatch(emitCss(compileCss([{ file: "a.module.css", source: ".a { color: #f00; }" }]).ir), /focus-within/);
});

test("the conditions of the ancestors count to the limit of 12", context => {
  const states = ["hover", "active", "focus", "focus-visible", "focus-within", "disabled"];
  // Two `div`s take hover, active and focus-within; the button takes all six: twelve.
  const rules = ["w", "y", "x"].flatMap(name => states.map(state => `.${name}:${state} .b { opacity: 0.5; }`));
  const files = (extra: string) => ({
    "s.module.css": `.w { display: flex; }\n.y { display: flex; }\n.x { display: flex; }\n.b { opacity: 1; }\n${rules.join("\n")}\n${extra}`,
    "S.tsx": `import s from "./s.module.css";
export function S() { return <div class={s.w}><div class={s.y}><button class={s.x} disabled={true}><span class={s.b} /></button></div></div>; }
`,
  });
  assert.deepEqual(errors(context, files("")), []);
  const found = compose(context, files(".b:hover { opacity: 0; }\n"));
  assert.deepEqual(found.map(item => item.code), ["KCSS0033"]);
  assert.match(found[0].message, /13, limit is 12/);
});
