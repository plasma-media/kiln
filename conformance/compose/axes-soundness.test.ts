// KILN-41/R4: sound read-tracking proxy decomposition for StyleVariants.
// 1) Probe `axes` (fill + clear + round + 10 independent) must keep RoundedCornerShape(10.dp).
// 2) Coupled projection exceeding 12 axes (e.g. 7 background-color + 6 border-radius) must report KCSS0033, never Kiln internal error.
// 3) Forced decomposed mode on <=12 axes matches exact 2^N table across 200 seeded random interacting stylesheets
//    for decide (in every reachable world), any, every, and restrict.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../../cli/src/index.ts";
import { compileCss, catalog } from "@plasma-media/kiln-core/style";
import { ElementRules, evaluateDecision, setForceDecomposeForTests, STYLE_KEY_TO_CSS_PROPS, TEXT_KEY_TO_CSS_PROPS } from "@plasma-media/kiln-target-compose/emit/styles/variants";
import { resolveDeclarations, type ResolvedElementStyle } from "@plasma-media/kiln-target-compose/emit/styles/styles";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-r4-axes-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const compose = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(out, "compose") });
  const dom = build({ config: join(root, "kiln.config.json"), target: "dom", out: join(out, "dom") });
  const kt = () => compose.manifest ? readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => f.endsWith(".kt")).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n") : "";
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-41/R4: probe axes (transparent root, fill, clear, round + 10 independent) keeps RoundedCornerShape(10.dp)", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "styles.module.css": `
.root { width: 100px; height: 100px; background-color: transparent; }
.fill { background-color: #ff0000; }
.clear { background-color: transparent; }
.round { border-radius: 10px; }
.p0 { opacity: 0.5; }
.p1 { margin-top: 3px; }
.p2 { margin-left: 3px; }
.p3 { margin-right: 3px; }
.p4 { margin-bottom: 3px; }
.p5 { width: 60px; }
.p6 { height: 60px; }
.p7 { font-size: 20px; }
.p8 { letter-spacing: 1px; }
.p9 { z-index: 2; }
`,
    "App.tsx": `
import styles from "./styles.module.css";
export function RootScreen(props: {
  fill: boolean; clear: boolean; round: boolean;
  p0: boolean; p1: boolean; p2: boolean; p3: boolean; p4: boolean;
  p5: boolean; p6: boolean; p7: boolean; p8: boolean; p9: boolean;
}) {
  return (
    <div class={[styles.root, {
      [styles.fill]: props.fill, [styles.clear]: props.clear, [styles.round]: props.round,
      [styles.p0]: props.p0, [styles.p1]: props.p1, [styles.p2]: props.p2, [styles.p3]: props.p3,
      [styles.p4]: props.p4, [styles.p5]: props.p5, [styles.p6]: props.p6, [styles.p7]: props.p7,
      [styles.p8]: props.p8, [styles.p9]: props.p9,
    }]}>{\`\${props.fill}\`}</div>
  );
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = kt();
  assert.match(code, /RoundedCornerShape\(10\.dp\)/, `border-radius 10dp was lost:\n${code}`);
  assert.match(code, /0xFFFF0000/i);
});

test("KILN-41/R4: coupled projection (7 background-color + 6 border-radius = 13 axes) reports KCSS0033, never internal error", context => {
  const bgs = Array.from({ length: 7 }, (_, i) => `.bg${i} { background-color: #${(i + 1).toString(16).repeat(6)}; }`).join("\n");
  const rads = Array.from({ length: 6 }, (_, i) => `.r${i} { border-radius: ${(i + 2) * 2}px; }`).join("\n");
  const bindings = [
    ...Array.from({ length: 7 }, (_, i) => `[styles.bg${i}]: props.flag`),
    ...Array.from({ length: 6 }, (_, i) => `[styles.r${i}]: props.flag`),
  ].join(", ");
  const { composeErrors, domErrors } = compile(context, {
    "Demo.module.css": `.box { display: flex; }\n${bgs}\n${rads}\n`,
    "Home.tsx": `
import styles from "./Demo.module.css";
export function Home(props: { flag: boolean }) {
  return <div class={[styles.box, { ${bindings} }]} />;
}
`,
  });
  assert.deepEqual(domErrors, []);
  const k28 = composeErrors.filter(d => d.code === "KCSS0033");
  assert.equal(k28.length, 1, `expected KCSS0033, got ${JSON.stringify(composeErrors)}`);
  assert.equal(k28[0].file, "Home.tsx");
  assert.equal(k28[0].line, 4);
  assert.match(k28[0].message, /Hint:/);
});

// Deterministic PRNG (Mulberry32)
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("KILN-41/R4: forced decomposed mode matches exact 2^N table across 200 seeded random interacting stylesheets", () => {
  const rand = mulberry32(20261226);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];

  const DECL_POOL = [
    "background-color: transparent;",
    "background-color: #ff0000;",
    "background-color: #00ff00;",
    "border-radius: 0px;",
    "border-radius: 10px;",
    "border: 2px solid #ffffff;",
    "box-shadow: 0 4px 8px #000000;",
    "display: flex;",
    "display: none;",
    "flex-direction: row;",
    "flex-direction: column;",
    "width: 80px;",
    "height: 40px;",
    "overflow: hidden;",
    "position: relative;",
    "position: absolute;",
    "top: 8px;",
    "left: 12px;",
    "opacity: 0.5;",
    "opacity: 1;",
    "transform: scale(1.1);",
    "z-index: 3;",
    "padding: 6px;",
  ];

  // Realistic projections matching what emit/ui.ts actually asks of StyleVariants:
  const PROJECTIONS: ((s: ResolvedElementStyle) => string)[] = [
    // Background + radius interaction (exact pattern from probe `axes`)
    s => s.backgroundColor && s.backgroundColor.alpha > 0
      ? `bg:${s.backgroundColor.kt}:${s.radii.map(r => r.dp).join(",")}`
      : "none",
    // Border + radius + shadow
    s => s.borderWidths.some(w => w > 0)
      ? `border:${s.borderWidths.join(",")}:${s.radii[0].dp}:${s.shadows.length}`
      : `noborder:${s.shadows.length}`,
    // Display + size + flex-direction
    s => s.isHidden ? "hidden" : `${s.display}:${s.direction}:${s.width?.dp ?? "auto"}x${s.height?.dp ?? "auto"}`,
    // Overflow + radius
    s => s.overflowHidden ? `clip:${s.radii[0].dp}` : "noclip",
    // Position + insets
    s => s.position === "absolute" ? `abs:${s.inset.map(i => i?.dp ?? "a").join(",")}` : s.position,
    // Opacity + transform
    s => `op:${s.opacity}:tr:${s.transform.length}`,
  ];

  for (let trial = 0; trial < 200; trial++) {
    const classCount = 4 + Math.floor(rand() * 5); // 4..8 conditional classes (+ optional media/state -> <= 10 axes)
    const lines = [`.root { display: flex; background-color: transparent; width: 100px; height: 100px; }`];
    for (let c = 0; c < classCount; c++) {
      const d1 = pick(DECL_POOL);
      const d2 = rand() < 0.35 ? pick(DECL_POOL) : "";
      lines.push(`.c${c} { ${d1} ${d2} }`);
    }
    if (rand() < 0.5) lines.push(`.root:hover { ${pick(DECL_POOL)} }`);
    if (rand() < 0.5) lines.push(`.root:active { ${pick(DECL_POOL)} }`);
    if (rand() < 0.5) lines.push(`@media (max-width: 599px) { .root { ${pick(DECL_POOL)} } }`);

    const parsed = compileCss([{ file: `trial_${trial}.module.css`, source: lines.join("\n") }]);
    assert.deepEqual(parsed.diagnostics.filter(d => d.level === "error"), []);
    const css = parsed.ir;
    const mod = css.modules[0];
    const baseScoped = [mod.classes.root];
    const conditionals = Array.from({ length: classCount }, (_, c) => ({
      scoped: mod.classes[`c${c}`],
      test: `c${c}`,
    }));
    const rules = new ElementRules(css, [mod], "div", `trial_${trial}`, baseScoped, conditionals, ["disabled"]);
    if (rules.axes.length > 10) continue;

    const exact = rules.variants(`trial_${trial}`, { forceDecompose: false });
    const decomp = rules.variants(`trial_${trial}`, { forceDecompose: true });
    const allWorlds = exact.worlds;

    for (let pi = 0; pi < PROJECTIONS.length; pi++) {
      const proj = PROJECTIONS[pi];
      const exactDec = exact.decide(proj);
      const decompDec = decomp.decide(proj);
      for (const w of allWorlds) {
        assert.equal(
          evaluateDecision(decompDec, w),
          evaluateDecision(exactDec, w),
          `trial ${trial} proj ${pi} mismatch in world ${[...w.bits].join(",")}`,
        );
      }
    }

    // Check any() and every()
    assert.equal(decomp.any(s => s.isHidden), exact.any(s => s.isHidden), `trial ${trial} any(isHidden)`);
    assert.equal(decomp.every(s => !s.isHidden), exact.every(s => !s.isHidden), `trial ${trial} every(!isHidden)`);
    assert.equal(
      decomp.any(s => Boolean(s.backgroundColor && s.backgroundColor.alpha > 0 && s.radii[0].dp > 0)),
      exact.any(s => Boolean(s.backgroundColor && s.backgroundColor.alpha > 0 && s.radii[0].dp > 0)),
      `trial ${trial} any(bg && radius)`,
    );

    // Check restrict()
    const exactVis = exact.restrict(s => !s.isHidden);
    const decompVis = decomp.restrict(s => !s.isHidden);
    if (exactVis.worlds.length > 0) {
      const exactBg = exactVis.decide(PROJECTIONS[0]);
      const decompBg = decompVis.decide(PROJECTIONS[0]);
      for (const w of exactVis.worlds) {
        assert.equal(
          evaluateDecision(decompBg, w),
          evaluateDecision(exactBg, w),
          `trial ${trial} restrict(!isHidden) bg mismatch`,
        );
      }
    }

    // R5.5: check override() + extend(parentAxis, change) + restrict() after extend
    const parentAxis = { id: `p:${trial}:row`, kind: "class" as const, kt: "pRow", owner: `p:${trial}` };
    const exactExt = exact
      .override(s => ({ ...s, zIndex: null }))
      .extend([parentAxis], (s, w) => w.bits.has(parentAxis.id) ? { ...s, direction: "row" } : s)
      .restrict(s => !s.isHidden);
    const decompExt = decomp
      .override(s => ({ ...s, zIndex: null }))
      .extend([parentAxis], (s, w) => w.bits.has(parentAxis.id) ? { ...s, direction: "row" } : s)
      .restrict(s => !s.isHidden);
    if (exactExt.worlds.length > 0) {
      const exactExtDec = exactExt.decide(PROJECTIONS[2]);
      const decompExtDec = decompExt.decide(PROJECTIONS[2]);
      for (const w of exactExt.worlds) {
        assert.equal(
          evaluateDecision(decompExtDec, w),
          evaluateDecision(exactExtDec, w),
          `trial ${trial} override+extend+restrict mismatch`,
        );
      }
    }
  }
});

test("KILN-41/R5.1: nested 12 child classes + 1 parent class (13 axes via extend) preserves every child style", context => {
  const P = [
    "width: 60px", "height: 61px", "border-radius: 10px", "opacity: 0.5",
    "background-color: #ff0000", "padding-top: 7px", "font-size: 21px", "z-index: 2",
    "letter-spacing: 1px", "margin-top: 3px", "margin-left: 4px", "padding-left: 5px",
  ];
  const css = `.par { display: flex; flex-direction: column; }\n.ch { width: 100px; height: 100px; }\n.q0 { flex-direction: row; }\n` +
    P.map((d, i) => `.p${i} { ${d}; }`).join("\n") + "\n";
  const sig = ["q0", ...P.map((_, i) => `p${i}`)];
  const { composeErrors, domErrors, kt } = compile(context, {
    "styles.module.css": css,
    "App.tsx": `
import { createSignal } from "@plasma-media/kiln";
import styles from "./styles.module.css";
export function RootScreen() {
${sig.map(s => `  const [${s}, set_${s}] = createSignal(false);`).join("\n")}
  return <div class={[styles.par, { [styles.q0]: q0() }]}>
    <button onClick={() => { ${sig.map(s => `set_${s}(true);`).join(" ")} }}>{\`\${1}\`}</button>
    <div class={[styles.ch, { ${P.map((_, i) => `[styles.p${i}]: p${i}()`).join(", ")} }]}>{\`\${2}\`}</div>
  </div>;
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = kt();
  for (const needle of [/\b60\.0\b/, /\b61\.0\b/, /RoundedCornerShape\(10\.dp\)/, /0\.5f/, /0xFFFF0000/i, /7\.0/, /21f/, /2f/, /1f/, /3\.0/, /4\.0/, /5\.0/]) {
    assert.match(code, needle, `nested 12+1 lost style matching ${needle}:\n${code}`);
  }
});

test("KILN-41/R5.2: component root with 13 axes called from a screen (callerVariants) builds cleanly without internal error", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "styles.module.css": `
.root { width: 100px; height: 100px; background-color: transparent; }
.fill { background-color: #ff0000; }
.clear { background-color: transparent; }
.round { border-radius: 10px; }
.p0 { opacity: 0.5; }
.p1 { margin-top: 3px; }
.p2 { margin-left: 3px; }
.p3 { margin-right: 3px; }
.p4 { margin-bottom: 3px; }
.p5 { width: 60px; }
.p6 { height: 60px; }
.p7 { font-size: 20px; }
.p8 { letter-spacing: 1px; }
.p9 { z-index: 2; }
`,
    "App.tsx": `
import { createSignal } from "@plasma-media/kiln";
import styles from "./styles.module.css";
function Card(props: {
  fill: boolean; clear: boolean; round: boolean;
  p0: boolean; p1: boolean; p2: boolean; p3: boolean; p4: boolean;
  p5: boolean; p6: boolean; p7: boolean; p8: boolean; p9: boolean;
}) {
  return <div class={[styles.root, {
    [styles.fill]: props.fill, [styles.clear]: props.clear, [styles.round]: props.round,
    [styles.p0]: props.p0, [styles.p1]: props.p1, [styles.p2]: props.p2, [styles.p3]: props.p3,
    [styles.p4]: props.p4, [styles.p5]: props.p5, [styles.p6]: props.p6, [styles.p7]: props.p7,
    [styles.p8]: props.p8, [styles.p9]: props.p9,
  }]}>{\`\${props.fill}\`}</div>;
}
export function RootScreen() {
  const [on, setOn] = createSignal(false);
  return <div><button onClick={() => setOn(!on())}><Card fill={on()} clear={false} round={true} p0={on()} p1={on()} p2={on()} p3={on()} p4={on()} p5={on()} p6={on()} p7={on()} p8={on()} p9={on()} /></button></div>;
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = kt();
  assert.match(code, /RoundedCornerShape\(10\.dp\)/);
  assert.match(code, /0xFFFF0000/i);
});

test("KILN-41/R5.3: derived completeness check of STYLE_KEY_TO_CSS_PROPS and TEXT_KEY_TO_CSS_PROPS across all catalog CSS properties", () => {
  const SAMPLES: Record<string, string> = {
    "display": "flex", "flex-direction": "row", "flex-wrap": "wrap",
    "justify-content": "center", "align-items": "center", "align-self": "flex-end", "align-content": "center",
    "gap": "12px", "row-gap": "8px", "column-gap": "10px",
    "flex": "1 0 40px", "flex-grow": "2", "flex-shrink": "0", "flex-basis": "50px",
    "width": "120px", "height": "80px", "min-width": "20px", "min-height": "20px", "max-width": "200px", "max-height": "200px",
    "margin": "8px", "margin-top": "4px", "margin-right": "4px", "margin-bottom": "4px", "margin-left": "4px",
    "padding": "8px", "padding-top": "4px", "padding-right": "4px", "padding-bottom": "4px", "padding-left": "4px",
    "border": "2px solid #00ff00", "border-top": "2px solid #00ff00", "border-right": "2px solid #00ff00",
    "border-bottom": "2px solid #00ff00", "border-left": "2px solid #00ff00",
    "border-width": "3px", "border-top-width": "3px", "border-right-width": "3px", "border-bottom-width": "3px", "border-left-width": "3px",
    "border-color": "#00ff00", "border-top-color": "#00ff00", "border-right-color": "#00ff00", "border-bottom-color": "#00ff00", "border-left-color": "#00ff00",
    "border-style": "solid", "border-top-style": "solid", "border-right-style": "solid", "border-bottom-style": "solid", "border-left-style": "solid",
    "border-radius": "10px", "border-top-left-radius": "6px", "border-top-right-radius": "6px", "border-bottom-right-radius": "6px", "border-bottom-left-radius": "6px",
    "box-sizing": "content-box", "aspect-ratio": "16 / 9",
    "position": "absolute", "inset": "6px", "top": "6px", "right": "6px", "bottom": "6px", "left": "6px",
    "z-index": "5", "overflow": "hidden", "overflow-x": "hidden", "overflow-y": "hidden",
    "direction": "rtl", "background-color": "#112233", "background-image": "linear-gradient(180deg, #000000, #ffffff)",
    "background-position": "center", "background-size": "cover", "background-repeat": "no-repeat",
    "box-shadow": "0 4px 8px currentColor", "opacity": "0.5", "transform": "scale(1.2)", "transform-origin": "top left",
    "filter": "brightness(1.2)", "clip-path": "polygon(0 0, 100% 0, 100% 100%)",
    "mask-image": "linear-gradient(180deg, #000000, transparent)",
    "pointer-events": "none", "visibility": "hidden", "object-fit": "contain",
    "color": "#ff00ff", "caret-color": "#00ffff", "font-size": "24px", "font-weight": "700",
    "font-style": "italic", "font-family": "CustomSans", "font-variant-numeric": "tabular-nums",
    "line-height": "1.5", "letter-spacing": "2px", "text-align": "center", "text-decoration": "underline",
    "text-transform": "uppercase", "word-break": "break-all", "hyphens": "auto",
    "background": "#112233", "font": "700 24px CustomSans", "margin-block": "4px", "outline": "none", "overflow-wrap": "anywhere",
    "animation": "k 100ms", "animation-name": "k", "animation-duration": "100ms", "animation-delay": "10ms",
    "animation-direction": "reverse", "animation-fill-mode": "forwards", "animation-iteration-count": "2",
    "animation-play-state": "paused", "animation-timing-function": "linear",
    "transition": "opacity 100ms", "transition-property": "opacity", "transition-duration": "100ms",
    "transition-delay": "10ms", "transition-timing-function": "linear",
    "scroll-behavior": "smooth", "scroll-padding": "4px", "scroll-padding-top": "4px", "scroll-padding-right": "4px",
    "scroll-padding-bottom": "4px", "scroll-padding-left": "4px", "scroll-snap-align": "center", "scroll-snap-type": "x mandatory",
    "white-space": "nowrap", "text-overflow": "ellipsis", "-webkit-line-clamp": "2",
    "stop-color": "#112233", "stop-opacity": "0.5",
  };
  const BASES: Record<string, string>[] = [
    {},
    {
      "display": "flex", "color": "#123456", "font-size": "16px",
      "border": "2px solid currentColor", "box-shadow": "0 2px 4px currentColor",
      "line-height": "1.2em", "letter-spacing": "0.1em", "width": "160px", "padding": "16px",
      "background-image": "linear-gradient(90deg, #111111, #222222)",
    },
  ];
  const missing: string[] = [];
  // Every key has its own entry, whether or not a sample below moves it.
  const empty = resolveDeclarations({}, "Box");
  for (const key of Object.keys(empty)) {
    if (key !== "raw" && key !== "dyn" && key !== "text" && !STYLE_KEY_TO_CSS_PROPS[key]) missing.push(`${key} has no entry`);
  }
  for (const key of Object.keys(empty.text)) if (!TEXT_KEY_TO_CSS_PROPS[key]) missing.push(`text.${key} has no entry`);
  // Every property of the catalog is either sampled or does not reach the resolved style of an element.
  const unsampled = Object.keys(catalog).filter(prop => !SAMPLES[prop]);
  assert.deepEqual(unsampled, [], "add a sample for each new property of the catalog");
  for (const prop of Object.keys(catalog)) {
    const sample = SAMPLES[prop];
    for (const base of BASES) {
      const before = resolveDeclarations(base, "Box");
      const after = resolveDeclarations({ ...base, [prop]: sample }, "Box");
      for (const key of Object.keys(before) as (keyof ResolvedElementStyle)[]) {
        if (key === "raw" || key === "dyn") continue;
        if (key === "text") {
          for (const tk of Object.keys(before.text) as (keyof ResolvedElementStyle["text"])[]) {
            if (JSON.stringify(before.text[tk]) !== JSON.stringify(after.text[tk])) {
              const list = TEXT_KEY_TO_CSS_PROPS[tk] ?? [];
              if (!list.includes(prop)) missing.push(`text.${tk} missing "${prop}"`);
            }
          }
          continue;
        }
        if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
          const list = STYLE_KEY_TO_CSS_PROPS[key] ?? [];
          if (!list.includes(prop)) missing.push(`${key} missing "${prop}"`);
        }
      }
    }
  }
  assert.deepEqual([...new Set(missing)], [], `Dependency tables incomplete: ${missing.join(", ")}`);
});

test("KILN-41/R4: forced decomposed mode produces identical Compose Kotlin to exact mode across all kiln34 fixture screens", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-r4-kiln34-"));
  context.after(() => {
    setForceDecomposeForTests(false);
    rmSync(root, { recursive: true, force: true });
  });
  const project = join(root, "proj");
  mkdirSync(project, { recursive: true });
  cpSync(join(repo, "fixtures/kiln34"), project, { recursive: true });
  writeFileSync(join(project, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(project, "kiln.config.json"),
    JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", translations: { root: "strings", locales: ["en"] } }));
  const outExact = join(root, "out-exact");
  const outDecomp = join(root, "out-decomp");

  setForceDecomposeForTests(false);
  const rExact = build({ config: join(project, "kiln.config.json"), target: "compose", out: outExact });
  assert.deepEqual(rExact.diagnostics.filter(d => d.level === "error"), []);

  setForceDecomposeForTests(true);
  const rDecomp = build({ config: join(project, "kiln.config.json"), target: "compose", out: outDecomp });
  setForceDecomposeForTests(false);
  assert.deepEqual(rDecomp.diagnostics.filter(d => d.level === "error"), []);

  const readAllKt = (dir: string) => new Map(
    readdirSync(dir, { recursive: true }).map(String).filter(f => f.endsWith(".kt")).sort()
      .map(f => [f, readFileSync(join(dir, f), "utf8")]),
  );
  const exactKt = readAllKt(outExact);
  const decompKt = readAllKt(outDecomp);
  assert.deepEqual([...decompKt.keys()], [...exactKt.keys()]);
  for (const [file, code] of exactKt) {
    assert.equal(decompKt.get(file), code, `forced decomposed Kotlin diverged from exact in ${file}`);
  }
});

test("KILN-41/R5+themes: themed element with >12 style conditions preserves var(--token) theme fill and border-radius", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-r5-themed-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(root, "src/styles.module.css"), `
:root, [data-theme="dark"] { --accent: #00aa88; --fg: #eeeeee; }
[data-theme="light"] { --accent: #2244cc; --fg: #111111; }
.root { width: 100px; height: 100px; background-color: transparent; color: var(--fg); }
.fill { background-color: var(--accent); }
.clear { background-color: transparent; }
.round { border-radius: 10px; }
.p0 { opacity: 0.5; }
.p1 { margin-top: 3px; }
.p2 { margin-left: 3px; }
.p3 { margin-right: 3px; }
.p4 { margin-bottom: 3px; }
.p5 { width: 60px; }
.p6 { height: 60px; }
.p7 { font-size: 20px; }
.p8 { letter-spacing: 1px; }
.p9 { z-index: 2; }
`);
  writeFileSync(join(root, "src/App.tsx"), `
import { createSignal } from "@plasma-media/kiln";
import styles from "./styles.module.css";
export function RootScreen() {
  const [on, setOn] = createSignal(false);
  const [theme, setTheme] = createSignal<"dark" | "light">("dark");
  return (
    <div data-theme={theme()}>
      <button onClick={() => { setOn(!on()); setTheme(theme() === "dark" ? "light" : "dark"); }}>{\`\${1}\`}</button>
      <div class={[styles.root, {
        [styles.fill]: on(), [styles.clear]: false, [styles.round]: true,
        [styles.p0]: on(), [styles.p1]: on(), [styles.p2]: on(), [styles.p3]: on(),
        [styles.p4]: on(), [styles.p5]: on(), [styles.p6]: on(), [styles.p7]: on(),
        [styles.p8]: on(), [styles.p9]: on(),
      }]}>{\`\${on()}\`}</div>
    </div>
  );
}
`);
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({
    sourceRoot: "src", tsconfig: "tsconfig.json",
  }));
  const out = join(root, "out");
  const compose = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(out, "compose") });
  const dom = build({ config: join(root, "kiln.config.json"), target: "dom", out: join(out, "dom") });
  assert.deepEqual(dom.diagnostics.filter(d => d.level === "error"), []);
  assert.deepEqual(compose.diagnostics.filter(d => d.level === "error"), []);
  const code = readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => f.endsWith(".kt")).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  assert.match(code, /kilnThemeFill\(/);
  assert.match(code, /RoundedCornerShape\(10\.dp\)/);
  assert.match(code, /KilnAppThemes/);
});
