import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { checkTarget, type TargetInput } from "../../core/target/index.ts";
import { compose } from "../../targets/compose/index.ts";
import { dom } from "../../targets/web/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");

function setup(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-grad-"));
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
  const errors = result.diagnostics.filter(d => d.level === "error");
  return { errors, input };
}

const screen = (svg: string, extra = "") => ({
  "G.tsx": [
    'import styles from "./G.module.css";',
    "export function G(props: { tone: string }) {",
    `  return <div class={styles.row} data-theme="alt">${extra}`,
    `    <svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true">`,
    svg,
    "    </svg>",
    "  </div>;",
    "}",
    "",
  ].join("\n"),
});
const css = [
  ":root { --from: #00ff00; }",
  '[data-theme="alt"] { --from: #0000ff; }',
  ".row { display: flex; }",
  ".icon { width: 24px; height: 24px; }",
  ".themed { stop-color: var(--from); }",
  ".half { stop-color: currentColor; stop-opacity: 0.5; }",
  "",
].join("\n");

const emitted = (input: TargetInput, target: typeof compose | typeof dom, name: string) => {
  assert.deepEqual(checkTarget(target, input), []);
  return String([...target.emit(input).entries()].find(([key]) => key.endsWith(name))?.[1] ?? "");
};

test("a gradient reaches both targets with SVG defaults, inheritance and CSS of stops", context => {
  const { errors, input } = setup(context, {
    "G.module.css": css,
    ...screen([
      "<defs>",
      '<linearGradient id="a"><stop /><stop offset="50%" stop-color="#ff0000" stop-opacity="50%" />',
      '<stop offset={0.2} stop-color="currentColor" /><stop offset="7" class={styles.themed} /></linearGradient>',
      '<linearGradient id="b" gradientUnits="userSpaceOnUse" x1="25%" y1={-1} x2="24" y2="50%" spreadMethod="pad">',
      '<stop offset="-1" class={styles.half} /></linearGradient>',
      '<linearGradient id="empty"></linearGradient>',
      '<linearGradient id="unused"><stop stop-color="#123456" /></linearGradient>',
      "</defs>",
      '<g fill="url(#a)"><rect width="4" height="4" /><rect width="4" height="4" fill=\'url("#b")\' /></g>',
      '<circle r="2" fill="url(#empty)" />',
      '<line x2="2" y2="2" fill="url(#a)" />',
    ].join("\n")),
  });
  assert.deepEqual(errors, []);

  const kt = emitted(input, compose, "Screen_G.kt");
  assert.match(kt, /KilnSvgGradient\(false, 0f, 0f, 1f, 0f, listOf\(KilnSvgStop\(0f, KilnSvgColor\.Fixed\(Color\(0xFF000000\)\)\), KilnSvgStop\(0\.5f, KilnSvgColor\.Fixed\(Color\(0xFFFF0000\)\), 0\.5f\), KilnSvgStop\(0\.5f, KilnSvgColor\.CurrentColor\), KilnSvgStop\(1f, KilnSvgThemed\(0\)\)\)\)/);
  assert.match(kt, /KilnSvgGradient\(true, 6f, -1f, 24f, 12f, listOf\(KilnSvgStop\(0f, KilnSvgColor\.CurrentColor, 0\.5f\)\)\)/);
  assert.match(kt, /brushes = rememberKilnSvgBrushes\(__kilnK_svg_\d+, listOf\(__kiln_theme_\d+\.ref\(0\)\)\)/);
  assert.match(kt, /KilnSvgShape\.Circle\(0f, 0f, 2f, KilnSvgPaint\(fill = KilnSvgColor\.None\)\)/);
  assert.match(kt, /KilnSvgShape\.Line\(0f, 0f, 2f, 2f, KilnSvgPaint\(fill = KilnSvgColor\.None\)\)/);
  assert.doesNotMatch(kt, /123456/);

  const tsx = emitted(input, dom, "G.tsx");
  assert.match(tsx, /<__kilnSvgIds>\{__kilnSvgId => <svg/);
  assert.match(tsx, /<\/svg>\}<\/__kilnSvgIds>/);
  assert.match(tsx, /<linearGradient[^>]* id=\{`a-\$\{__kilnSvgId\}`\}/);
  assert.match(tsx, /fill=\{`url\(#a-\$\{__kilnSvgId\}\)`\}/);
  assert.match(tsx, /fill=\{`url\(#b-\$\{__kilnSvgId\}\)`\}/);
  assert.doesNotMatch(tsx, /url\(#a\)/);
});

test("an <svg> without references keeps its output free of gradient code", context => {
  const { errors, input } = setup(context, {
    "G.module.css": css,
    ...screen('<defs><linearGradient id="a"><stop /></linearGradient></defs><rect width="4" height="4" />'),
  });
  assert.deepEqual(errors, []);
  assert.doesNotMatch(emitted(input, compose, "Screen_G.kt"), /Gradient|brushes/);
  assert.doesNotMatch(emitted(input, dom, "G.tsx"), /__kilnSvgId|createUniqueId/);
});

const gradient = (body: string, attrs = 'id="a"') => `<defs><linearGradient ${attrs}>${body}</linearGradient></defs>`;
const bad: [string, string, string, RegExp, string?][] = [
  ["missing id", '<rect width="4" height="4" fill="url(#nope)" />', "K127", /No <linearGradient id="nope">/],
  ["id of another <svg>", '<rect width="4" height="4" fill="url(#other)" />', "K127", /No <linearGradient id="other">/,
    '<svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="other"><stop /></linearGradient></defs></svg>'],
  ["duplicate id", '<defs><linearGradient id="a"></linearGradient><linearGradient id="a"></linearGradient></defs>', "K127", /Duplicate id "a"/],
  ["stroke", `${gradient("<stop />")}<rect width="4" height="4" stroke="url(#a)" />`, "K127", /stroke is not supported/],
  ["fallback colour", `${gradient("<stop />")}<rect width="4" height="4" fill="url(#a) #fff" />`, "K127", /no fallback colour/],
  ["other document", '<rect width="4" height="4" fill="url(x.svg#a)" />', "K127", /no other document/],
  ["radialGradient", '<defs><radialGradient id="a" /></defs>', "K127", /linearGradient> only, not <radialGradient>/],
  ["gradientTransform", gradient("<stop />", 'id="a" gradientTransform="rotate(45)"'), "K127", /gradientTransform/],
  ["spreadMethod", gradient("<stop />", 'id="a" spreadMethod="reflect"'), "K127", /only pad/],
  ["gradientUnits", gradient("<stop />", 'id="a" gradientUnits="x"'), "K127", /gradientUnits "x"/],
  ["href", gradient("<stop />", 'id="a" href="#b"'), "K127", /"href"/],
  ["dynamic coordinate", gradient("<stop />", 'id="a" x1={props.tone}'), "K127", /static literals/],
  ["dynamic stop-color", gradient("<stop stop-color={props.tone} />"), "K127", /static literals/],
  ["dynamic class", gradient('<stop class={[{ [styles.themed]: props.tone === "a" }]} />'), "K127", /cannot change/],
  ["token attribute", gradient('<stop stop-color="var(--from)" />'), "K127", /takes no token/],
  ["bad offset", gradient('<stop offset="a" />'), "K127", /Invalid SVG offset "a"/],
  ["NaN offset", gradient('<stop offset="NaN" />'), "K127", /Invalid SVG offset/],
  ["infinite coordinate", gradient("<stop />", 'id="a" x2="Infinity"'), "K127", /Invalid SVG x2/],
  ["no id", gradient("<stop />", ""), "", /^$/],
  ["shape in a gradient", gradient('<rect width="1" height="1" />'), "K127", /holds <stop> only/],
  ["stop-color on the svg", gradient("<stop />"), "KCSS0027", /stop-color applies to <stop>/,
    '<div class={styles.themed} />'],
  ["state of a stop", gradient("<stop class={styles.stated} />"), "KCSS0027", /plain \.class rule/],
  // The selector is already never true: a stop is not an element.
  ["ancestor of a stop", gradient("<stop class={styles.below} />"), "KCSS0035", /never inside/, ""],
  ["media of a stop", gradient("<stop class={styles.narrow} />"), "KCSS0027", /plain \.class rule/],
  ["other property of a stop", gradient("<stop class={styles.colored} />"), "KCSS0027", /not color/],
];

test("what a gradient cannot be is an error with a position", async context => {
  const extraCss = css + [
    ".stated:focus-visible { stop-color: #fff; }",
    ".stated { stop-color: #000; }",
    "@media (max-width: 100px) { .narrow { stop-color: #fff; } }",
    ".colored { color: #fff; }",
    "",
  ].join("\n");
  for (const [name, svg, code, message, extra] of bad) {
    await context.test(name, inner => {
      const sheet = name === "ancestor of a stop" ? `${extraCss}.card:focus-visible .below { stop-color: #fff; }\n` : extraCss;
      const { errors } = setup(inner, { "G.module.css": sheet, ...screen(svg, extra) });
      if (!code) return void assert.deepEqual(errors, []);
      const found = errors.filter(error => error.code === code && message.test(error.message));
      assert.equal(found.length, 1, JSON.stringify(errors.map(error => [error.code, error.message])));
      assert.ok(found[0].line > 0 && found[0].column > 0 && found[0].file, JSON.stringify(found[0]));
    });
  }
});
