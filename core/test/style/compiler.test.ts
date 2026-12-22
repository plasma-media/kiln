import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { cascade, compileCss, defaultTheme, emitCss, motion, readTheme } from "../../style/index.ts";

const fixtures = new URL("../../../spec/css/fixtures/", import.meta.url);
const cssValues = (values: Record<string, { css: string }>) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.css]));

for (const name of readdirSync(fixtures).filter(name => name.endsWith(".json")).sort()) {
  test(name, () => {
    const expected = JSON.parse(readFileSync(new URL(name, fixtures), "utf8"));
    const source = readFileSync(new URL(expected.css, fixtures), "utf8");
    const { diagnostics, ir } = compileCss([{ file: expected.css, source }]);
    assert.deepEqual(diagnostics.map(diagnostic => ({
      code: diagnostic.code, args: diagnostic.args, ru: diagnostic.ru, en: diagnostic.message,
      ...(name.startsWith("bad-") ? { position: { line: diagnostic.line, column: diagnostic.column } } : {}),
    })), expected.diagnostics ?? []);
    const [module] = ir.modules;
    if (expected.rules) {
      assert.deepEqual(module.rules.map(rule => ({
        selector: rule.selectors.map(selector => `.${selector.className}${selector.state === "base" ? "" : `:${selector.state}`}`).join(", "),
        declarations: cssValues(rule.declarations),
        ...(rule.maxLines === undefined ? {} : { maxLines: rule.maxLines }),
        ...(rule.phase === "normal" ? {} : { phase: rule.phase }),
        ...(rule.media.length ? { media: Object.fromEntries(rule.media.map(({ feature, value }) => [feature, value])) } : {}),
      })), expected.rules);
    }
    for (const { computed, ...context } of expected.assertions ?? []) {
      const result = cascade(module, context);
      assert.deepEqual(Object.fromEntries(Object.keys(computed).map(key => [key, result[key]?.css])), computed);
    }
  });
}

test("shorthand resets, CSS units and explicit motion", () => {
  const source = `
    @keyframes Pulse { 0%, 20% { opacity: 0; } 20% { opacity: .3; } to { opacity: 1; } }
    .a {
      border: 4px solid white; border: dashed;
      font-variant-numeric: tabular-nums; font: 14px Inter;
      transition-delay: 90ms; transition: width .2s, opacity 1s linear -20ms, width 300ms;
      animation: Pulse .4s; animation-delay: 10ms;
      width: calc(2 * (10px + 3%) - 4px);
    }`;
  const { ir, diagnostics } = compileCss([{ file: "a.module.css", source }]);
  assert.deepEqual(diagnostics, []);
  const [module] = ir.modules;
  const values = cascade(module, { classes: ["a"] });
  assert.equal(values["border-top-width"].css, "medium");
  assert.equal(values["border-top-color"].css, "currentColor");
  assert.equal(values["font-variant-numeric"].css, "normal");
  assert.deepEqual(values["font-size"].measurements, [{ unit: "sp", value: 14 }]);
  assert.deepEqual(values.width.measurements, [{ dp: 16, percent: 6, clampNonnegative: true }]);
  const resolved = motion(values, module.keyframes);
  assert.deepEqual(resolved.transitions, [
    { property: "width", durationMs: 300, delayMs: 0, easing: "ease" },
    { property: "opacity", durationMs: 1000, delayMs: -20, easing: "linear" },
  ]);
  assert.equal(resolved.animations[0].delayMs, 10);
  assert.equal(resolved.animations[0].frames[1].declarations.opacity.css, "0.3");
  assert.match(emitCss(ir), new RegExp(`animation-name: ${module.keyframes[0].scoped};`));
});

test("theme fallback, preserved references, expensive properties and scoped states", () => {
  const source = `/* 🐈 */ :root { --local: var(--a, 5px); }
    .a, .b:hover { width: var(--local); filter: brightness(1); }
    .a:leaving { opacity: 0; }
    @media (max-width: 0px) { @starting-style { .a { opacity: 0; } } }`;
  const { ir, diagnostics } = compileCss([{ file: "a.module.css", source }],
    readTheme('{"version":1,"tokens":{"--a":null}}'));
  assert.deepEqual(diagnostics.map(entry => entry.code), ["KCSS0011"]);
  assert.deepEqual(ir.modules[0].rules[0].declarations.width.tokens, ["--local", "--a"]);
  assert.equal(ir.modules[0].rules[0].declarations.filter.cost, "expensive");
  assert.match(emitCss(ir), /:hover:where\(:not\(\[data-kiln-leaving\]\)\)/);
  assert.match(emitCss(ir), /@media \(max-width: 0px\) \{\n\s+@starting-style/);
});

test("Unicode strings and comments preserve UTF-16 diagnostics across CRLF", () => {
  const source = '/* 🐈 */\r\n.a { /* 🐈 */ font-family: "Int🐈r"; opacity: 1 ! /* note */ important; }';
  const { diagnostics } = compileCss([{ file: "a.module.css", source }]);
  assert.deepEqual(diagnostics.map(({ code, line, column }) => ({ code, line, column })), [
    { code: "KCSS0002", line: 2, column: 28 },
    { code: "KCSS0005", line: 2, column: 49 },
  ]);
});

test("gradient preambles are optional and require a comma when present", () => {
  const source = `
    .a { background-image: linear-gradient(white, black), radial-gradient(white, black); }
    .b { background-image: linear-gradient(to top, white, black), radial-gradient(circle at top, white, black); }
    .c { background-image: linear-gradient(to top white, black), radial-gradient(circle white, black); }`;
  const { diagnostics } = compileCss([{ file: "a.module.css", source }]);
  assert.deepEqual(diagnostics.map(({ code }) => code), ["KCSS0002"]);
});

test("sheet order breaks cascade ties and animation names stay private to each module", () => {
  const { ir, diagnostics } = compileCss([
    { file: "one.module.css", source: "@keyframes Pulse { to { opacity: 0; } } .a { width: 10px; animation: Pulse 1s; }" },
    { file: "two.module.css", source: "@keyframes Pulse { to { opacity: 1; } } .b { width: 20px; animation: Pulse 2s; }" },
  ]);
  assert.deepEqual(diagnostics, []);
  const [one, two] = ir.modules;
  for (const classes of [[two.classes.b, one.classes.a], [one.classes.a, two.classes.b]]) {
    const computed = cascade(ir, { classes });
    assert.equal(computed.width.css, "20px");
    const [animation] = motion(computed, [...one.keyframes, ...two.keyframes]).animations;
    assert.equal(animation.durationMs, 2000);
    assert.equal(animation.frames[0].declarations.opacity.css, "1");
  }
  assert.notEqual(one.keyframes[0].scoped, two.keyframes[0].scoped);
});

test("DOM CSS golden for one local class and a window-dependent state", () => {
  const file = "a.module.css";
  const source = ".a { width: 12px; } @media (min-width: 500px) { .a:focus-visible { width: 20px; } }";
  const { ir, diagnostics } = compileCss([{ file, source }]);
  assert.deepEqual(diagnostics, []);
  assert.equal(emitCss(ir), readFileSync(new URL("./scoped.golden.css", import.meta.url), "utf8"));
});

test("leaving cascade skips interactive states and keeps base fallback", () => {
  const source = `
    .card { width: 100px; opacity: 1; }
    .card:hover { width: 120px; opacity: 0.95; }
    .card:focus-visible { width: 140px; opacity: 0.9; }
    .card:leaving { opacity: 0; }`;
  const { ir, diagnostics } = compileCss([{ file: "card.module.css", source }]);
  assert.deepEqual(diagnostics, []);
  const [module] = ir.modules;
  const active = cascade(module, { classes: ["card"], states: ["focus-visible", "hover"] });
  assert.equal(active.width.css, "140px");
  assert.equal(active.opacity.css, "0.9");
  const leaving = cascade(module, { classes: ["card"], states: ["focus-visible", "hover"], leaving: true });
  assert.equal(leaving.width.css, "100px");
  assert.equal(leaving.opacity.css, "0");
});

test("infinite leaving animation can be cancelled in :leaving and points to infinite declaration", () => {
  const cancelled = `
    @keyframes spin { to { opacity: 0; } }
    .card { animation: spin 1s infinite; }
    .card:leaving { animation: none; opacity: 0; }
    .badge { animation: spin 1s infinite; }
    .badge:leaving { animation-iteration-count: 1; opacity: 0; }`;
  assert.deepEqual(compileCss([{ file: "ok.module.css", source: cancelled }]).diagnostics, []);

  const direct = `
    @keyframes spin { to { opacity: 0; } }
    .card:leaving { opacity: 0; animation: spin 1s infinite; }`;
  const { diagnostics } = compileCss([{ file: "bad.module.css", source: direct }]);
  assert.deepEqual(diagnostics.map(({ code, args, line, column }) => ({ code, args, line, column })), [{
    code: "KCSS0008",
    args: { property: "animation-iteration-count", reason: "infinite-leaving" },
    line: 3,
    column: 33,
  }]);
});

test("defaultTheme exposes Plasma home palette tokens for var(--...) checks", () => {
  const source = `
    .panel { background-color: var(--surface1); border-color: var(--stroke); color: var(--text-secondary); }
    .skeleton { background-color: var(--surface2); border-color: var(--stroke-strong); color: var(--text-tertiary); }
    .status { color: var(--warning); background-color: var(--danger); }
    .imdb { background-color: var(--imdb-bg); color: var(--imdb-text); }
    .tmdb { background-color: var(--tmdb-bg); color: var(--tmdb-text); }
    .rating { background-color: var(--rating-badge-bg); }
    .track { background-color: var(--progress-track); color: var(--badge-backdrop); }
    .scrim {
      background-image: linear-gradient(90deg, var(--bg), var(--scrim-strong), var(--scrim-medium), var(--scrim-soft), var(--scrim-clear));
      border-color: var(--scrim-rail-expanded);
      color: var(--scrim-rail-mid);
    }`;
  const { ir, diagnostics } = compileCss([{ file: "home.module.css", source }], defaultTheme);
  assert.deepEqual(diagnostics, []);
  const [module] = ir.modules;
  assert.equal(cascade(module, { classes: ["panel"] })["background-color"].css, "#121219");
  assert.equal(cascade(module, { classes: ["skeleton"] })["background-color"].css, "#1a1a23");
  assert.equal(cascade(module, { classes: ["status"] }).color.css, "#ffb547");
  assert.equal(cascade(module, { classes: ["imdb"] })["background-color"].css, "#f5c518");
  assert.equal(cascade(module, { classes: ["tmdb"] })["background-color"].css, "#01b4e4");

  const unknown = compileCss([{ file: "bad.module.css", source: ".x { color: var(--unknown-home-token); }" }], defaultTheme);
  assert.deepEqual(unknown.diagnostics.map(({ code, args }) => ({ code, args })), [{
    code: "KCSS0006",
    args: { token: "--unknown-home-token" },
  }]);
});

test("mask-image emits standard and -webkit-mask-image for DOM and rejects non-linear gradients", () => {
  const source = ".row { mask-image: linear-gradient(90deg, transparent 72px, #000000 100px); }";
  const { ir, diagnostics } = compileCss([{ file: "mask.module.css", source }]);
  assert.deepEqual(diagnostics.map(d => d.code), ["KCSS0011"]);
  const emitted = emitCss(ir);
  assert.match(emitted, /mask-image: linear-gradient\(90deg, transparent 72px, #000000 100px\);/);
  assert.match(emitted, /-webkit-mask-image: linear-gradient\(90deg, transparent 72px, #000000 100px\);/);

  const bad = compileCss([{ file: "bad.module.css", source: ".row {\n  mask-image: url(a.png);\n}" }]);
  assert.deepEqual(bad.diagnostics.map(({ code, line, column }) => ({ code, line, column })), [
    { code: "KCSS0002", line: 2, column: 15 },
  ]);
});
