import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { compileCss } from "../../core/style/index.ts";
import { checkTarget, targetInput, type KilnTarget, type TargetInput } from "../../core/target/index.ts";
import { compose } from "../../targets/compose/index.ts";
import { dom } from "../../targets/web/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");

function setup(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-theme-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) rmSync(join(root, "src/screens", file), { recursive: true });
  for (const [rel, content] of Object.entries(files)) writeFileSync(join(root, "src/screens", rel), content);
  const result = analyze(join(root, "kiln.config.json"));
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources,
  };
  return { result, input };
}

const css = (source: string) => compileCss([{ file: "a.module.css", source }]);
const codes = (source: string) => css(source).diagnostics.filter(item => item.level === "error").map(item => item.code);
const root = ":root { --bg: #101014; --fg: #f4f3f8; --radius: 8px; --card: var(--bg); --rgb: 1, 2, 3; }\n";

test("a token is themed only when a theme gives it another value", () => {
  const { ir, diagnostics } = css(root + `
    :root, [data-theme="dark"] { --x: #000000 }
    [data-theme="light"] { --bg: #ffffff; --radius: 8px; --fg: var(--fg) }`);
  assert.deepEqual(diagnostics.filter(item => item.code !== "KCSS0009"), []);
  assert.deepEqual(ir.themes?.tokens, [{ name: "--bg", color: "#101014" }]);
  assert.deepEqual({ ...ir.themes!.themes.light["--bg"] }, { color: "#ffffff" });
  assert.deepEqual(Object.keys(ir.themes!.themes), ["dark", "light"]);
});

test("a token made of a themed one stays where it is declared; a theme may make its own", () => {
  const { ir } = css(root + `[data-theme="a"] { --bg: #ffffff; --fg: var(--bg) }
    .c { color: var(--card); border-color: var(--bg); border-radius: var(--radius) }`);
  const declarations = ir.modules[0].rules[0].declarations;
  assert.equal(declarations.color.css, "#101014", "--card is the value of :root");
  assert.equal(declarations["border-top-color"].css, "var(--bg)");
  assert.equal(declarations["border-top-left-radius"].css, "8px");
  assert.deepEqual({ ...ir.themes!.themes.a["--fg"] }, { ref: "--bg" });
});

test("a theme reference to a token it does not declare takes what the element has", () => {
  const { ir } = css(`:root { --a: #111111; --b: #222222 }
    [data-theme="x"] { --a: var(--b) }`);
  assert.deepEqual({ ...ir.themes!.themes.x["--a"] }, { color: "#222222" });
  const themed = css(`:root { --a: #111111; --b: #222222 }
    [data-theme="x"] { --a: var(--b) } [data-theme="y"] { --b: #333333 }`).ir;
  assert.deepEqual({ ...themed.themes!.themes.x["--a"] }, { ref: "--b" });
});

test("the last block of a theme wins, across files", () => {
  const { ir } = compileCss([
    { file: "a.module.css", source: ':root { --bg: #000000 } [data-theme="l"] { --bg: #111111 }' },
    { file: "b.module.css", source: '[data-theme="l"] { --bg: #222222 }' },
  ]);
  assert.deepEqual({ ...ir.themes!.themes.l["--bg"] }, { color: "#222222" });
});

test("without a theme block nothing changes in the IR", () => {
  const { ir } = css(root + ".c { color: var(--bg) }");
  assert.equal("themes" in ir, false);
  assert.equal(ir.modules[0].rules[0].declarations.color.css, "#101014");
});

test("errors of theme blocks", () => {
  const theme = (body: string) => root + `[data-theme="l"] { ${body} }`;
  assert.deepEqual(codes(theme("color: red")), ["KCSS0028"]);
  assert.deepEqual(codes(theme("--nope: #000000")), ["KCSS0006"]);
  assert.deepEqual(codes(theme("--bg: var(--nope)")), ["KCSS0006"]);
  assert.deepEqual(codes(theme("--bg: #000000 !important")), ["KCSS0005"]);
  assert.deepEqual(codes(theme("--bg: var(--fg); --fg: var(--bg)")).includes("KCSS0009"), true);
  for (const value of ["--radius: 4px", "--bg: 1px", "--bg: currentColor", "--bg: inherit",
    "--bg: linear-gradient(#000000, #ffffff)", "--card: var(--radius)"]) {
    assert.deepEqual(codes(theme(value)), ["KCSS0029"], value);
  }
  assert.deepEqual(codes(theme("--bg: #000000; --rgb: 4, 5, 6")), ["KCSS0029"]);
  // A colour of CSS which Kiln reads nowhere is that error, not "not a colour".
  for (const value of ["red", "hsl(0, 50%, 50%)"]) assert.deepEqual(codes(theme(`--bg: ${value}`)), ["KCSS0002"], value);
  assert.deepEqual(codes(theme("--bg: #000000; --card: rgba(var(--bg), 0.5)")), ["KCSS0030"]);
  assert.deepEqual(codes(theme("--bg: #000000") + ".c { color: rgb(var(--bg)) }"), ["KCSS0030"]);
  for (const selector of ['[data-theme="l"] .c', '.c[data-theme="l"]', '[data-theme="l"]:hover', '.c, [data-theme="l"]',
    '[data-theme]', '[data-theme="l"] > .c']) {
    assert.ok(codes(root + `${selector} { --bg: #000000 }`).includes("KCSS0031"), selector);
  }
  for (const rule of ["@media (min-width: 1px)", "@supports (display: flex)"]) {
    const found = css(root + `${rule} { [data-theme="l"] { --bg: #000000 } }`).diagnostics;
    assert.ok(found.some(item => item.code === "KCSS0031"), rule);
  }
  const [first] = css(theme("--radius: 4px")).diagnostics;
  assert.equal(first.line, 2);
});

const screen = (attribute: string, setup = "") => ({
  "Page.module.css": root + '[data-theme="light"] { --bg: #ffffff }\n.p { background-color: var(--bg); }',
  "Page.tsx": [
    'import { createSignal } from "@plasma-media/kiln";',
    'import styles from "./Page.module.css";',
    "export function Page() {",
    setup,
    `  return <main class={styles.p} ${attribute}><span>{1}</span></main>;`,
    "}", "",
  ].join("\n"),
});

test("the value of data-theme", context => {
  const errorsOf = (attribute: string, code = "") =>
    setup(context, screen(attribute, code)).result.diagnostics.filter(item => item.level === "error");
  for (const [attribute, code] of [
    ['data-theme="light"', ""], ['data-theme={"light"}', ""], ["data-theme={undefined}", ""], ["data-theme={null}", ""],
    ["data-theme={theme()}", '  const [theme] = createSignal<"light" | undefined>(undefined);'],
    ['data-theme={on() ? "light" : undefined}', "  const [on] = createSignal(false);"],
  ]) assert.deepEqual(errorsOf(attribute, code), [], attribute);
  for (const [attribute, code, expected] of [
    ['data-theme="sepia"', "", /no \[data-theme="sepia"\] block/],
    ['data-theme="dark"', "", /no \[data-theme="dark"\] block/],
    ["data-theme={theme()}", '  const [theme] = createSignal("light");', /union of string literals/],
    ["data-theme", "", /union of string literals/],
    ["data-theme={theme()}", '  const [theme] = createSignal<"light" | "sepia">("light");', /sepia/],
  ] as const) {
    const found = errorsOf(attribute, code);
    // A bare attribute is `true`: TypeScript refuses it as well.
    const own = found.filter(item => item.code !== "KFR0001");
    assert.deepEqual(own.map(item => item.code), ["KCSS0032"], attribute);
    assert.match(own[0].message, expected);
    assert.equal(own[0].line, 5);
  }
});

test("data-theme on a component is an error", context => {
  const { result } = setup(context, {
    ...screen(""),
    "Other.tsx": 'import { Page } from "./Page.tsx";\nexport function Other() { return <Page data-theme="light" />; }\n',
  });
  assert.ok(result.diagnostics.some(item => item.code === "KCSS0032"), JSON.stringify(result.diagnostics));
});

const files = (outputs: ReadonlyMap<string, string | Uint8Array>) => Object.fromEntries([...outputs].map(([path, text]) => [path, String(text)]));

test("web: themed tokens are custom properties, the rest is inlined; unused ones are not printed", context => {
  const { input, result } = setup(context, {
    "Page.module.css": `:root { --bg: #101014; --fg: #f4f3f8; --radius: 8px; --unused: #000000; --card: #222222; }
      [data-theme="light"] { --bg: #ffffff; --fg: #15151a; --unused: #ff0000; --card: var(--bg); }
      [data-theme="sepia"] { --bg: #eeddcc; }
      .p { background-color: var(--card); color: var(--fg); border-radius: var(--radius); }`,
    "Page.tsx": `import styles from "./Page.module.css";
      export function Page() { return <main class={styles.p} data-theme="light"><span>{1}</span></main>; }`,
  });
  assert.deepEqual(result.diagnostics.filter(item => item.level === "error"), []);
  const out = files(dom.emit(input))["styles.css"];
  assert.match(out, /:root \{\n  --bg: #101014;\n  --card: #222222;\n  --fg: #f4f3f8;\n\}/);
  assert.match(out, /\[data-theme="light"\] \{\n  --bg: #ffffff;\n  --fg: #15151a;\n  --card: var\(--bg\);\n\}/);
  assert.doesNotMatch(out, /sepia|--unused|--radius/);
  assert.match(out, /background-color: var\(--card\);/);
  assert.match(out, /border-top-left-radius: 8px;/);
  const screen = Object.entries(files(dom.emit(input))).find(([path]) => path.endsWith("Page.tsx"))![1];
  assert.match(screen, /data-theme="light"/);
});

test("a token of the token file is themed like one of :root", () => {
  const source = '[data-theme="l"] { --rim: #000000 } .c { color: var(--rim) }';
  const { ir, diagnostics } = compileCss([{ file: "a.module.css", source }], { "--rim": "#f4f3f8" });
  assert.deepEqual(diagnostics.filter(item => item.level === "error"), []);
  assert.deepEqual(ir.themes?.tokens, [{ name: "--rim", color: "#f4f3f8" }]);
  assert.equal(ir.modules[0].rules[0].declarations.color.css, "var(--rim)");
});

test("compose: only used themes and themed tokens of the output reach the set", context => {
  const { input, result } = setup(context, {
    "Page.module.css": `:root { --bg: #101014; --unused: #000001; }
      [data-theme="light"] { --bg: #ffffff; --unused: #ff0000; }
      [data-theme="sepia"] { --bg: #eeddcc; }
      .p { background-color: var(--bg); }`,
    "Page.tsx": `import styles from "./Page.module.css";
      export function Page() { return <main class={styles.p} data-theme="light"><span>{1}</span></main>; }`,
  });
  assert.deepEqual(result.diagnostics.filter(item => item.level === "error"), []);
  const out = files(compose.emit(input));
  const set = Object.entries(out).find(([path]) => path.endsWith("KilnThemes.kt"))![1];
  assert.match(set, /"light"/);
  assert.match(set, /101014/i);
  assert.match(set, /FFFFFF/i);
  assert.doesNotMatch(set, /sepia|EEDDCC|000001|FF0000/i);
});

test("an SVG attribute takes no token, and the error says what does", context => {
  const { result } = setup(context, {
    ...screen(""),
    "Page.tsx": `export function Page() {
      return <main><svg viewBox="0 0 1 1" aria-hidden="true"><rect width="1" height="1" fill="var(--bg)" /></svg></main>; }`,
  });
  const found = result.diagnostics.find(item => item.code === "K127")!;
  assert.match(found.message, /fill="currentColor"/);
  assert.equal(found.line, 2);
});

// KILN-44: the folding of `usePlatform()` rebuilds the values of the tree; the themes must survive it.
const themedCss = root + `
[data-theme="light"] { --bg: #ffffff } [data-theme="dark"] { --bg: #000000 } [data-theme="neon"] { --bg: #00ff00 }
.p { display: flex; flex-direction: column; background-color: var(--bg); }`;

/** The theme blocks of the web output and the set of Compose, with the screens which name `KilnThemed`. */
function themeOutput(input: TargetInput, target: KilnTarget, platform: string, mode?: boolean) {
  const own = mode === undefined ? { ...target, tvMode: {} } : { ...target, tvMode: { [platform]: mode } };
  const out = files(target.emit(targetInput(own, input, platform)));
  if (target.id === "dom") return { blocks: out["styles.css"].match(/\[data-theme="\w+"\] \{[^}]*\}/g) ?? [], themed: [] };
  const set = Object.entries(out).find(([path]) => path.endsWith("KilnThemes.kt"))?.[1];
  const themed = Object.values(out).flatMap(text => text.match(/KilnThemed\(.*/g) ?? []);
  return { blocks: [...set?.matchAll(/"(light|dark|neon)"/g) ?? []].map(match => match[1]), themed };
}

const themeNamesOf = (blocks: string[]) => blocks.map(block => /light|dark|neon/.exec(block)![0]).sort();

const theme = '  const [theme] = createSignal<"light" | "neon">("light");';
/** `body` is the markup inside `<main>`; `call` reads a constant of the build. */
const page = (call: string, attribute: string, body = "<span>{1}</span>", extra = "") => ({
  "Page.module.css": themedCss,
  "Page.tsx": `import { createContext, createSignal, Show, Switch, Match, usePlatform, useTvMode, type Children } from "@plasma-media/kiln";
import styles from "./Page.module.css";
${extra}
export function Page(props: { skin: "light" | "neon" }) {
  ${call}
${theme}
  return <main class={styles.p} ${attribute}>${body}</main>;
}
`,
});

const calls = {
  usePlatform: ['const here = usePlatform() === "tizen";', "<Show when={here}><span>{2}</span></Show>"],
  useTvMode: ["const tv = useTvMode();", "<Show when={tv()}><span>{2}</span></Show>"],
} as const;

function analyzed(context: TestContext, sources: Record<string, string>) {
  const { input, result } = setup(context, sources);
  assert.deepEqual(result.diagnostics.filter(item => item.level === "error"), []);
  return input;
}

test("themes stay in a file which calls usePlatform() or useTvMode()", context => {
  for (const [attribute, expected] of [
    ["data-theme={theme()}", ["light", "neon"]], ["data-theme={props.skin}", ["light", "neon"]],
    ['data-theme="dark"', ["dark"]],
  ] as const) {
    const plain = analyzed(context, page("", attribute));
    for (const [hook, [call, body]] of Object.entries(calls)) {
      const folded = analyzed(context, page(call, attribute, `<span>{1}</span>${body}`));
      for (const [target, platform] of [[dom, "web"], [compose, "android"]] as const) {
        for (const mode of hook === "useTvMode" ? [undefined, true, false] : [undefined]) {
          const label = `${attribute} ${hook} ${platform} ${mode}`;
          const output = themeOutput(folded, target, platform, mode);
          assert.deepEqual(output, themeOutput(plain, target, platform), label);
          assert.deepEqual(target === dom ? themeNamesOf(output.blocks) : [...output.blocks].sort(), expected, label);
          assert.equal(output.themed.length, target === dom ? 0 : 1, label);
        }
      }
    }
  }
});

test("themes inside Show, in the children of a component and in another file", context => {
  const inner = "<div data-theme={theme()}><span>{3}</span></div>";
  const box = "function Box(props: { children?: Children }) { return <div>{props.children}</div>; }";
  for (const sources of [
    page("", "", `<Show when={usePlatform() !== "tizen"}>${inner}</Show>`),
    page("", "", `<Show when={theme() === "neon"} fallback={${inner}}><span>{usePlatform()}</span></Show>`),
    page("", "", `<Box><span>{usePlatform()}</span>${inner}</Box>`, box),
    {
      ...page("", "", "<span>{usePlatform()}</span><Other />", 'import { Other } from "./Other";'),
      "Other.tsx": `import { createSignal } from "@plasma-media/kiln";
export function Other() {
${theme}
  return ${inner};
}
`,
    },
  ]) {
    const input = analyzed(context, sources);
    assert.deepEqual(themeNamesOf(themeOutput(input, dom, "web").blocks), ["light", "neon"], sources["Page.tsx"]);
    const output = themeOutput(input, compose, "android");
    assert.deepEqual([...output.blocks].sort(), ["light", "neon"], sources["Page.tsx"]);
    assert.equal(output.themed.length, 1, sources["Page.tsx"]);
  }
});

test("only the themes of the live branch reach the output", context => {
  const div = (name: string) => `<div data-theme="${name}"><span>{4}</span></div>`;
  const on = 'const [on] = createSignal(false);';
  const android = 'usePlatform() === "android"';
  for (const [sources, ofAndroid, ofWeb] of [
    [page("", `data-theme={${android} ? "light" : "dark"}`), ["light"], ["dark"]],
    [page(`const skin = ${android} ? "light" : "dark";`, "data-theme={skin}"), ["light"], ["dark"]],
    [page(on, `data-theme={on() ? (${android} ? "light" : "dark") : undefined}`), ["light"], ["dark"]],
    [page(on, `data-theme={on() ? (${android} ? "light" : "dark") : "neon"}`), ["light", "neon"], ["dark", "neon"]],
    [page("", `data-theme={${android} ? theme() : "dark"}`), ["light", "neon"], ["dark"]],
    [page("", "", `{${android} ? ${div("light")} : ${div("dark")}}`), ["light"], ["dark"]],
    [page("", "", `<Show when={${android}} fallback={${div("dark")}}>${div("light")}</Show>`), ["light"], ["dark"]],
    [page("", "", `<Switch fallback={${div("dark")}}><Match when={${android}}>${div("light")}</Match></Switch>`), ["light"], ["dark"]],
  ] as const) {
    const input = analyzed(context, sources);
    assert.deepEqual([...themeOutput(input, compose, "android").blocks].sort(), ofAndroid, sources["Page.tsx"]);
    assert.deepEqual(themeNamesOf(themeOutput(input, dom, "web").blocks), ofWeb, sources["Page.tsx"]);
  }
});

test("a removed condition keeps the context provider around it", context => {
  const extra = 'const Name = createContext("none");';
  for (const body of [
    `<Show when={usePlatform() === "android"}><span>{2}</span></Show>`,
    `<Show when={usePlatform() === "web"} fallback={<span>{2}</span>}><span>{3}</span></Show>`,
    `{usePlatform() === "android" ? <span>{2}</span> : <span>{3}</span>}`,
    `<Switch><Match when={usePlatform() === "android"}><span>{2}</span></Match></Switch>`,
  ]) {
    const input = analyzed(context, page("", "", `<Name value={usePlatform()}>${body}</Name>`, extra));
    const out = Object.values(files(compose.emit(targetInput(compose, input, "android")))).join("\n");
    assert.match(out, /KilnProvide\(.*"android"/, body);
    assert.doesNotMatch(out, /usePlatform|useTvMode/i, body);
  }
});

test("data-theme without its theme names is a bug, not no theme", context => {
  const input = analyzed(context, page("", "data-theme={theme()}"));
  const main = input.views[0].components[0].body;
  assert.ok(main.kind === "tag");
  delete (main.attributes["data-theme"] as { themes?: string[] }).themes;
  assert.throws(() => dom.emit(input), /data-theme without its theme names/);
});
