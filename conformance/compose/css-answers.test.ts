// KILN-25: every value of the CSS catalog has an answer: the same as Chromium (and what proves it),
// or a build error. A new property or value without an answer fails here.
// `KILN_UPDATE_CSS_ANSWERS=1 node --test conformance/compose/css-answers.test.ts` rewrites the table.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { catalog, compileCss } from "../../core/style/index.ts";
import { cssValues } from "../css-answers.atoms.ts";
// @ts-expect-error The cases are plain JavaScript shared with the Chromium reference.
import { cases } from "../variants.cases.mjs";

const at = (path: string) => new URL(`../../${path}`, import.meta.url);
const read = (path: string) => readFileSync(at(path), "utf8");

/** Where the proof is not a static Chromium/Compose pair: the file and what it has to contain. */
type Proof = [kind: "motion pair" | "scroll pair" | "behaviour" | "mapping", file: string, contains: string, note?: string];
const fixture = (name: string): Proof => ["motion pair", "conformance/motion.fixtures.json", `"name":"${name}"`];
const scroll = (contains: string): Proof => ["scroll pair", "conformance/scripts/scroll-screens.mjs", contains];
const side: Proof = ["scroll pair", "conformance/scripts/scroll-screens.mjs", "scroll-padding:",
  "through the shorthand which expands to it"];
const proofs: Record<string, Proof> = {
  "animation-delay: 100ms": fixture("rail-keyframes-backwards"),
  "caret-color: #ff0000": ["behaviour", "targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CaretTest.kt",
    "theCaretHasTheColourChromiumComputes"],
  "animation-duration: 100ms": fixture("hero-keyframes"),
  "animation-direction: reverse": fixture("keyframes-reverse"),
  "animation-direction: alternate": fixture("poster-keyframes-alternate"),
  "animation-direction: alternate-reverse": fixture("keyframes-alternate-reverse"),
  "animation-fill-mode: forwards": fixture("keyframes-forwards"),
  "animation-fill-mode: backwards": fixture("rail-keyframes-backwards"),
  "animation-fill-mode: both": fixture("hero-keyframes"),
  "animation-iteration-count: 2": fixture("poster-keyframes-alternate"),
  "animation-iteration-count: infinite": ["behaviour", "targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/MotionV2ParityTest.kt",
    "keyframesPauseFreezesAndReducedMotionFinishesFiniteAndSkipsInfinite"],
  "animation-play-state: paused": ["behaviour", "targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/MotionV2ParityTest.kt",
    "paused = true"],
  "animation-timing-function: linear": fixture("hero-keyframes"),
  "animation-timing-function: ease": fixture("keyframes-ease"),
  "animation-timing-function: ease-in-out": fixture("navigation-width"),
  "animation-timing-function: cubic-bezier(0.2, 0, 0, 1)": fixture("poster-lift"),
  "transition: width 100ms linear": fixture("poster-width"),
  "transition-delay: 100ms": fixture("hero-delayed"),
  "transition-duration: 100ms": fixture("hero-crossfade"),
  // The initial value of each side.
  "scroll-padding: auto": ["scroll pair", "conformance/scripts/scroll-screens.mjs", "scroll-padding:", "the initial value"],
  "transition-property: width": fixture("poster-width"),
  "transition-property: transform": fixture("poster-lift"),
  "transition-property: opacity": fixture("hero-crossfade"),
  "transition-property: background-color": fixture("button-focus-plate"),
  "transition-timing-function: linear": fixture("poster-width"),
  "transition-timing-function: ease": fixture("keyframes-ease"),
  "transition-timing-function: ease-in-out": fixture("navigation-width"),
  "transition-timing-function: cubic-bezier(0.2, 0, 0, 1)": fixture("poster-lift"),
  "object-fit: cover": ["behaviour", "targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/KilnImageTest.kt", "ContentScale.Crop"],
  "object-fit: contain": ["mapping", "cli/test/golden/ui/Screen_Controls.kt", "ContentScale.Fit", "no Chromium pair with a picture"],
  "pointer-events: none": ["behaviour", "cli/test/strict.test.ts", "pointer-events: none",
    "a plain element takes no pointer anyway; over a `Button` or an `Input` it is KCSS0024"],
  "stop-color: #ff0000": ["behaviour", "targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledSvgGradientTest.kt",
    "conformance/svg-gradient.golden.json", "class of `<stop>`, pixels against Chromium"],
  "stop-opacity: 0.5": ["behaviour", "fixtures/svg-gradient/src/Gradients.module.css", "stop-opacity: 0.5",
    "class of `<stop>`, pixels against Chromium in CompiledSvgGradientTest"],
  "scroll-behavior: smooth": ["behaviour", "conformance/scripts/behaviour-screens.mjs", "scroll-behavior: smooth"],
  "scroll-padding: 10px": scroll("scroll-padding:"),
  "scroll-padding-top: 10px": side, "scroll-padding-right: 10px": side,
  "scroll-padding-bottom: 10px": side, "scroll-padding-left: 10px": side,
  "scroll-snap-align: start": scroll("scroll-snap-align: start"),
  "scroll-snap-align: center": scroll("scroll-snap-align: center"),
  "scroll-snap-align: end": scroll("scroll-snap-align: end"),
  "scroll-snap-type: x mandatory": scroll("scroll-snap-type: x mandatory"),
  "scroll-snap-type: y mandatory": scroll("scroll-snap-type: y mandatory"),
};

/** Values with a pair which does not compare everything; docs/dev/compose-differences.md, section 5. */
const caveats: Record<string, string> = {
  "overflow-wrap: normal": "URL и имя файла переносятся после `/`, `.`, `_`",
  "border-style: dashed": "рисунок штрихов",
  "box-shadow: 0 0 10px #0000ff": "профиль размытия",
  "box-shadow: inset 0 0 10px #0000ff": "профиль размытия",
};

interface Node { style?: Record<string, string>; children?: Node[] }
const layout: [string, string][] = (JSON.parse(read("conformance/fixtures.json")) as { name: string; root: Node }[])
  .map(entry => {
    const styles = (node: Node): string[] => [Object.entries(node.style ?? {}).map(([k, v]) => `${k}: ${v}`).join("; "),
      ...(node.children ?? []).flatMap(styles)];
    return [`layout ${entry.name}`, styles(entry.root).join("; ")];
  });
const pairs: [string, string][] = [...(cases as { name: string; css: string }[]).map(c => [c.name, c.css] as [string, string]),
  ...layout];

/** A number stands for its kind: any length of the same unit proves it. */
function pattern(property: string, value: string): RegExp {
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const length = /^-?[\d.]+(px|%)?$/.exec(value);
  const body = length ? `${value.startsWith("-") ? "-" : "(?<![-\\d.])"}[\\d.]+${escape(length[1] ?? "")}(?![\\w%.])`
    : value.startsWith("calc(") ? "calc\\("
      : /^#[0-9a-f]{6}$/i.test(value) ? "#[0-9a-f]{3,8}"
        : value === "monospace" ? "[\\w\"']" : `(?<![-\\w])${escape(value)}(?![-\\w%])`;
  return new RegExp(`(?<![-\\w])${property}\\s*:\\s*(?:[^;{}]*?\\s)??${body}`);
}

function answer(property: string, value: string): string {
  const errors = compileCss([{ file: "a.module.css", source: `.a { ${property}: ${value} }` }]).diagnostics
    .filter(d => d.level === "error");
  if (errors.length) return `build error ${[...new Set(errors.map(d => d.code))].join(", ")}`;
  const match = pattern(property, value);
  const found = pairs.find(([, css]) => match.test(css));
  const caveat = caveats[`${property}: ${value}`];
  if (found) return `${caveat ? `differs: ${caveat}; ` : ""}pair: \`${found[0]}\``;
  const proof = proofs[`${property}: ${value}`];
  if (proof) {
    const [kind, file, contains, note] = proof;
    assert.ok(read(file).includes(contains), `${property}: ${value}: ${file} no longer has ${contains}`);
    return `${kind}: \`${file.split("/").at(-1)}\`${note ? ` — ${note}` : ""}`;
  }
  const initial = (catalog as Record<string, { initial?: unknown }>)[property].initial;
  if (initial === value) return "initial value, as if not written";
  return "";
}

test("every value of the CSS catalog is the same as Chromium or a build error", () => {
  const rows = cssValues().map(([property, value]) => [property, value, answer(property, value)]);
  assert.deepEqual(rows.filter(row => !row[2]).map(([p, v]) => `${p}: ${v}`), [], "values without an answer");
  assert.deepEqual(rows.filter(row => row[1].startsWith("?")), [], "grammar types without a sample");
  const table = [
    "# Ответ на каждое значение каталога CSS (KILN-25)",
    "",
    "> **Цель:** для каждого свойства и значения — совпадает с Chromium (и чем доказано) или ошибка сборки.",
    "> **Статус:** действует; таблицу строит `conformance/compose/css-answers.test.ts`, руками не править",
    "> **Связанные:** [отличия от веба](compose-differences.md), [CSS](css.md)",
    "",
    "`pair` — статический кейс Chromium/Robolectric (`conformance/variants.cases.mjs`, `fixtures.json`), `motion pair` и",
    "`differs` — известное отличие, остальное сверено парой.",
    "`scroll pair` — такие же пары для движения и прокрутки, `behaviour` — тест поведения без пары, `mapping` — проверено",
    "только понижение в Compose. Значения-числа представляют свой вид (любая длина в тех же единицах). Что пара не",
    "сравнивает (рисунок штрихов, профиль размытия, начертание букв) — в [отличиях](compose-differences.md), раздел 5.",
    "",
    "| Свойство | Значение | Ответ |",
    "| --- | --- | --- |",
    ...rows.map(([property, value, text]) => `| \`${property}\` | \`${value}\` | ${text} |`),
    "",
  ].join("\n").replace(/\|(?=[^`\n]*`[^`\n]*\n)/g, "|");
  if (process.env.KILN_UPDATE_CSS_ANSWERS) writeFileSync(at("docs/dev/css-answers.md"), table);
  assert.equal(read("docs/dev/css-answers.md"), table, "docs/dev/css-answers.md is out of date");
});
