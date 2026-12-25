// KILN-41/R4: sound read-tracking proxy decomposition for StyleVariants.
// 1) Probe `axes` (fill + clear + round + 10 independent) must keep RoundedCornerShape(10.dp).
// 2) Coupled projection exceeding 12 axes (e.g. 7 background-color + 6 border-radius) must report KCSS0028, never Kiln internal error.
// 3) Forced decomposed mode on <=12 axes matches exact 2^N table across 200 seeded random interacting stylesheets
//    for decide (in every reachable world), any, every, and restrict.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";
import { compileCss } from "@plasma-media/kiln-core/style";
import { ElementRules, evaluateDecision, setForceDecomposeForTests } from "../../targets/compose/emit/styles/variants.ts";
import type { ResolvedElementStyle } from "../../targets/compose/emit/styles/styles.ts";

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

test("KILN-41/R4: coupled projection (7 background-color + 6 border-radius = 13 axes) reports KCSS0028, never internal error", context => {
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
  const k28 = composeErrors.filter(d => d.code === "KCSS0028");
  assert.equal(k28.length, 1, `expected KCSS0028, got ${JSON.stringify(composeErrors)}`);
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
  }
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
