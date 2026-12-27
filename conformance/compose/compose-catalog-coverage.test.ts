/**
 * Every property of the CSS catalog must reach the generated Kotlin from a base class, `@media`,
 * a conditional class and `:focus-visible`: two different values give two different files, or
 * Kiln diagnoses the value. A property which Compose silently drops fails here.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "@plasma-media/kiln/cli";

const catalog = JSON.parse(readFileSync(new URL("../../spec/css/catalog.json", import.meta.url), "utf8")) as {
  properties: Record<string, { animation: string }>;
  internalLonghands?: Record<string, unknown>;
  vendorRules?: Record<string, unknown>;
};

// KILN-18-4: ключи css-support совпадают с каталогом в обе стороны.
const support = JSON.parse(readFileSync(new URL("../../targets/compose/css-support.json", import.meta.url), "utf8")) as Record<string, string>;
const catalogKeys = Object.keys(catalog.properties).concat(
  Object.keys(catalog.internalLonghands ?? {}), Object.keys(catalog.vendorRules ?? {}),
);
assert.deepEqual(Object.keys(support).sort(), [...catalogKeys].sort(), "ключи css-support расходятся с каталогом");

/** `list` styles a scrolling element, `item` a direct child of a snapping one. */
type Template = "box" | "div" | "text" | "image" | "field" | "list" | "item";

interface Sample {
  values: [string, string];
  template?: Template;
  /** Declarations of the target which the property needs to have an effect. */
  target?: string;
  parent?: string;
  /** Declarations of the conditional class which give motion something to move. */
  toggled?: string;
  /** Declarations of the first child. */
  child?: string;
  /** Common declarations which would hide the property. */
  without?: string[];
}

const red = "#ff0000";
const green = "#00ff00";
const gradient = "linear-gradient(90deg, #000000, #ffffff)";
const absolute = { parent: "position: relative", target: "position: absolute" };
const bordered = { target: "border: 1px solid #ff0000" };
const edge = (values: [string, string] = ["1px", "5px"]) => ({ values });
const inset = () => ({ values: ["1px", "5px"] as [string, string], ...absolute });
const moving = (values: [string, string], target = "transition-property: opacity; transition-duration: 100ms"): Sample =>
  ({ values, target: `${target}; opacity: 1`, toggled: "opacity: 0.5" });
const animated = (values: [string, string], target = "animation-name: a; animation-duration: 100ms"): Sample =>
  ({ values, target });
const text = (values: [string, string], target?: string): Sample => ({ values, template: "text", target });

const samples: Record<string, Sample> = {
  "align-content": { values: ["start", "end"], target: "flex-wrap: wrap" },
  "align-items": { values: ["start", "end"] },
  "align-self": { values: ["start", "end"] },
  animation: { values: ["a 100ms", "b 200ms"] },
  "animation-delay": animated(["0ms", "50ms"]),
  "animation-direction": animated(["normal", "reverse"]),
  "animation-duration": animated(["100ms", "200ms"], "animation-name: a"),
  "animation-fill-mode": animated(["none", "both"]),
  "animation-iteration-count": animated(["1", "infinite"]),
  "animation-name": animated(["a", "b"], "animation-duration: 100ms"),
  "animation-play-state": animated(["running", "paused"]),
  "animation-timing-function": animated(["linear", "ease-in"]),
  "aspect-ratio": { values: ["1", "2"], without: ["height"] },
  background: { values: [red, green] },
  "background-color": { values: [red, green] },
  "background-image": { values: [gradient, "linear-gradient(0deg, #ff0000, #ffffff)"] },
  "background-position": { values: ["0% 0%", "10px 10px"], target: `background-image: ${gradient}; background-size: 20px 20px` },
  "background-repeat": { values: ["repeat", "no-repeat"], target: `background-image: ${gradient}; background-size: 20px 20px` },
  "background-size": { values: ["10px 10px", "20px 20px"], target: `background-image: ${gradient}` },
  border: { values: ["1px solid #ff0000", "2px solid #00ff00"] },
  "border-bottom": { values: ["1px solid #ff0000", "2px solid #00ff00"] },
  "border-left": { values: ["1px solid #ff0000", "2px solid #00ff00"] },
  "border-top": { values: ["1px solid #ff0000", "2px solid #00ff00"] },
  "border-color": { values: [red, green], ...bordered },
  "border-top-color": { values: [red, green], ...bordered },
  "border-radius": { values: ["4px", "8px"], target: "background-color: #ff0000" },
  "border-style": { values: ["solid", "dashed"], target: "border-width: 2px; border-color: #ff0000" },
  "border-width": { values: ["1px", "2px"], target: "border-style: solid; border-color: #ff0000" },
  bottom: inset(),
  "box-shadow": { values: ["0 1px 2px #000000", "0 4px 8px #ff0000"] },
  "box-sizing": { values: ["border-box", "content-box"], target: "padding: 10px" },
  "clip-path": { values: ["polygon(0 0, 100% 0, 100% 100%)", "polygon(0 0, 100% 0, 0 100%)"] },
  color: text([red, green]),
  "column-gap": { values: ["4px", "8px"] },
  display: { values: ["flex", "none"] },
  filter: { values: ["brightness(0.5)", "brightness(0.8)"] },
  flex: { values: ["1", "2"], child: "flex-grow: 1" },
  "flex-basis": { values: ["10px", "50px"] },
  "flex-direction": { values: ["row", "column"] },
  "flex-grow": { values: ["0", "1"] },
  "flex-shrink": { values: ["0", "2"], target: "width: 400px", without: ["width"] },
  "flex-wrap": { values: ["nowrap", "wrap"] },
  font: text(["normal 700 20px/24px Inter", "italic 400 14px/18px Inter"]),
  "font-family": text(["Inter", "serif"]),
  "font-size": text(["14px", "20px"]),
  "font-style": text(["normal", "italic"]),
  "font-variant-numeric": text(["normal", "tabular-nums"]),
  "font-weight": text(["400", "700"]),
  gap: { values: ["4px", "8px"] },
  height: { values: ["50px", "70px"], without: ["height"] },
  inset: inset(),
  "justify-content": { values: ["start", "end"] },
  left: inset(),
  "letter-spacing": text(["1px", "2px"]),
  "line-height": text(["18px", "24px"]),
  margin: edge(),
  "margin-block": edge(),
  "margin-bottom": edge(),
  "margin-left": edge(),
  "margin-right": edge(),
  "margin-top": edge(),
  "mask-image": { values: [gradient, "linear-gradient(0deg, #000000, #ffffff)"] },
  "max-height": { values: ["40px", "60px"] },
  "max-width": { values: ["40px", "60px"] },
  "min-height": { values: ["110px", "130px"] },
  "min-width": { values: ["210px", "230px"] },
  "object-fit": { values: ["contain", "cover"], template: "image" },
  opacity: { values: ["0.2", "0.8"] },
  outline: { values: ["0", "none"] },
  overflow: { values: ["visible", "hidden"] },
  // Only `auto` is a value of one axis: the other one is rejected. What `auto` generates is
  // checked by the scrolling tests.
  "overflow-x": { values: ["auto", "hidden"], template: "div" },
  "overflow-y": { values: ["auto", "hidden"], template: "div" },
  "overflow-wrap": text(["normal", "anywhere"]),
  padding: edge(),
  "padding-bottom": edge(),
  "padding-left": edge(),
  "padding-right": edge(),
  "padding-top": edge(),
  "pointer-events": { values: ["auto", "none"] },
  position: { values: ["static", "relative"], target: "left: 5px" },
  right: inset(),
  "row-gap": { values: ["4px", "8px"], target: "flex-direction: column" },
  "text-align": text(["start", "center"]),
  "text-decoration": text(["none", "underline"]),
  "text-overflow": text(["clip", "ellipsis"], "white-space: nowrap"),
  "caret-color": { values: [red, green], template: "field" },
  "text-transform": text(["none", "uppercase"]),
  top: inset(),
  transform: { values: ["translate(1px, 0)", "scale(2)"] },
  "transform-origin": { values: ["0% 0%", "100% 100%"], target: "transform: rotate(10deg)" },
  transition: { values: ["opacity 100ms", "opacity 200ms"], target: "opacity: 1", toggled: "opacity: 0.5" },
  "transition-delay": moving(["0ms", "50ms"]),
  "transition-duration": moving(["100ms", "200ms"], "transition-property: opacity"),
  "transition-property": {
    values: ["opacity", "width"],
    target: "transition-duration: 100ms; opacity: 1",
    toggled: "opacity: 0.5; width: 50px",
  },
  "transition-timing-function": moving(["linear", "ease-in"]),
  visibility: { values: ["visible", "hidden"] },
  "white-space": text(["normal", "nowrap"]),
  width: { values: ["50px", "70px"], without: ["width"] },
  "word-break": text(["normal", "break-all"]),
  "z-index": { values: ["1", "2"] },
};

const list = (values: [string, string]): Sample => ({ values, template: "list", target: "scroll-snap-type: x mandatory" });
Object.assign(samples, {
  "scroll-behavior": { values: ["auto", "smooth"], template: "list" },
  "scroll-snap-type": { values: ["none", "x mandatory"], template: "list" },
  "scroll-snap-align": { values: ["start", "end"], template: "item" },
  "scroll-padding": list(["4px", "8px"]),
  "scroll-padding-top": { values: ["4px", "8px"], template: "list" },
  "scroll-padding-right": list(["4px", "8px"]),
  "scroll-padding-bottom": list(["4px", "8px"]),
  "scroll-padding-left": list(["4px", "8px"]),
});

const places = ["base", "media", "class", "focus-visible"] as const;
type Place = typeof places[number];

/** Properties which change no pixel or are a known gap, with the reason. `*` is every place. */
const exceptions: Record<string, { places: Place[] | "*"; reason: string }> = {
  outline: { places: "*", reason: "`outline: 0 | none` both remove the outline; Kiln draws none" },
  "font-family": { places: "*", reason: "the font family comes from LocalKilnFontFamily of the application, not from CSS" },
  "pointer-events": {
    places: "*",
    reason: "not implemented: elements without handlers take no pointer events anyway, but a Button stays clickable",
  },
};

/** Properties of `<stop>` alone, a build error on an element: `svg-gradient.test.ts`, `CompiledSvgGradientTest`. */
const ofStop = ["stop-color", "stop-opacity"];

/** Values of a catalog property which Compose handles differently from the rest of its values. */
const extraSamples: Record<string, Sample & { property: string }> = {
  "margin-left (negative)": { property: "margin-left", values: ["-5px", "-10px"] },
};

const keyframes = `@keyframes a { from { opacity: 0 } to { opacity: 1 } }
@keyframes b { from { opacity: 0.5 } to { opacity: 1 } }
`;

function css(property: string, sample: Sample, value: string, place: Place): string {
  const declaration = `${property}: ${value}`;
  const common: Record<string, string> = sample.template ? {} : { width: "200px", height: "100px" };
  for (const name of sample.without ?? []) delete common[name];
  const target = [...Object.entries(common).map(([name, content]) => `${name}: ${content}`), sample.target ?? "",
    place === "base" ? declaration : ""].filter(Boolean).join("; ");
  const toggled = [sample.toggled ?? "color: #ffffff", place === "class" ? declaration : ""].filter(Boolean).join("; ");
  // Flex properties need a flex container: a `div` is a block without `display`.
  const flex = "display: flex; flex-direction: column";
  const scroller = "display: flex; flex-direction: column; overflow-y: auto";
  const own = sample.template === "list" ? `${scroller}; ` : sample.template === "item" || sample.template === "div" ? `${flex}; ` : "";
  return [
    keyframes,
    `.p { ${sample.template === "item" ? scroller : flex}; width: 300px; height: 200px; align-items: start; ${sample.parent ?? ""} }`,
    `.k { ${flex}; width: 40px; height: 20px; ${sample.child ?? ""} }`,
    `.k2 { ${flex}; width: 40px; height: 20px }`,
    `.t { ${own}${target} }`,
    `.c { ${toggled} }`,
    place === "media" ? `@media (min-width: 600px) { .t { ${declaration} } }` : "",
    place === "focus-visible" ? `.t:focus-visible { ${declaration} }` : "",
  ].join("\n");
}

function screen(name: string, template: Template = "box"): string {
  const classes = "class={[s.t, { [s.c]: on() }]}";
  // Literal strings in markup are rejected by the i18n rule, so the content comes from a prop.
  const element = template === "list" || template === "div" ? `<div ${classes}><div class={s.k} /></div>`
    : template === "item" ? `<div class={s.p}><div ${classes} /></div>`
    : template === "text" ? `<span id="t" ${classes}>{props.words}</span>`
    : template === "image" ? `<img src={props.words} alt={props.words} ${classes} />`
    : template === "field" ? `<input id="t" value={props.words} ${classes} />`
      : `<button id="t" ${classes} onClick={() => setOn(true)}><div class={s.k} /><div class={s.k2} /></button>`;
  return `import { createSignal } from "@plasma-media/kiln";
import s from "./${name}.module.css";
export function ${name}(props: { words: string }) {
  const [on, setOn] = createSignal(false);
  return <div class={s.p}>${element}</div>;
}
`;
}

/** Compiles all screens in one project; returns Kotlin by screen name, or the error diagnostics. */
function compile(cases: Map<string, { tsx: string; css: string }>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-catalog-"));
  try {
    const inputs = join(root, "inputs");
    cpSync(new URL("../../fixtures/basic/", import.meta.url), inputs, { recursive: true });
    const screens = join(inputs, "src/screens");
    for (const file of readdirSync(screens)) rmSync(join(screens, file));
    for (const [name, sources] of cases) {
      writeFileSync(join(screens, `${name}.tsx`), sources.tsx);
      writeFileSync(join(screens, `${name}.module.css`), sources.css);
    }
    const out = join(root, "out");
    const diagnosed = new Map<string, string[]>();
    for (;;) {
      const result = build({ config: join(inputs, "ui.kiln.config.json"), target: "compose", out });
      const errors = result.diagnostics.filter(diagnostic => diagnostic.level === "error");
      if (!errors.length) break;
      for (const error of errors) {
        const name = /screens\/(\w+)\./.exec(error.file)?.[1];
        assert.ok(name, `${error.file}: ${error.code} ${error.message}`);
        diagnosed.set(name, [...diagnosed.get(name) ?? [], error.code]);
        rmSync(join(screens, `${name}.tsx`), { force: true });
        rmSync(join(screens, `${name}.module.css`), { force: true });
      }
    }
    // `KILN_CATALOG_OUT=<dir>` keeps the generated Kotlin, to check that all of it compiles.
    if (process.env.KILN_CATALOG_OUT) cpSync(join(out, "compose"), process.env.KILN_CATALOG_OUT, { recursive: true });
    const kotlin = new Map<string, string>();
    for (const name of cases.keys()) {
      if (diagnosed.has(name)) continue;
      const code = readFileSync(join(out, `compose/m_screens/m_${name}_2e_tsx/Screen_${name}.kt`), "utf8");
      kotlin.set(name, code.replaceAll(name, "Case"));
    }
    return { kotlin, diagnosed };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("every catalog property reaches Compose from each of the four places", () => {
  const ofElements = Object.keys(catalog.properties).filter(name => !ofStop.includes(name));
  assert.deepEqual(ofElements.filter(name => !samples[name]), [],
    "add two values for the new catalog properties");
  const properties = [...ofElements, ...Object.keys(extraSamples)];
  const sampleOf = (name: string) => extraSamples[name] ?? samples[name];

  const cases = new Map<string, { tsx: string; css: string }>();
  const name = (property: number, place: number, value: number) => `C${property}x${place}x${value}`;
  properties.forEach((property, p) => places.forEach((place, at) => {
    const sample = sampleOf(property);
    sample.values.forEach((value, v) => {
      const id = name(p, at, v);
      const declared = extraSamples[property]?.property ?? property;
      cases.set(id, { tsx: screen(id, sample.template), css: css(declared, sample, value, place) });
    });
  }));
  const { kotlin, diagnosed } = compile(cases);

  const lost: string[] = [];
  const stale: string[] = [];
  properties.forEach((property, p) => places.forEach((place, at) => {
    const [first, second] = [name(p, at, 0), name(p, at, 1)];
    // A rejected value is fine, but at least one of the two must show what the property does.
    const rejected = diagnosed.has(first) || diagnosed.has(second);
    if (diagnosed.has(first) && diagnosed.has(second) && place === "base") {
      lost.push(`${property} @ ${place}: both values rejected (${diagnosed.get(first)}), fix the sample`);
    }
    const changes = rejected || kotlin.get(first) !== kotlin.get(second);
    const exception = exceptions[property];
    const excepted = exception && (exception.places === "*" || exception.places.includes(place));
    if (!changes && !excepted) lost.push(`${property} @ ${place}`);
    if (changes && excepted && !rejected) stale.push(`${property} @ ${place}: no longer an exception`);
  }));
  assert.deepEqual(lost, [], "properties which Compose silently drops");
  assert.deepEqual(stale, []);
});
