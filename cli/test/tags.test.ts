/** KILN-26: the elements of a screen are HTML tags; what one means depends on its CSS. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

function project(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-tags-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  return (body: string, css = "", target = "compose", head = "") => {
    writeFileSync(join(root, "src/screens/Home.module.css"), css);
    writeFileSync(join(root, "src/screens/Home.tsx"), [
      `import { For, Show } from "@plasma-media/kiln";`,
      `import s from "./Home.module.css";`,
      head,
      `export function Home(props: { rows: string[]; on: boolean }) {`,
      `  return ${body};`,
      `}`,
      "",
    ].join("\n"));
    const out = join(root, `out-${target}`);
    rmSync(out, { force: true, recursive: true });
    const result = build({ config: join(root, "kiln.config.json"), target, out });
    const read = (name: string) => {
      const file = readdirSync(out, { recursive: true, encoding: "utf8" }).find(found => found.endsWith(name));
      return readFileSync(join(out, file!), "utf8");
    };
    return { errors: result.diagnostics.filter(d => d.level === "error"), ok: result.manifest !== undefined, read };
  };
}

const codes = (result: { errors: { code: string }[] }) => [...new Set(result.errors.map(d => d.code))];
const messages = (result: { errors: { message: string }[] }) => result.errors.map(d => d.message).join("\n");

test("an unknown tag and an unknown attribute are errors with a hint", context => {
  const run = project(context);
  for (const target of ["compose", "dom"]) {
    const tag = run("<article />", "", target);
    assert.ok(codes(tag).includes("K126"), messages(tag));
    assert.match(messages(tag), /<article>.*div/s);
    for (const [attribute, hint] of [["title", "aria-label"], ["style", "CSS"], ["onClick", "button"]]) {
      const wrong = run(`<div ${attribute}={props.rows[0]} />`, "", target);
      assert.match(messages(wrong), new RegExp(`${attribute}.*${hint}`, "s"), `${attribute}: ${messages(wrong)}`);
    }
  }
});

test("an old primitive imported from Kiln names its tag; the same name of an own component is free", context => {
  const run = project(context);
  for (const [name, tag] of [["Box", "<div>"], ["Text", "<span>"], ["Image", "<img>"], ["Button", "<button>"],
    ["Input", "<input>"], ["Scroll", "overflow-"], ["Overlay", "<dialog>"]]) {
    const result = run("<div />", "", "compose", `import { ${name} } from "@plasma-media/kiln";`);
    assert.ok(codes(result).includes("KFR0006"), `${name}: ${messages(result)}`);
    assert.ok(messages(result).includes(tag), `${name}: ${messages(result)}`);
  }
  for (const target of ["compose", "dom"]) {
    const own = run("<Box />", "", target, "function Box() { return <div />; }");
    assert.deepEqual(own.errors, [], target);
  }
});

const block = `.r { display: flex; flex-direction: column; }
.wide { width: 50px; }
.pad { padding: 4px; }
.grow { flex-grow: 1; }
.gap { row-gap: 4px; }
.up { margin-bottom: 4px; }
.down { margin-top: 4px; }
.block { display: block; }
.held { padding-top: 1px; }
.rel { position: relative; }
.abs { position: absolute; top: 0; left: 0; margin-top: 4px; }`;

test("a block container: what a browser would lay out differently is an error", context => {
  const run = project(context);
  const wrong: [string, string][] = [
    ["<div><span>{props.rows[0]}</span><span>{props.rows[0]}</span></div>", "several inline"],
    ["<div><For each={props.rows} keyed={(r: string) => r}>{(r) => <span>{r()}</span>}</For></div>", "several inline"],
    ["<div><img src={props.rows[0]} alt=\"\" class={s.wide} /></div>", "is inline"],
    ["<div><span class={s.pad}>{props.rows[0]}</span></div>", "of the inline <span> differs"],
    ["<div>{props.rows[0]}<span>{props.rows[0]}</span></div>", "text next to inline"],
    ["<div><div class={s.grow} /></div>", "flex-grow"],
    ["<div class={s.gap} />", "row-gap"],
    ["<div class={s.r}><div><div class={s.up} /><div class={s.down} /></div></div>", "margins would collapse"],
    ["<div><div><div class={s.down} /></div></div>", "moves out"],
    ["<div><div class={[{ [s.r]: props.on }]}><button>{props.rows[0]}</button></div></div>", "without width"],
  ];
  for (const target of ["compose", "dom"]) for (const [body, reason] of wrong) {
    const result = run(body, block, target);
    assert.deepEqual(codes(result), ["KCSS0027"], `${body}: ${messages(result)}`);
    assert.ok(messages(result).includes(reason), `${body}: ${messages(result)}`);
  }
  const fine = [
    "<div><span>{props.rows[0]}</span></div>",
    "<div><p>{props.rows[0]}</p><h2>{props.rows[0]}</h2></div>",
    "<div><img src={props.rows[0]} alt=\"\" class={[s.wide, s.block]} /></div>",
    "<div class={s.r}><span>{props.rows[0]}</span><span class={s.pad}>{props.rows[0]}</span></div>",
    "<div class={s.rel}><div class={s.pad} /><div class={s.abs} /></div>",
    "<div class={s.r}><div class={s.held}><div class={s.down} /></div></div>",
    // A flex item keeps the margins of its children inside, as in a browser.
    "<div class={s.r}><div><div class={s.down} /></div></div>",
    "<div><button>{props.rows[0]}</button></div>",
  ];
  for (const target of ["compose", "dom"]) for (const body of fine) {
    assert.deepEqual(run(body, block, target).errors, [], `${target}: ${body}`);
  }
});

test("a button without width in a block container is as wide as its content", context => {
  const run = project(context);
  // Beside a block with margins the column is a `KilnFlex`, which stretches its items.
  const flex = run("<div><div class={s.h} /><button>{props.rows[0]}</button></div>", ".h { height: 20px; margin-left: 4px; }").read("Screen_Home.kt");
  assert.match(flex, /alignSelf = [\w.]*(FlexStart|Start)/);
  const button = run("<div><button>{props.rows[0]}</button></div>").read("Screen_Home.kt");
  assert.match(button, /Box\(modifier = Modifier\.kilnButton\(\)/);
});

const scrolling = `.x { overflow-x: auto; }
.y { overflow-y: auto; }
.cut { overflow: hidden; }
.row { display: flex; }
.gone { display: none; }
@media (min-width: 600px) { .wide { overflow-x: auto; } }`;

test("overflow: auto along one axis makes a scrolling element", context => {
  const run = project(context);
  for (const [body, direction] of [
    ["<div class={[s.row, s.x]}><div /></div>", "x"], ["<div class={s.y}><div /></div>", "y"],
    ["<section class={s.y}><div /></section>", "y"],
    ["<div class={[s.y, { [s.gone]: props.on }]}><div /></div>", "y"],
  ]) {
    const compose = run(body, scrolling);
    assert.deepEqual(compose.errors, [], body);
    assert.match(compose.read("Screen_Home.kt"), new RegExp(`KilnScrollViewport\\(horizontal = ${direction === "x"}\\)`), body);
    const dom = run(body, scrolling, "dom");
    assert.match(dom.read("Home.tsx"), new RegExp(`direction="${direction}"`), body);
  }
  for (const [body, reason] of [
    ["<div class={[s.x, s.y]} />", "one axis"],
    ["<div class={[{ [s.y]: props.on }]} />", "cannot depend on a condition"],
    ["<div class={s.wide} />", "cannot depend on a condition"],
    ["<div class={[s.y, s.cut]} />", "remove overflow"],
    ["<span class={s.y}>{props.rows[0]}</span>", "<span> cannot scroll"],
    ["<button class={s.y} />", "<button> cannot scroll"],
    ["<dialog class={s.y} />", "<dialog> cannot scroll"],
  ]) {
    for (const target of ["compose", "dom"]) {
      const result = run(body, scrolling, target);
      assert.deepEqual(codes(result), ["KCSS0026"], `${body}: ${messages(result)}`);
      assert.ok(messages(result).includes(reason), `${body}: ${messages(result)}`);
    }
  }
});

test("the web target prints the tags of the screen, without browser styles", context => {
  const run = project(context);
  const dom = run(`<div><h1>{props.rows[0]}</h1><p>{props.rows[0]}</p><img src={props.rows[0]} class={s.b} />
    <Show when={props.on}><dialog><button>{props.rows[0]}</button></dialog></Show></div>`, ".b { display: block; }", "dom");
  assert.deepEqual(dom.errors, []);
  const screen = dom.read("Home.tsx");
  assert.match(screen, /<div data-kiln-ui="">/);
  assert.match(screen, /<h1 data-kiln-ui="">/);
  assert.match(screen, /<img data-kiln-ui="" alt="" /);
  assert.match(screen, /<dialog data-kiln-ui="" open aria-modal="true">/);
  assert.match(screen, /<__kilnButton/);
});

test("a fragment written between the tags of an element leaves its children there", context => {
  const run = project(context);
  const dom = run("<div class={s.r}><><div /><>{props.rows[0]}</></>{props.on ? <><div /><div /></> : <div />}</div>",
    ".r { display: flex; }", "dom");
  assert.deepEqual(dom.errors, []);
  const screen = dom.read("Home.tsx");
  assert.ok(screen.includes(`<div data-kiln-ui="" /><></>`) === false && !screen.includes("<><div data-kiln-ui=\"\" /><>{props"), screen);
  assert.ok(screen.includes("<><div data-kiln-ui=\"\" /><div data-kiln-ui=\"\" /></>"), screen);
});

// The editor reads the same types as `tsrs`: the shipped tsconfig, and no JSX of another library.
test("types: an application which only extends the tsconfig of the package gets the tags of Kiln", context => {
  // Inside an application which depends on Kiln, so that the package is found as installed.
  const root = mkdtempSync(fileURLToPath(new URL("../../conformance/.kiln-types-", import.meta.url)));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ extends: "@plasma-media/kiln/tsconfig", include: ["*.tsx", "*.ts"] }));
  writeFileSync(join(root, "foreign.d.ts"), `declare global {
  namespace JSX { interface Element { foreign: true } interface IntrinsicElements { [name: string]: any } }
}
export {};
`);
  writeFileSync(join(root, "Screen.tsx"), `import s from "./Screen.module.css";
export function Screen(props: { text: string }) {
  return <div aria-label={props.text} class={s.root}>
    <article />
    <div title="x" />
    <span style="color: red">{props.text}</span>
    <dialog><button onClick={() => {}}>{props.text}</button></dialog>
  </div>;
}
`);
  writeFileSync(join(root, "Screen.module.css"), ".root { display: flex; }\n");
  const tsrs = fileURLToPath(new URL("../../node_modules/.bin/tsrs", import.meta.url));
  const result = spawnSync(tsrs, ["-p", join(root, "tsconfig.json"), "--pretty", "false"], { encoding: "utf8" });
  const lines = result.stdout.split("\n").filter(line => /error TS/.test(line));
  assert.deepEqual(lines.map(line => /Screen\.tsx\((\d+),\d+\): error (TS\d+)/.exec(line)?.slice(1)),
    [["4", "TS2339"], ["5", "TS2322"], ["6", "TS2322"]], result.stdout + result.stderr);
});

const slots = `function Panel(props: { children: Children }) { return <div>{props.children}</div>; }
function Outer(props: { children: Children }) { return <Panel>{props.children}</Panel>; }
function Row(props: { children: Children }) { return <div class={s.r}>{props.children}</div>; }`;
const childrenType = `import type { Children } from "@plasma-media/kiln";\n`;

test("the children of a call are laid out where the slot puts them; errors point at the call", context => {
  const run = project(context);
  const wrong: [string, string][] = [
    ["<Panel><span /><span /></Panel>", "several inline"],
    ["<Outer><span /><span /></Outer>", "several inline"],
    ["<Panel children={<><span /><span /></>} />", "several inline"],
    ["<Panel><div class={s.up} /><div class={s.down} /></Panel>", "margins would collapse"],
    ["<Panel><div class={s.down} /></Panel>", "moves out"],
    ["<Panel><img src={props.rows[0]} alt=\"\" /></Panel>", "is inline"],
    ["<Panel><div class={s.grow} /></Panel>", "flex-grow"],
  ];
  for (const target of ["compose", "dom"]) {
    for (const [body, reason] of wrong) {
      const result = run(body, block, target, childrenType + slots);
      assert.deepEqual(codes(result), ["KCSS0027"], `${body}: ${messages(result)}`);
      assert.ok(messages(result).includes(reason), `${body}: ${messages(result)}`);
      // The call is on the line of `return`, the components are above it.
      const line = (childrenType + slots).split("\n").length + 4;
      for (const error of result.errors) assert.equal(error.line, line, `${body}: ${messages(result)}`);
    }
    for (const body of ["<Row><div class={s.grow} /></Row>", "<Panel><div /><div /></Panel>", "<Outer><span>{props.rows[0]}</span></Outer>"]) {
      assert.deepEqual(run(body, block, target, childrenType + slots).errors, [], `${target}: ${body}`);
    }
  }
  assert.match(run("<Row><div class={s.grow} /></Row>", block, "compose", childrenType + slots).read("Screen_Home.kt"),
    /kilnFlexItem/);
  assert.match(run("<Panel children={<div class={s.wide} />} />", block, "compose", childrenType + slots).read("Screen_Home.kt"),
    /children = \{/);
});

test("a text tag holds only text", context => {
  const run = project(context);
  const head = childrenType + `function Label(props: { children: Children }) { return <p>{props.children}</p>; }`;
  for (const target of ["compose", "dom"]) {
    for (const body of ["<p>{props.rows[0]}<span>{props.rows[0]}</span></p>", "<h2><Show when={props.on}>{props.rows[0]}</Show></h2>",
      "<span>{props.on ? <span /> : null}</span>"]) {
      const result = run(body, "", target);
      assert.deepEqual(codes(result), ["KCSS0027"], `${body}: ${messages(result)}`);
      assert.match(messages(result), /display: flex/);
    }
    const slot = run("<div />", "", target, head);
    assert.ok(messages(slot).includes("{props.children} inside <p>"), messages(slot));
    for (const body of ["<div class={s.r}>{props.rows[0]}{props.rows[1]}</div>", "<button>{props.rows[0]}{props.rows[1]}<div /></button>"]) {
      const result = run(body, block, target);
      assert.ok(messages(result).includes("two texts next to each other"), `${body}: ${messages(result)}`);
    }
  }
});

test("white space between expressions of a text is kept as JSX reads it", context => {
  const run = project(context);
  for (const tag of ["p", "span", "h3", "button"]) {
    const spaced = `<${tag}>{props.rows[0]} {props.on ? props.rows[1] : ""}</${tag}>`;
    assert.match(run(spaced).read("Screen_Home.kt"), /append\(" "\)/, tag);
    assert.ok(run(spaced, "", "dom").read("Home.tsx").includes(`{props.rows[0]} {props.on`), tag);
    const broken = `<${tag}>{props.rows[0]}\n    {props.rows[1]}</${tag}>`;
    assert.doesNotMatch(run(broken).read("Screen_Home.kt"), /append\(" "\)/, tag);
  }
});

test("inline elements of which only one shows at a time, or which have blocks between them, are fine", context => {
  const run = project(context);
  const head = `import { Match, Switch } from "@plasma-media/kiln";`;
  const fine = [
    "<div>{props.on ? <span /> : <span />}</div>",
    "<div><Show when={props.on} fallback={<span />}><span /></Show></div>",
    "<div><Switch fallback={<span />}><Match when={props.on}><span /></Match><Match when={!props.on}><span /></Match></Switch></div>",
    "<div><h1 /><span /></div>",
    "<div><div /><span /><div /></div>",
    "<div><span />{props.on ? <div /> : <div />}<span /></div>",
  ];
  const wrong = [
    "<div><span />{props.on ? <div /> : <span />}</div>",
    "<div><span /><Show when={props.on}><div /></Show><span /></div>",
    "<div><span /><div class={[{ [s.abs]: props.on }]} /><span /></div>",
  ];
  for (const target of ["compose", "dom"]) {
    for (const body of fine) assert.deepEqual(run(body, block, target, head).errors, [], `${target}: ${body}`);
    for (const body of wrong) assert.ok(messages(run(body, block, target, head)).includes("several inline"), `${target}: ${body}`);
  }
});

test("a margin stays inside only if every variant of the parent holds it", context => {
  const run = project(context);
  for (const target of ["compose", "dom"]) {
    for (const body of [
      "<div class={[{ [s.held]: props.on }]}><div class={s.down} /></div>",
      // The second block is the first one when the condition hides it.
      "<div><Show when={props.on}><div /></Show><div class={s.down} /></div>",
      "<div class={s.r}><div><div class={s.up} /><Show when={props.on}><div /></Show><div class={s.down} /></div></div>",
    ]) {
      const result = run(body, block, target);
      assert.deepEqual(codes(result), ["KCSS0027"], `${target}: ${body}: ${messages(result)}`);
    }
    // Branches are not neighbours of each other.
    assert.deepEqual(run("<div class={s.held}>{props.on ? <div class={s.up} /> : <div class={s.down} />}</div>", ".held { padding: 1px 0 } .up { margin-bottom: 4px } .down { margin-top: 4px }", target).errors, []);
  }
});

test("a button wraps its text unless `white-space: nowrap`", context => {
  const run = project(context);
  assert.doesNotMatch(run("<button>{props.rows[0]}</button>").read("Screen_Home.kt"), /softWrap = false|maxLines = 1/);
  assert.match(run("<button class={s.n}>{props.rows[0]}</button>", ".n { white-space: nowrap }").read("Screen_Home.kt"),
    /softWrap = false, maxLines = 1/);
});

test("the block rules hold in a project without a single CSS file", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-nocss-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  rmSync(join(root, "src"), { force: true, recursive: true });
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src" }));
  for (const body of ["<p>{props.a}<span>{props.a}</span></p>", "<div><span>{props.a}</span><span>{props.a}</span></div>"]) {
    writeFileSync(join(root, "src/Home.tsx"), `export function Home(props: { a: string }) { return ${body}; }\n`);
    for (const target of ["compose", "dom"]) {
      const result = build({ config: join(root, "kiln.config.json"), target, out: join(root, `out-${target}`) });
      assert.ok(result.diagnostics.some(d => d.code === "KCSS0027"), `${target} ${body}: ${JSON.stringify(result.diagnostics)}`);
    }
  }
});
