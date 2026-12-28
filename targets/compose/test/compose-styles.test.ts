import assert from "node:assert/strict";
import test from "node:test";
import { calculate, compileCss, tokenize } from "@plasma-media/kiln-core/style";
import {
  analyzeElementStyles,
  ktComposeShape,
  ktEasing,
  ktShadowShape,
  ktAxialGradientStrip,
  ktStockBackgroundBrush,
  ktStockDropShadowChain,
  ktStockInnerShadowChain,
  ktTextStyle,
  parseColor,
  parseLength,
  resolveDeclarations,
} from "../emit/styles/styles.ts";
import { ElementRules } from "../emit/styles/variants.ts";
import { ktPaintGroups } from "../emit/styles/layout.ts";

test("compose-styles parses lengths, calc, and colors accurately", () => {
  assert.deepEqual(parseLength("16px"), { dp: 16, percent: null });
  assert.deepEqual(parseLength("50%"), { dp: 0, percent: 50 });
  assert.deepEqual(parseLength("calc(50% - 6px)"), { dp: -6, percent: 50 });
  assert.equal(parseLength("auto"), null);

  assert.deepEqual(parseColor("#ffffff"), { kt: "Color(0xFFFFFFFF)", alpha: 1 });
  assert.deepEqual(parseColor("#0a0a0f"), { kt: "Color(0xFF0A0A0F)", alpha: 1 });
  assert.deepEqual(parseColor("rgba(0, 0, 0, 0.6)"), { kt: "Color(0x99000000)", alpha: 0.6 });
  assert.deepEqual(parseColor("transparent"), { kt: "Color.Transparent", alpha: 0 });
});

test("compose-styles emits stock Compose dropShadow and innerShadow chains in CSS paint order", () => {
  const s = resolveDeclarations({
    "border-top-left-radius": "8px",
    "border-top-right-radius": "8px",
    "border-bottom-right-radius": "8px",
    "border-bottom-left-radius": "8px",
    "box-shadow": "0 16px 48px rgba(0, 0, 0, 0.6), 0 2px 4px 1px #112233, inset 0 1px 2px rgba(255, 255, 255, 0.2)",
  }, "Box");

  assert.equal(ktComposeShape(s.radii), "RoundedCornerShape(8.dp)");
  assert.equal(ktShadowShape(s.radii), "RoundedCornerShape(8.dp)");

  const dropChain = ktStockDropShadowChain(s.shadows, s.radii);
  // Second outer shadow drawn first, topmost CSS shadow drawn last
  assert.equal(
    dropChain,
    ".dropShadow(RoundedCornerShape(8.dp), Shadow(radius = 4.dp, color = Color(0xFF112233), spread = 1.dp, offset = DpOffset(0.dp, 2.dp)))" +
    ".dropShadow(RoundedCornerShape(8.dp), Shadow(radius = 48.dp, color = Color(0x99000000), offset = DpOffset(0.dp, 16.dp)))",
  );

  const innerChain = ktStockInnerShadowChain(s.shadows, s.radii);
  assert.equal(
    innerChain,
    ".innerShadow(RoundedCornerShape(8.dp), Shadow(radius = 2.dp, color = Color(0x33FFFFFF), offset = DpOffset(0.dp, 1.dp)))",
  );
});

test("compose-styles emits KilnCornersShape for mixed percent/px border-radius", () => {
  const s = resolveDeclarations({
    "border-top-left-radius": "50%",
    "border-top-right-radius": "8px",
    "border-bottom-right-radius": "8px",
    "border-bottom-left-radius": "8px",
  }, "Box");
  assert.equal(ktComposeShape(s.radii), null);
  assert.match(ktShadowShape(s.radii), /^KilnCornersShape\(KilnCorners\(/);
});

test("compose-styles lowers axial linear-gradient to stock Compose Brush and keeps complex layers", () => {
  const axial = resolveDeclarations({
    "background-image": "linear-gradient(180deg, transparent 0%, rgba(10, 10, 15, 0.9) 100%)",
  }, "Box");
  assert.equal(
    ktStockBackgroundBrush(axial.backgrounds),
    "Brush.verticalGradient(0f to Color.Transparent, 1f to Color(0xE60A0A0F))",
  );

  const angled = resolveDeclarations({
    "background-image": "linear-gradient(135deg, #000000 0%, #ffffff 100%)",
  }, "Box");
  assert.equal(ktStockBackgroundBrush(angled.backgrounds), null);
});

test("compose-styles clamps line-clamp text with ellipsis overflow", () => {
  // KILN-17 item 4: `-webkit-line-clamp` arrives as the maxLines argument and ends with an ellipsis.
  const clamped = resolveDeclarations({ display: "flex" }, "Text", 3);
  assert.equal(clamped.text.maxLines, 3);
  assert.equal(clamped.text.ellipsis, true);
  // Plain `overflow: hidden` stays clipped without ellipsis.
  const plain = resolveDeclarations({ overflow: "hidden" }, "Text");
  assert.equal(plain.text.ellipsis, false);
  assert.equal(plain.text.clip, true);
  // Explicit text-overflow keeps its own behaviour.
  assert.equal(resolveDeclarations({ "text-overflow": "ellipsis" }, "Text").text.ellipsis, true);
  assert.equal(resolveDeclarations({}, "Text").text.ellipsis, false);
});

test("compose-styles draws clean axial gradients as stretched bitmap strips", () => {
  const axial = resolveDeclarations({
    "background-image": "linear-gradient(180deg, transparent 0%, rgba(10, 10, 15, 0.9) 100%)",
  }, "Box");
  const joined = ktPaintGroups(axial, {}).join("");
  assert.match(joined, /\.kilnAxialGradient\(listOf\(0f to Color\.Transparent, 1f to Color\(0xE60A0A0F\)\), horizontal = false, reverse = false\)/);
  assert.doesNotMatch(joined, /Brush\.verticalGradient/);

  // Direction flags: 90 deg runs horizontally, 0 deg runs against the strip axis.
  assert.match(ktPaintGroups(resolveDeclarations({ "background-image": "linear-gradient(90deg, #000000 0%, #ffffff 100%)" }, "Box"), {}).join(""),
    /horizontal = true, reverse = false/);
  assert.match(ktPaintGroups(resolveDeclarations({ "background-image": "linear-gradient(270deg, #000000 0%, #ffffff 100%)" }, "Box"), {}).join(""),
    /horizontal = true, reverse = true/);

  // Rounded corners keep the stock brush (shape-clipped background).
  const rounded = resolveDeclarations({
    "background-image": "linear-gradient(180deg, #000000 0%, #ffffff 100%)",
    "border-top-left-radius": "8px", "border-top-right-radius": "8px",
    "border-bottom-right-radius": "8px", "border-bottom-left-radius": "8px",
  }, "Box");
  assert.doesNotMatch(ktPaintGroups(rounded, {}).join(""), /kilnAxialGradient/);
  assert.match(ktPaintGroups(rounded, {}).join(""), /Brush\.verticalGradient/);

  // Duplicate stop fractions keep the stock brush (hard step).
  const duplicated = resolveDeclarations({
    "background-image": "linear-gradient(180deg, #000000 0%, #ffffff 0%, #ffffff 100%)",
  }, "Box");
  assert.doesNotMatch(ktPaintGroups(duplicated, {}).join(""), /kilnAxialGradient/);

  // Angled gradients stay on the kilnBackgroundLayers path.
  const angled = resolveDeclarations({ "background-image": "linear-gradient(135deg, #000000 0%, #ffffff 100%)" }, "Box");
  assert.doesNotMatch(ktPaintGroups(angled, {}).join(""), /kilnAxialGradient/);
  assert.match(ktPaintGroups(angled, {}).join(""), /kilnBackgroundLayers/);
});

test("compose-styles keeps 0deg distinct from 180deg (KILN-17-FIX parser fix)", () => {
  const zero = resolveDeclarations({ "background-image": "linear-gradient(0deg, #000000 0%, #ffffff 100%)" }, "Box");
  const toTop = resolveDeclarations({ "background-image": "linear-gradient(to top, #000000 0%, #ffffff 100%)" }, "Box");
  // `0deg` and `to top` give identical output (both angle 0, gradient runs upward).
  assert.deepEqual(zero.backgrounds, toTop.backgrounds);
  assert.equal(ktPaintGroups(zero, {}).join(""), ktPaintGroups(toTop, {}).join(""));
  // For kilnAxialGradient this means reverse = true (CSS 0 deg runs against the strip axis).
  const strip = ktAxialGradientStrip(zero.backgrounds);
  assert.equal(strip?.reverse, true);
  assert.equal(strip?.horizontal, false);
  // The stock brush path inverts the stops so the first stop lands at the bottom.
  assert.equal(
    ktStockBackgroundBrush(zero.backgrounds),
    "Brush.verticalGradient(0f to Color(0xFFFFFFFF), 1f to Color(0xFF000000))",
  );
  // Unparseable angles still fall back to 180 as before.
  const junk = resolveDeclarations({ "background-image": "linear-gradient(abcdeg, #000000 0%, #ffffff 100%)" }, "Box");
  assert.equal(junk.backgrounds[0]?.angle, 180);
});

test("compose-styles composites clean Image alpha layers with ModulateAlpha", () => {
  const clean = resolveDeclarations({ opacity: "0.5" }, "Image");
  const groups = ktPaintGroups(clean, { isImage: true });
  assert.match(groups[0], /^\.graphicsLayer \{ this\.compositingStrategy = CompositingStrategy\.ModulateAlpha; this\.alpha = 0\.5f \}$/);

  // A non-image keeps the default strategy.
  assert.doesNotMatch(ktPaintGroups(clean, {})[0], /ModulateAlpha/);
  // Any other paint group (shadow, background, border, clip, effects) disables it.
  const shadowed = resolveDeclarations({ opacity: "0.5", "box-shadow": "0 0 8px rgba(0, 0, 0, 0.5)" }, "Image");
  assert.doesNotMatch(ktPaintGroups(shadowed, { isImage: true })[0], /ModulateAlpha/);
  const rounded = resolveDeclarations({ opacity: "0.5", "border-top-left-radius": "8px" }, "Image");
  assert.doesNotMatch(ktPaintGroups(rounded, { isImage: true })[0], /ModulateAlpha/);
  // A transform-only layer without alpha keeps the default too.
  const scaled = resolveDeclarations({ transform: "scale(1.2)" }, "Image");
  assert.doesNotMatch(ktPaintGroups(scaled, { isImage: true })[0], /ModulateAlpha/);
});

test("compose-styles emits BasicText TextStyle with KilnDefaultLineHeightStyle, Hyphens, and LineBreak", () => {
  const s = resolveDeclarations({
    "font-size": "18px",
    "font-weight": "700",
    "line-height": "24px",
    "letter-spacing": "0.5px",
    color: "#ffffff",
    "text-align": "center",
    "word-break": "keep-all",
    hyphens: "auto",
    "text-overflow": "ellipsis",
    "white-space": "nowrap",
  }, "Text", 2);

  const kt = ktTextStyle(s.text);
  assert.match(kt, /fontSize = 18\.sp/);
  assert.match(kt, /fontWeight = FontWeight\(700\)/);
  assert.match(kt, /platformStyle = KilnDefaultPlatformTextStyle/);
  assert.match(kt, /lineHeight = 24\.sp/);
  assert.match(kt, /lineHeightStyle = KilnDefaultLineHeightStyle/);
  assert.match(kt, /lineBreak = LineBreak\.Simple\.copy\(wordBreak = LineBreak\.WordBreak\.Phrase\)/);
  assert.match(kt, /hyphens = Hyphens\.Auto/);
  assert.equal(s.text.ellipsis, true);
  assert.equal(s.text.nowrap, true);
  assert.equal(s.text.maxLines, 2);
});

test("compose-styles analyzes compile-time focus-visible, media, starting-style, leaving, and keyframes", () => {
  const res = compileCss([
    {
      file: "src/screens/Card.module.css",
      source: `
        @keyframes shimmer {
          0% { background-color: #1a1a23; }
          50% { background-color: #24242f; }
          100% { background-color: #1a1a23; }
        }
        .card {
          width: 150px;
          height: 225px;
          border-radius: 8px;
          background-color: #1a1a23;
          transition: transform 150ms cubic-bezier(0.2, 0, 0, 1);
          animation: shimmer 1200ms linear infinite;
        }
        .card:focus-visible {
          transform: scale(1.1);
          box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
        }
        .card:leaving {
          opacity: 0;
          animation: none;
          transition: opacity 200ms ease-out;
        }
        @starting-style {
          .card { opacity: 0; }
        }
        @media (max-width: 600px) {
          .card { width: 120px; }
        }
      `,
    },
  ]);
  assert.deepEqual(res.diagnostics, []);
  const sheet = res.ir.modules[0];
  const cardScoped = sheet.classes.card;
  const analysis = analyzeElementStyles(res.ir, [sheet], sheet.keyframes, "Button", [cardScoped], [cardScoped]);

  assert.equal(analysis.hasFocusVisible, true);
  assert.equal(analysis.hasHover, false);
  assert.equal(analysis.hasLeaving, true);
  assert.equal(analysis.hasStarting, true);
  assert.equal(analysis.hasMediaWidth, true);
  assert.equal(analysis.exitDurationMs, 200);
  assert.equal(analysis.starting?.opacity, 0);
  assert.equal(analysis.transitions.length, 1);
  assert.equal(ktEasing(analysis.transitions[0].easing), "CubicBezierEasing(0.2f, 0f, 0f, 1f)");
  assert.equal(analysis.animations.length, 1);

  const rules = new ElementRules(res.ir, [sheet], "Button", "card", [cardScoped], []);
  const focused = rules.at({ bits: new Set([rules.axis("focus-visible")!.id]) }).style;
  assert.equal(focused.shadows.length, 1);
  assert.deepEqual(focused.transform, [{ kind: "scale", sx: 1.1, sy: 1.1 }]);

  const compact = rules.at({ bits: new Set(), width: 400 }).style;
  assert.deepEqual(compact.width, { dp: 120, percent: null });
});

// KILN-78: one arithmetic of `calc()`. The numbers of Compose are those of the core, which a second reading
// of the string would not give.
const CALCULATIONS: [expression: string, dp: number, percent: number | null][] = [
  ["100px * 0.4", 40, null], ["0.4 * 100px", 40, null], ["100px / 4", 25, null], ["100px * 0", 0, null],
  ["100px - (20px - 5px)", 85, null], ["(100% - 20px) / 3", -20 / 3, 100 / 3], ["1e2px + 1px", 101, null],
  ["100px * (1 / 4)", 25, null], ["calc(100px * 0.4) + 1px", 41, null], ["((10px)) * (2 + 1)", 30, null],
  ["2 * (3px + 1px) * -1", -8, null], ["-1 * -40px", 40, null], ["100px / -2 + 80px", 30, null],
  ["100px - 100px / 3 * 3", 0, null], ["100% - 100%", 0, 0], ["50% - 6px", -6, 50], ["100% * -1", 0, -100],
  ["10px / (3 - 1) / calc(1 + 1)", 2.5, null],
];

test("compose lengths of calc() are those of the core", () => {
  for (const [expression, dp, percent] of CALCULATIONS) {
    const css = `calc(${expression})`;
    const core = calculate(tokenize(css)[0].children!);
    // Thirds differ in the last digit from the same written as a fraction.
    const round = (value: number) => Math.round(value * 1e9);
    assert.deepEqual([round(core!.dp), round(core!.percent)], [round(dp), round(percent ?? 0)], css);
    // `left` may be negative: nothing is cut.
    assert.deepEqual(parseLength(css, "left"), { dp: core!.dp, percent: percent === null ? null : core!.percent }, css);
    const { ir, diagnostics } = compileCss([{ file: "a.module.css", source: `.a { left: ${css}; }` }]);
    assert.deepEqual(diagnostics, [], css);
    assert.deepEqual(ir.modules[0].rules[0].declarations.left.measurements,
      [{ dp: core!.dp, percent: core!.percent, clampNonnegative: false }], css);
  }
});

test("an expression which is not a length is refused, not turned into a number", () => {
  for (const value of ["calc(0)", "calc(5)", "calc(0 * 5)", "calc(10px / 0)", "calc(10px / (1 - 1))", "calc(10px / (1 / 0))", "calc(10px * 10px)",
    "calc(10px / 2px)", "calc(10px+5px)", "calc(5 + 10px)", "calc(0 + 10px)", "calc(-(10px))", "calc(10px 5px)"]) {
    assert.deepEqual(compileCss([{ file: "a.module.css", source: `.a { width: ${value}; }` }]).diagnostics
      .map(diagnostic => diagnostic.code), ["KCSS0002"], value);
  }
  for (const value of ["10foo", "10px 5px", "calc(10px * 10px)", "calc(1px) + 1px", "1em"]) {
    assert.throws(() => parseLength(value, "width"), /`width` has a length which is not read/, value);
  }
});

test("a negative calc() of a property without negative values is zero", () => {
  for (const property of ["width", "height", "min-width", "min-height", "max-width", "max-height", "flex-basis"]) {
    assert.deepEqual(parseLength("calc(100px * -0.4)", property), { dp: 0, percent: null }, property);
  }
  for (const property of ["top", "right", "bottom", "left"]) {
    assert.deepEqual(parseLength("calc(100px * -0.4)", property), { dp: -40, percent: null }, property);
  }
  // A mixed one is cut where its basis is known, by the runtime.
  assert.deepEqual(parseLength("calc(10% - 50px)", "width"), { dp: -50, percent: 10 });
});
