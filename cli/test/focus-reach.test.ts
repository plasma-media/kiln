// KFOC0005: a control which the arrows cannot reach. A warning only when certain.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const bin = fileURLToPath(new URL("../bin/kiln.mjs", import.meta.url));

const css = `.off { display: none; }
.base { display: flex; }
.wide { display: flex; }
@media (max-width: 600px) { .wide { display: none; } }
.phone { display: none; }
@media (max-width: 600px) { .phone { display: flex; } }
`;
// A sheet of its own: a rule with an ancestor must find its pair in every module which imports it.
const states = `.row { display: flex; }
.reveal { display: none; }
.row:focus-within .reveal { display: flex; }
`;

const header = 'import { createSignal, createMemo, merge, omit, FocusGroup, For, Match, Show, Switch, VirtualList, createContext, usePlatform, useTvMode, useWindowClass } from "@plasma-media/kiln";\n' +
  'import s from "./s.module.css";\n';

function project(context: TestContext, files: Record<string, string>, config: object = {}) {
  const root = mkdtempSync(join(tmpdir(), "kiln-reach-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  rmSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", ...config }));
  for (const [name, text] of Object.entries({ "s.module.css": css, "t.module.css": states, ...files })) {
    mkdirSync(dirname(join(root, "src", name)), { recursive: true });
    writeFileSync(join(root, "src", name), text);
  }
  return { root, config: join(root, "kiln.config.json") };
}

/** Diagnostics of the project; anything but KFOC0005 fails the test, so a case cannot pass by not compiling. */
function reach(config: string) {
  const { diagnostics } = check({ config });
  assert.deepEqual(diagnostics.filter(d => d.code !== "KFOC0005"), []);
  return diagnostics;
}

/**
 * One screen: a group which lists `a`, then `body` from line 7. The buttons of the case are marked
 * with `§` (warned) — the mark is removed and its place is the expected position.
 */
function screen(body: string, setup = "", group = '<FocusGroup id="g" targets={["a"]} />', extra = "") {
  const source = header + [
    "const ids = [\"a\"];",
    extra,
    "export function Screen(props: { id: string; list: string[]; flag: boolean }) {",
    `  ${setup}`,
    "  return <div>",
    `    ${group}`,
    '    <button id="a" />',
    `    ${body}`,
    "  </div>;",
    "}",
    "",
  ].join("\n");
  const expected: [number, number][] = [];
  const lines = source.split("\n").map((line, index) => {
    let at: number;
    while ((at = line.indexOf("§")) >= 0) {
      expected.push([index + 1, at + 1]);
      line = line.slice(0, at) + line.slice(at + 1);
    }
    return line;
  });
  return { source: lines.join("\n"), expected };
}

function cases(name: string, list: [string, ...Parameters<typeof screen>][]) {
  test(name, async t => {
    for (const [title, ...args] of list) {
      await t.test(title, context => {
        const { source, expected } = screen(...args);
        const { config } = project(context, { "Screen.tsx": source });
        assert.deepEqual(reach(config).map(d => [d.line, d.column]), expected, source);
      });
    }
  });
}

const btn = '<button />';
const save = '<button id="save" />';

cases("warns: no id, or a literal id which no group lists", [
  ["no id", `§${btn}`],
  ["unlisted literal", `§${save}`],
  ["literal in braces", '§<button id={"save"} />'],
  ["const id", '§<button id={name} />', 'const name = "save";'],
  ["input", `<div class={s.base}>§<input value={props.id} /></div>`],
  ["spatial needs targets too", `§${save}`, "", '<FocusGroup id="g" kind="spatial" targets={["a"]} />'],
  ["disabled by a signal", '§<button disabled={off()} />', "const [off] = createSignal(false);"],
  ["shown by a signal", `<Show when={open()}>§${btn}</Show>`, "const [open] = createSignal(false);"],
  ["ternary on a prop of the screen", `{props.flag ? §${btn} : null}`],
  ["TV branch of a ternary", `{tv() ? §${btn} : null}`, "const tv = useTvMode();"],
  ["TV branch of Show", `<Show when={tv()}>§${btn}</Show>`, "const tv = useTvMode();"],
  ["TV branch after not", `{!tv() ? null : §${btn}}`, "const tv = useTvMode();"],
  ["TV and something", `<Show when={tv() && props.flag}>§${btn}</Show>`, "const tv = useTvMode();"],
  ["shown in one state", `<div class={t.row}><div class={t.reveal}>§${btn}</div></div>`, "", undefined,
    'import t from "./t.module.css";'],
  ["as const targets", `§${save}`, 'const all = ["a"] as const;', '<FocusGroup id="g" targets={all} />'],
  ["For", `<For each={props.list}>{() => §${btn}}</For>`],
  ["fallback of a plain Show", `<Show when={props.flag} fallback={§${btn}}><span>{props.id}</span></Show>`],
]);

cases("silent: listed, or no group to speak of", [
  ["listed", save, "", '<FocusGroup id="g" targets={["a", "save"]} />'],
  ["listed by a const", '<button id={name} />', 'const name = "save";', '<FocusGroup id="g" targets={["a", name]} />'],
  ["listed by a second group", save, "", '<FocusGroup id="g" targets={["a"]} /><FocusGroup id="h" targets={["save"]} />'],
  ["listed in one branch of targets", save, "", '<FocusGroup id="g" targets={props.flag ? ["a"] : ["save"]} />'],
  ["no group", btn, "", "<span>{props.id}</span>"],
  ["group without targets", btn, "", '<FocusGroup id="g" />'],
  ["group without id", btn, "", '<FocusGroup targets={["a"]} />'],
]);

cases("silent: a computed id or computed targets", [
  ["id from a prop", '<button id={props.id} />'],
  ["id from a signal", '<button id={name()} />', 'const [name] = createSignal("save");'],
  ["id template", '<button id={`row-${props.id}`} />'],
  ["targets from a prop", save, "", '<FocusGroup id="g" targets={props.list} />'],
  ["targets from a function", save, "", '<FocusGroup id="g" targets={props.list.map(x => x)} />'],
  ["targets with a template", save, "", '<FocusGroup id="g" targets={[`x-${props.id}`]} />'],
  ["targets with a spread", save, "", '<FocusGroup id="g" targets={["a", ...props.list]} />'],
  ["named array may change", save, "", '<FocusGroup id="g" targets={ids} />'],
  ["one open group of two", save, "", '<FocusGroup id="g" targets={["a"]} /><FocusGroup id="h" targets={props.list} />'],
]);

cases("silent: disabled or never shown", [
  ["disabled", '<button disabled />'],
  ["disabled true", '<button disabled={true} />'],
  ["Show false", `<Show when={false}>${btn}</Show>`],
  ["false and", `<Show when={false && props.flag}>${btn}</Show>`],
  ["const false", `<Show when={never}>${btn}</Show>`, "const never = false;"],
  ["true ternary", `{true ? null : ${btn}}`],
  ["display none", '<button class={s.off} />'],
  ["display none above", `<div class={s.off}>${btn}</div>`],
  ["hidden by a media query", `<div class={s.wide}>${btn}</div>`],
  ["shown only by a media query", `<div class={s.phone}>${btn}</div>`],
  ["merge default", `<Show when={p.flag}>${btn}</Show>`, "const p = merge({ flag: false }, props);"],
]);

cases("silent: another device", [
  ["usePlatform, one branch", `{p === "web" ? ${btn} : null}`, "const p = usePlatform();"],
  ["usePlatform, both branches", `{p === "android" ? ${btn} : ${btn}}`, "const p = usePlatform();"],
  ["usePlatform in Show", `<Show when={usePlatform() === "web"} fallback={${btn}}>${btn}</Show>`],
  ["not TV", `<Show when={!tv() && props.flag}>${btn}</Show>`, "const tv = useTvMode();"],
  ["else of TV", `{tv() ? null : ${btn}}`, "const tv = useTvMode();"],
  ["fallback of a TV Show", `<Show when={tv()} fallback={${btn}}><span>{props.id}</span></Show>`, "const tv = useTvMode();"],
  ["useTvMode()() inline", `<Show when={!useTvMode()()}>${btn}</Show>`],
  ["TV or something", `<Show when={tv() || props.flag}>${btn}</Show>`, "const tv = useTvMode();"],
  ["through a memo", `<Show when={phone()}>${btn}</Show>`,
    "const w = useWindowClass(); const phone = createMemo(() => w() === \"compact\");"],
  ["through a hook", `<Show when={phone()}>${btn}</Show>`, "const phone = useForm();", undefined,
    'function useForm() { const w = useWindowClass(); return createMemo(() => w() === "compact"); }'],
  ["after a device Match", `<Switch fallback={${btn}}><Match when={tv()}><span>{props.id}</span></Match><Match when={props.flag}>${btn}</Match></Switch>`,
    "const tv = useTvMode();"],
  ["For over a device list", `<For each={p === "web" ? props.list : []}>{() => ${btn}}</For>`, "const p = usePlatform();"],
]);

/** A screen `Screen` in Screen.tsx which uses components of other files. */
function parts(body: string, files: Record<string, string>, group = '<FocusGroup id="g" targets={["a"]} />') {
  const names = Object.keys(files).map(file => file.replace(".tsx", ""));
  return {
    "Screen.tsx": header + names.map(name => `import { ${name} } from "./${name}";`).join("\n") + [
      "", "export function Screen(props: { flag: boolean }) {", `  return <div class={s.base}>${group}<button id="a" />${body}</div>;`, "}", "",
    ].join("\n"),
    ...Object.fromEntries(Object.entries(files).map(([file, text]) => [file, header + text + "\n"])),
  };
}
const card = (body: string, props = "{ flag?: boolean; name?: string; children?: unknown }") =>
  `export function Card(props: ${props}) { return ${body}; }`;
const withChildren = (body: string) => card(body, "{ flag?: boolean; children?: any }");

function files(name: string, list: [string, Record<string, string>, string[]][]) {
  test(name, async t => {
    for (const [title, sources, expected] of list) {
      await t.test(title, context => {
        const { config } = project(context, sources);
        assert.deepEqual(reach(config).map(d => d.file), expected, JSON.stringify(sources, null, 1));
      });
    }
  });
}

files("components: groups and controls across files", [
  ["control in a component", parts("<Card />", { "Card.tsx": card(`<div class={s.base}>${btn}</div>`) }), ["Card.tsx"]],
  ["group in a component", parts(`<Card />${btn}`, { "Card.tsx": card('<FocusGroup id="c" targets={["b"]} />') }, ""), ["Screen.tsx", "Screen.tsx"]],
  ["listed by the group of a component", parts(`<Card />${save}`, { "Card.tsx": card('<FocusGroup id="c" targets={["save"]} />') }), []],
  ["a part without a group of its own is not a screen", parts("<Card />", { "Card.tsx": card(`<div class={s.base}>${btn}</div>`) }, ""), []],
  ["children", parts(`<Card>${btn}</Card>`, { "Card.tsx": withChildren("<div class={s.base}>{props.children}</div>") }), ["Screen.tsx"]],
  ["children which are not rendered", parts(`<Card>${btn}</Card>`, { "Card.tsx": withChildren("<div />") }), []],
  ["children on another device", parts(`<Card>${btn}</Card>`,
    { "Card.tsx": withChildren('<div class={s.base}><Show when={usePlatform() === "web"}>{props.children}</Show></div>') }), []],
  ["children hidden by CSS of the component", parts(`<Card>${btn}</Card>`,
    { "Card.tsx": withChildren("<div class={s.off}>{props.children}</div>") }), []],
  ["a property which is not given", parts("<Card />", { "Card.tsx": card(`<div class={s.base}><Show when={props.flag === true}>${btn}</Show></div>`) }), []],
  ["a property given true", parts("<Card flag />", { "Card.tsx": card(`<div class={s.base}><Show when={props.flag === true}>${btn}</Show></div>`) }), ["Card.tsx"]],
  ["a property given false", parts("<Card flag={false} />", { "Card.tsx": card(`<div class={s.base}>{props.flag ? ${btn} : null}</div>`) }), []],
  ["a property given by the screen's props", parts("<Card flag={props.flag} />",
    { "Card.tsx": card(`<div class={s.base}>{props.flag ? ${btn} : null}</div>`) }), ["Card.tsx"]],
  ["a property from the device", parts('<Card flag={usePlatform() === "web"} />',
    { "Card.tsx": card(`<div class={s.base}>{props.flag ? ${btn} : null}</div>`) }), []],
  ["two uses, one warning", parts("<Card /><Card />", { "Card.tsx": card(`<div class={s.base}>${btn}</div>`) }), ["Card.tsx"]],
]);

const other = (group: string) => header + 'import { Card } from "./Card";\n' +
  `export function Other() { return <div class={s.base}>${group}<Card /></div>; }\n`;
const shared = (group: string) => ({ ...parts("<Card />", { "Card.tsx": card(`<div class={s.base}>${save}</div>`) }), "Other.tsx": other(group) });

const button = 'export function Button(props: { id?: string; buttonId?: string; flag?: boolean }) { ' +
  'return <div class={s.base}><button id={props.id} /></div>; }';
const renamed = button.replace("id={props.id}", "id={props.buttonId}");
const through = 'import { Button } from "./Button";\n' +
  'export function Row(props: { id?: string }) { return <div class={s.base}><Button id={props.id} /></div>; }';
/** A screen which uses `Button`, or `Row` which passes its `id` on to `Button`. */
const wrapped = (body: string, inner = button) => parts(body, { "Button.tsx": inner });
const chained = (body: string) => ({ ...parts(body, { "Row.tsx": through }), "Button.tsx": header + button + "\n" });

/** Each warning as its file, the marked text it points at and its message. */
function calls(name: string, list: [string, Record<string, string>, [string, string, RegExp][]][]) {
  test(name, async t => {
    for (const [title, sources, expected] of list) {
      await t.test(title, context => {
        const { config } = project(context, sources);
        const found = reach(config);
        assert.deepEqual(found.map((d, index) => [d.file, sources[d.file].split("\n")[d.line - 1].slice(d.column - 1)
          .slice(0, expected[index]?.[1].length)]), expected.map(([file, text]) => [file, text]), JSON.stringify(sources, null, 1));
        expected.forEach(([, , message], index) => assert.match(found[index].message, message));
      });
    }
  });
}

calls("a wrapper: the call which has to give the id", [
  ["not given", wrapped("<Button />"), [["Screen.tsx", "<Button />", /this <Button>: it passes no id to its <button>.*Pass id and add/]]],
  ["given undefined", wrapped("<Button id={undefined} />"), [["Screen.tsx", "<Button id={undefined} />", /passes no id/]]],
  ["an unlisted literal", wrapped('<Button id="save" />'),
    [["Screen.tsx", '<Button id="save" />', /<Button id="save">: no FocusGroup.*its <button>/]]],
  ["listed", wrapped('<Button id="a" />'), []],
  ["given null", wrapped("<Button id={null} />", button.replace("id?: string;", "id?: string | null;")), [["Screen.tsx", "<Button id={null} />", /passes no id/]]],
  ["two ids of one call", wrapped("<Button />", button.replace("<button id={props.id} />",
    "<button id={props.id} /><button id={props.buttonId} />")),
    [["Screen.tsx", "<Button />", /passes no buttonId/], ["Screen.tsx", "<Button />", /passes no id/]]],
  ["another name, only id given", wrapped('<Button id="save" />', renamed),
    [["Screen.tsx", '<Button id="save" />', /this <Button>: it passes no buttonId/]]],
  ["another name, unlisted", wrapped('<Button buttonId="save" />', renamed),
    [["Screen.tsx", '<Button buttonId="save" />', /<Button buttonId="save">/]]],
  ["two calls", wrapped("<Button /><Button />"), [["Screen.tsx", "<Button /><Button />", /passes no id/],
    ["Screen.tsx", "<Button />", /passes no id/]]],
  ["a chain, not given", chained("<Row />"), [["Screen.tsx", "<Row />", /this <Row>: it passes no id to its <button>/]]],
  ["a chain, unlisted", chained('<Row id="save" />'), [["Screen.tsx", '<Row id="save" />', /<Row id="save">/]]],
  ["a chain, listed", chained('<Row id="a" />'), []],
  ["a chain, computed at the top", chained("<Row id={String(props.flag)} />"), []],
  ["a spread on the call", { ...chained("<Row />"), "Row.tsx": header + through.replace("return", "const rest = omit(props); return")
    .replace("<Button id={props.id} />", "<Button {...rest} />") + "\n" }, []],
  ["a computed value", wrapped("<Button id={props.flag ? \"x\" : \"y\"} />"), []],
  ["a property of the screen itself", { "Screen.tsx": parts("<Button id={props.name} />", { "Button.tsx": button })["Screen.tsx"]
    .replace("flag: boolean", "flag: boolean; name?: string"), "Button.tsx": header + button + "\n" }, []],
  ["a fallback in the wrapper", wrapped("<Button />", button.replace("id={props.id}", 'id={props.id ?? "a"}')), []],
  ["merge in the wrapper", wrapped("<Button />",
    button.replace("return", 'const p = merge({ id: "a" }, props); return').replace("id={props.id}", "id={p.id}")), []],
  ["the wrapper is the screen", { "Button.tsx": header + button.replace("<button id", '<FocusGroup id="g" targets={["a"]} /><button id') + "\n" }, []],
]);

// A button behind a condition which the call decides: `interactive={false}` hides it.
const toggled = (setup: string, when: string) => 'export function Button(props: { id?: string; on?: boolean; n?: number }) { ' +
  `${setup} return <div class={s.base}><Show when={${when}}><button id={props.id} /></Show></div>; }`;
const behind: [string, string, string][] = [
  ["an accessor", "const on = () => props.on !== false;", "on()"],
  ["a memo", "const on = createMemo(() => props.on !== false);", "on()"],
  ["a block which returns", "const on = () => { return props.on !== false; };", "on()"],
  ["an accessor of an accessor", "const off = () => props.on === false; const on = () => !off();", "on()"],
  ["a function which is not followed", "const on = () => { const x = props.on; return x !== false; };", "on()"],
  ["a helper", "const on = (x?: boolean) => x !== false;", "on(props.on)"],
  ["a default", "const on = () => props.on ?? true;", "on()"],
  ["a ternary", 'const on = () => (props.on ?? true) ? "yes" : "no";', 'on() === "yes"'],
  ["a declared function", "function on() { const x = props.on; return x !== false; }", "on()"],
  ["a parameter with a default", "const on = (x = props.on) => x !== false;", "on()"],
];
/** The conditions the build works out: a call which shows the button still has to give it an id. */
const followed = ["an accessor", "a memo", "a block which returns", "an accessor of an accessor", "a default", "a ternary"];

calls("a wrapper: a condition of its own", behind.flatMap(([title, setup, when]): Parameters<typeof calls>[1] => [
  [`${title}, hidden by the call`, wrapped("<Button on={false} />", toggled(setup, when)), []],
  [`${title}, decided by a signal of the screen`, wrapped("<Button on={String(props.flag) === \"a\"} />", toggled(setup, when)),
    [["Screen.tsx", "<Button on=", /passes no id/]]],
  [`${title}, the call leaves it to the wrapper`, wrapped("<Button />", toggled(setup, when)),
    followed.includes(title) ? [["Screen.tsx", "<Button />", /passes no id/]] : []],
]));

// A button chosen by a property with a default, as a `Button` with variants does.
const variants = 'export function Button(props: { id?: string; variant?: string }) { const variant = () => props.variant ?? "default"; ' +
  'return <div class={s.base}><Switch fallback={<button id={props.id} />}>' +
  '<Match when={variant() === "quiet"}><button id={props.id} /></Match></Switch></div>; }';

calls("a wrapper with variants", [
  ["the default", wrapped("<Button />", variants), [["Screen.tsx", "<Button />", /passes no id/]]],
  ["a variant", wrapped('<Button variant="quiet" />', variants), [["Screen.tsx", "<Button variant", /passes no id/]]],
  ["listed", wrapped('<Button id="a" />', variants), []],
  ["a fallback value on the way", { ...chained("<Row />"), "Row.tsx": header + through.replace("id={props.id}", 'id={props.id ?? "z"}') + "\n" }, []],
]);

calls("a wrapper on several screens", [
  ["listed on one of them by the same call", { ...parts("<Card />", { "Card.tsx": 'import { Button } from "./Button";\n' +
    card('<div class={s.base}><Button id="save" /></div>') }), "Button.tsx": header + button + "\n",
    "Other.tsx": other('<FocusGroup id="o" targets={["save"]} />') }, []],
]);

files("a component of several screens", [
  ["listed on neither: one warning", shared('<FocusGroup id="o" targets={["x"]} />'), ["Card.tsx"]],
  ["listed on one", shared('<FocusGroup id="o" targets={["save"]} />'), []],
  ["computed on one", shared('<FocusGroup id="o" targets={["x"].map(n => n)} />'), []],
  ["a screen without groups says nothing", shared(""), ["Card.tsx"]],
]);

// A part with a group of its own, used only where its button is not judged.
const own = card(`<div class={s.base}><FocusGroup id="c" targets={["y"]} />${save}</div>`);
const elsewhere = 'import { Card } from "./Card";\nexport function Home() { return <div class={s.base}>' +
  '<Show when={usePlatform() === "web"}><Card /></Show></div>; }\n';

test("a part which another component uses is not a screen of its own, unless it is a route", context => {
  const route = (path: string, name: string) => `import { createFileRoute } from "@plasma-media/kiln";\n` +
    `import { ${name} } from "../${name}";\nexport const Route = createFileRoute("${path}")({ component: ${name} });\n`;
  const sources = { "Card.tsx": header + own + "\n", "Home.tsx": header + elsewhere };
  assert.deepEqual(reach(project(context, sources).config), []);
  const { config } = project(context, { ...sources, "routes/index.ts": route("/", "Home"), "routes/card.ts": route("/card", "Card") },
    { routeRoot: "src/routes" });
  assert.deepEqual(reach(config).map(d => d.file), ["Card.tsx"]);
});

test("the message, exit code 0 and the same warnings from check and both targets", context => {
  const { source } = screen(`§${btn}\n    §${save}`);
  const { root, config } = project(context, { "Screen.tsx": source });
  const found = reach(config);
  assert.deepEqual(found.map(d => [d.level, d.message]), [
    ["warning", "The arrow keys cannot reach this <button>: it has no id, and the arrows move only to the ids in " +
      "the targets of a FocusGroup. Give it an id and add that id to targets."],
    ["warning", 'The arrow keys cannot reach <button id="save">: no FocusGroup of its screen lists this id. ' +
      "Add the id to the targets of a group."],
  ]);
  for (const target of ["compose", "dom"] as const) {
    const out = join(root, `out-${target}`);
    const result = build({ config, target, out });
    assert.deepEqual(result.diagnostics, found, target);
    assert.ok(result.manifest && existsSync(join(out, "manifest.json")), target);
    const run = spawnSync(process.execPath, [bin, "build", "--config", config, "--target", target, "--out", out], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /^Screen\.tsx:\d+:5: warning KFOC0005: /m);
  }
  const run = spawnSync(process.execPath, [bin, "check", "--config", config], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr.match(/KFOC0005/g)?.length, 2);
});
