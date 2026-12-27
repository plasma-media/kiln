/**
 * KILN-26, part B: the shipped linter settings and the compiler give the same answer. A linter may
 * miss what only the build sees (docs/dev/lint.md), but it never rejects what the build accepts.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import stylelint from "stylelint";
import { attributeHints, deprecatedImports, htmlAttributes, htmlTags, removedPrimitives, tagAttributes }
  from "@plasma-media/kiln-core/ir";
import { compileCss } from "@plasma-media/kiln-core/style";
import { cssValues } from "../css-answers.atoms.ts";
import { build } from "@plasma-media/kiln/cli";
import oxlint from "@plasma-media/kiln/oxlint";
import cssConfig, { kilnStylelint } from "@plasma-media/kiln/stylelint";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const oxlintBin = fileURLToPath(new URL("../node_modules/.bin/oxlint", import.meta.url));

/** Lines of `source` with an error of the linter and of the build, for both targets. */
function judge(context: TestContext, source: string) {
  const root = mkdtempSync(join(tmpdir(), "kiln-lint-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  const screen = join(root, "src/screens/Home.tsx");
  writeFileSync(screen, `import s from "./Home.module.css";\n${source}`);
  // A flex column: the probes stand beside each other, which a block container would not allow.
  writeFileSync(join(root, "src/screens/Home.module.css"), ".root { display: flex; flex-direction: column; }\n" +
    ':root { --ink: #000000; }\n[data-theme="light"] { --ink: #ffffff; }\n');
  const config = join(root, "oxlint.config.mjs");
  writeFileSync(config, `import kiln from ${JSON.stringify(import.meta.resolve("@plasma-media/kiln/oxlint"))};\n` +
    "export default { extends: [kiln] };\n");
  const run = spawnSync(oxlintBin, ["-c", config, "-f", "json", screen], { encoding: "utf8" });
  const report = JSON.parse(run.stdout) as { diagnostics: { severity: string; labels: { span: { line: number } }[] }[] };
  const linted = new Set(report.diagnostics.filter(d => d.severity === "error").map(d => d.labels[0].span.line));
  const built = (["compose", "dom"] as const).map(target => new Set(build({
    config: join(root, "kiln.config.json"), target, out: join(root, `out-${target}`),
  }).diagnostics.filter(d => d.level === "error" && d.file.endsWith("Home.tsx")).map(d => d.line)));
  // Line 1 of the file is the import of the styles.
  const shifted = (lines: Set<number>) => new Set([...lines].map(line => line - 1));
  return { linted: shifted(linted), built: built.map(shifted) };
}

/** One probe per line inside a screen; `wrong` says for each whether both have to reject it. */
function compare(context: TestContext, head: string[], probes: [string, boolean][], wrap: (lines: string[]) => string[]) {
  const lines = [...head, ...wrap(probes.map(([line]) => line))];
  const { linted, built } = judge(context, lines.join("\n") + "\n");
  for (const [probe, wrong] of probes) {
    const line = lines.indexOf(probe) + 1;
    assert.equal(linted.has(line), wrong, `oxlint: ${probe}`);
    for (const errors of built) assert.equal(errors.has(line), wrong, `build: ${probe}`);
  }
}

const screen = (lines: string[]) => [
  "export function Home(props: { text: string }) {", "  return <div class={s.root}>", ...lines, "  </div>;", "}",
];
const values: Record<string, string> = {
  id: 'id="a"', class: "class={s.root}", "aria-label": "aria-label={props.text}", ref: "ref={() => {}}",
  "data-theme": 'data-theme="light"',
  onFocus: "onFocus={() => {}}", onBlur: "onBlur={() => {}}", src: "src={props.text}", alt: 'alt=""',
  onLoad: "onLoad={() => {}}", onError: "onError={() => {}}", disabled: "disabled={false}",
  onClick: "onClick={() => {}}", onContextMenu: "onContextMenu={() => {}}", onKeyDown: "onKeyDown={() => {}}", onKeyUp: "onKeyUp={() => {}}", value: "value={props.text}", placeholder: "placeholder={props.text}",
  onInput: "onInput={() => {}}", onSubmit: "onSubmit={() => {}}", title: "title={props.text}", heading: "heading={1}",
  direction: 'direction="vertical"', modal: "modal={true}", open: "open={true}", style: 'style={{ width: "50%", height: "24px" }}',
  onclick: "onclick={() => {}}", oncontextmenu: "oncontextmenu={() => {}}",
  viewBox: 'viewBox="0 0 24 24"', preserveAspectRatio: 'preserveAspectRatio="xMidYMid meet"',
  "aria-hidden": 'aria-hidden="true"', role: 'role="img"',
  fill: 'fill="currentColor"', "fill-rule": 'fill-rule="evenodd"', stroke: 'stroke="#ffffff"',
  "stroke-width": 'stroke-width="2"', "stroke-linecap": 'stroke-linecap="round"',
  "stroke-linejoin": 'stroke-linejoin="round"', "stroke-miterlimit": 'stroke-miterlimit="4"',
  opacity: 'opacity="0.8"', "fill-opacity": 'fill-opacity="0.8"', "stroke-opacity": 'stroke-opacity="0.8"',
};
const required: Record<string, string[]> = { img: ["src"], input: ["value"], svg: ["viewBox", "aria-hidden", "style"] };
const element = (tag: string, attribute?: string) => `    <${tag} ${[...new Set([...required[tag] ?? [],
  ...attribute ? [attribute] : []])].map(name => values[name]).join(" ")} />`;

test("tags: what the catalog has passes both, other elements of HTML fail both", context => {
  const banned = (oxlint.rules["react/forbid-elements"] as [string, { forbid: { element: string }[] }])[1].forbid
    .map(entry => entry.element);
  assert.ok(banned.includes("article") && banned.includes("table") && !banned.includes("div"));
  compare(context, [], [
    ...Object.keys(htmlTags).map(tag => [element(tag), false] as [string, boolean]),
    ...banned.map(tag => [`    <${tag} />`, true] as [string, boolean]),
  ], screen);
});

test("attributes: every tag with every attribute of any tag", context => {
  const names = [...new Set([...htmlAttributes.filter(name => name !== "children"),
    ...Object.values(tagAttributes).flat(), ...Object.keys(attributeHints)])];
  const probes: [string, boolean][] = [];
  for (const tag of Object.keys(htmlTags)) for (const name of names) {
    assert.ok(values[name], `add a sample value for ${name}`);
    const allowed = (htmlAttributes as readonly string[]).includes(name) || Boolean(tagAttributes[tag]?.includes(name));
    probes.push([element(tag, name) + `{/* ${tag} ${name} */}`, !allowed]);
  }
  compare(context, [], probes, screen);
});

test("imports: former primitives and former packages", context => {
  const probes: [string, boolean][] = [
    ...Object.keys(removedPrimitives).map(name => [`import { ${name} } from "@plasma-media/kiln";`, true] as [string, boolean]),
    ...[...deprecatedImports].map((name, i) => [`import * as old${i} from "${name}";`, true] as [string, boolean]),
    ['import { For, Show, VirtualList, FocusGroup } from "@plasma-media/kiln";', false],
    ['import { createSignal as signal } from "@plasma-media/kiln";', false],
  ];
  const { linted, built } = judge(context, [...probes.map(([line]) => line), ...screen([])].join("\n") + "\n");
  probes.forEach(([probe, wrong], index) => {
    assert.equal(linted.has(index + 1), wrong, `oxlint: ${probe}`);
    for (const errors of built) assert.equal(errors.has(index + 1), wrong, `build: ${probe}`);
  });
});

test("globals: the build rejects every global which the linter does, and accepts the built-ins", context => {
  const banned = (oxlint.rules["no-restricted-globals"] as [string, ...{ name: string }[]]).slice(1)
    .map(entry => (entry as { name: string }).name);
  assert.ok(banned.includes("window") && !banned.includes("fetch") && !banned.includes("Date"));
  const probes: [string, boolean][] = [
    ...banned.map((name, i) => [`    const g${i} = ${name};`, true] as [string, boolean]),
    ...["Date.now()", "Math.abs(1)", "console.log(1)", "encodeURIComponent('a')", "structuredClone(1)",
      "setTimeout(() => {}, 1)", "JSON.stringify(1)"].map(code => [`    ${code};`, false] as [string, boolean]),
  ];
  compare(context, [], probes, lines =>
    ["export function Home() {", "  return <button onClick={() => {", ...lines, "  }} />;", "}"]);
});

async function cssRules(code: string, config: object = cssConfig) {
  const result = await stylelint.lint({ code, config: config as never });
  return result.results[0].warnings.map(warning => warning.text);
}
const buildErrors = (code: string) => compileCss([{ file: "a.module.css", source: code }]).diagnostics
  .filter(d => d.level === "error").map(d => d.code);

test("CSS: every value of the catalog which the build accepts passes Stylelint", async () => {
  const wrong: string[] = [], missed: string[] = [];
  for (const [property, value] of cssValues()) {
    const code = `.a { ${property}: ${value}; }`;
    const build = buildErrors(code).length > 0, linter = (await cssRules(code)).length > 0;
    if (linter && !build) wrong.push(code);
    if (build && !linter) missed.push(`${property}: ${value}`);
  }
  assert.deepEqual(wrong, []);
  // What only the build sees of single values; docs/dev/lint.md lists the same.
  assert.deepEqual(missed.sort(), [
    "animation-timing-function: steps(4)", "font-family: monospace", "font: 20px monospace",
    "font: italic bold 20px/30px monospace", "transform: matrix(1, 0, 0, 1, 10, 0)", "transform: skew(10deg)",
    "transition-timing-function: steps(4)", "visibility: visible",
  ]);
});

test("CSS: what the settings forbid, the build rejects too", async () => {
  const forbidden = [
    ".a { float: left; }", ".a { grid-column: 1; }", ".a { unknown: 1; }", ".a { width: 1vw; }",
    ".a { color: red !important; }", ".a .b { color: red; }", ".a > .b { color: red; }", ".a.b { color: red; }",
    ".a:hover > .b { color: red; }", ".a:hover .b:focus { color: red; }", ".a:hover .b .c { color: red; }",
    ".x, .a .b { color: red; }", ".a:leaving .b { color: red; }", ".a:hover .b::placeholder { color: red; }",
    "div { color: red; }", "#a { color: red; }", "* { color: red; }", "[id] { color: red; }",
    ".a::before { color: red; }", ".a:checked { color: red; }", ".a:hover:focus { color: red; }",
    "@supports (display: flex) { .a { color: red; } }", "@media (orientation: landscape) { .a { color: red; } }",
    ".a { display: grid; }", ".a { position: sticky; }", ".a { overflow: scroll; }", ".a { overflow-x: hidden; }",
    ".a { align-items: left; }",
  ];
  for (const code of forbidden) {
    assert.ok((await cssRules(code)).length, `stylelint accepts ${code}`);
    assert.ok(buildErrors(code).length, `the build accepts ${code}`);
  }
  const allowed = [
    ".a, .b:focus-visible { color: #f00; }", ".a:focus-within { color: #f00; }",
    ".a:hover .b, .a:focus-within .b { color: #f00; }", "@media (min-width: 600px) { .a:active .b { width: 1px; } }", ".a:leaving { opacity: 0; }", ":root { --x: 1px; }\n.a { width: var(--x); }",
    "@media (min-width: 600px) and (max-width: 900px) { .a { width: 1px; } }",
    "@starting-style { .a { opacity: 0; } }", "@keyframes k { from { opacity: 0; } 50% { opacity: 1; } to { opacity: 0; } }",
    ".a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }",
    ".a { DISPLAY: FLEX; width: calc(100% - 4px); color: inherit; }",
    ':root { --x: #000; }\n:root, [data-theme="d"] { --x: #000; }\n[data-theme="l"] { --x: #fff; }\n.a { color: var(--x); }',
  ];
  for (const code of allowed) {
    assert.deepEqual(await cssRules(code), [], code);
    assert.deepEqual(buildErrors(code), [], code);
  }
});

test("CSS: a message names the code of the build, and fewer targets are a choice", async () => {
  assert.match((await cssRules(".a { float: left; }"))[0], /KCSS0001/);
  assert.match((await cssRules(".a { width: 1vw; }"))[0], /KCSS0003/);
  assert.deepEqual(await cssRules(".a { width: 1px; }", kilnStylelint({ targets: ["compose"] })), []);
  assert.throws(() => kilnStylelint({ targets: ["ios"] }), /ios/);
});

test("oxfmt reads the shipped settings", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-fmt-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const config = join(root, "oxfmt.config.mjs");
  writeFileSync(config, `import kiln from ${JSON.stringify(import.meta.resolve("@plasma-media/kiln/oxfmt"))};\nexport default kiln;\n`);
  writeFileSync(join(root, "a.tsx"), "export const a = (x) => <div class='b'>{x}</div>\n");
  const oxfmtBin = fileURLToPath(new URL("../node_modules/.bin/oxfmt", import.meta.url));
  const run = spawnSync(oxfmtBin, ["-c", config, join(root, "a.tsx")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(readFileSync(join(root, "a.tsx"), "utf8"), 'export const a = x => <div class="b">{x}</div>;\n');
});

// Errors only: the plain correctness warnings of oxlint (an unused name) stay the application's matter.
test("the screens of bench, fixtures and conformance have no error of either linter", async context => {
  const repo = fileURLToPath(new URL("../../", import.meta.url));
  // Fixtures whose purpose is to be rejected, and the web shell, which is Solid and DOM, not screens.
  const rejected = /(?:^|\/)(?:node_modules|build|out|dist|web-app|broken|item5-negative|item19a-r2-neg\d|\.[^/]+)(?:\/|$)/;
  function sourceFiles(directory: string): string[] {
    return readdirSync(join(repo, directory), { withFileTypes: true }).flatMap(entry => {
      const path = `${directory}/${entry.name}`;
      if (rejected.test(path)) return [];
      return entry.isDirectory() ? sourceFiles(path) : [path];
    });
  }
  const files = ["bench", "fixtures", "conformance"].flatMap(sourceFiles);
  const screens = files.filter(name => name.endsWith(".tsx"));
  const sheets = files.filter(name => name.endsWith(".module.css"));
  assert.ok(screens.length > 20 && sheets.length > 10, `${screens.length} screens, ${sheets.length} sheets`);

  const root = mkdtempSync(join(tmpdir(), "kiln-lint-all-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const config = join(root, "oxlint.config.mjs");
  writeFileSync(config, `import kiln from ${JSON.stringify(import.meta.resolve("@plasma-media/kiln/oxlint"))};\n` +
    "export default { extends: [kiln] };\n");
  const run = spawnSync(oxlintBin, ["-c", config, "-f", "json", ...screens], { cwd: repo, encoding: "utf8" });
  const report = JSON.parse(run.stdout) as { diagnostics: { severity: string; filename: string; message: string }[] };
  assert.deepEqual(report.diagnostics.filter(d => d.severity === "error").map(d => `${d.filename}: ${d.message}`), []);

  const complaints: string[] = [];
  for (const sheet of sheets) {
    for (const text of await cssRules(readFileSync(join(repo, sheet), "utf8"))) complaints.push(`${sheet}: ${text}`);
  }
  assert.deepEqual(complaints, []);
});
