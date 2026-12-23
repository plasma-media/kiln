import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "../..");
const fixturesPath = join(repoRoot, "conformance/fixtures.json");
const extraPath = join(repoRoot, "targets/compose/runtime/ui/src/test/resources/compiled-parity-extra.golden.json");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-parity-tests"));

const rawFixtures = JSON.parse(readFileSync(fixturesPath, "utf8"));
const extraDoc = JSON.parse(readFileSync(extraPath, "utf8"));

function hasAnyText(node) {
  if (node.text) return true;
  return (node.children ?? []).some(hasAnyText);
}

// 59 pure layout cases from fixtures.json
const layout59 = rawFixtures.filter(c => !c.pixelProbes && !hasAnyText(c.root));
const extraCases = extraDoc.fixtures;

// Cases intentionally disallowed by approved diagnostics (verified separately below)
const expectedErrors = new Map([
  ["absolute-skips-static-ancestor", "KCSS0002"],
  ["absolute-escapes-intervening-clip", "KCSS0002"],
  ["negative-stack-behind-root", "KCSS0017"],
]);

function pascal(name) {
  return "Case" + name.split(/[^A-Za-z0-9]+/).filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join("");
}

function colorHex(index) {
  const rgb = ((index + 1) * 0x042315) & 0xffffff;
  return "#" + rgb.toString(16).padStart(6, "0");
}

function buildScreenSources(testCase, assignProbeColors) {
  const cssLines = [];
  const textProps = [];
  const probeColorMap = {};
  let clsIdx = 0;
  let colorIdx = 0;

  // Check if this is the special shared-component case
  if (testCase.sharedComponent) {
    const css = [
      ".page { display: flex; width: 320px; flex-direction: column; row-gap: 12px; align-items: start; }",
      ".stockRow { display: flex; width: 320px; flex-direction: row; column-gap: 8px; align-items: start; }",
      ".wrapRow { display: flex; width: 140px; flex-direction: row; flex-wrap: wrap; column-gap: 8px; row-gap: 8px; align-items: start; }",
      ".chip { display: flex; width: 80px; height: 28px; flex-shrink: 0; }",
    ].join("\n");
    const tsx = [
      `import styles from "./${pascal(testCase.name)}.module.css";`,
      "function SharedChip(props: { chipId: string }) {",
      "  return <div id={props.chipId} class={styles.chip} />;",
      "}",
      `export function ${pascal(testCase.name)}() {`,
      "  return (",
      '    <div id="page" class={styles.page}>',
      '      <div id="stockRow" class={styles.stockRow}><SharedChip chipId="c1" /><SharedChip chipId="c2" /></div>',
      '      <div id="wrapRow" class={styles.wrapRow}><SharedChip chipId="c3" /><SharedChip chipId="c4" /></div>',
      "    </div>",
      "  );",
      "}",
    ].join("\n");
    return { css, tsx, textProps, probeColorMap };
  }

  function emitNode(node) {
    const clsName = `n${++clsIdx}`;
    const decls = { ...(node.style ?? {}) };
    if (assignProbeColors) {
      const hex = colorHex(colorIdx++);
      if (!decls["background-color"]) decls["background-color"] = hex;
      probeColorMap[hex.toLowerCase()] = node.id;
    }
    // Normalize border-<side>-width + border-<side>-style -> Kiln CSS catalog `border-width: T R B L`
    const bWidths = ["top", "right", "bottom", "left"].map(side => {
      const bw = decls[`border-${side}-width`];
      delete decls[`border-${side}-width`];
      delete decls[`border-${side}-style`];
      return bw ?? "0px";
    });
    if (bWidths.some(w => w !== "0" && w !== "0px")) {
      decls["border-width"] = bWidths.join(" ");
      decls["border-style"] = "solid";
      decls["border-color"] = "#000000";
    }
    // `direction` is provided by platform LocalLayoutDirection (not a CSS catalog property)
    if (decls.direction) delete decls.direction;
    if (node.text) {
      decls["font-size"] = `${node.text.size}px`;
      if (node.text.lineHeight != null) decls["line-height"] = `${node.text.lineHeight}px`;
      if (node.text.weight != null) decls["font-weight"] = String(node.text.weight);
      if (node.text.whiteSpace) decls["white-space"] = node.text.whiteSpace;
      if (node.text.ellipsis) decls["text-overflow"] = "ellipsis";
      // Block display isn't needed on <span> in Kiln CSS dialect
      if (decls.display === "block") delete decls.display;
    }
    // Remove unsupported or auto-implicit values only if needed (keep everything valid in Kiln CSS catalog!)
    const declStr = Object.entries(decls).map(([k, v]) => `  ${k}: ${v};`).join("\n");
    cssLines.push(`.${clsName} {\n${declStr}\n}`);

    if (node.text) {
      const propName = `t${textProps.length}`;
      textProps.push({ name: propName, value: node.text.value });
      return `<span id="${node.id}" class={styles.${clsName}}>{props.${propName}}</span>`;
    }

    const childrenJsx = (node.children ?? []).map(emitNode);
    if (node.intrinsic) {
      const leafCls = `n${++clsIdx}`;
      cssLines.push(`.${leafCls} {\n  width: ${node.intrinsic[0]}px;\n  height: ${node.intrinsic[1]}px;\n  flex-shrink: 0;\n}`);
      childrenJsx.push(`<div class={[styles.kbox, styles.${leafCls}]} />`);
    }

    if (childrenJsx.length === 0) {
      return `<div id="${node.id}" class={[styles.kbox, styles.${clsName}]} />`;
    }
    return `<div id="${node.id}" class={[styles.kbox, styles.${clsName}]}>${childrenJsx.join("")}</div>`;
  }

  const rootJsx = emitNode(testCase.root);
  const propSig = textProps.length
    ? `props: { ${textProps.map(p => `${p.name}: string`).join("; ")} }`
    : "";
  const tsx = [
    `import styles from "./${pascal(testCase.name)}.module.css";`,
    `export function ${pascal(testCase.name)}(${propSig}) {`,
    `  return ${rootJsx};`,
    "}",
  ].join("\n");
  // A box of a case is a flex container; first, so that any `display` of the case wins.
  return { css: [".kbox {\n  display: flex;\n}", ...cssLines].join("\n"), tsx, textProps, probeColorMap };
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const workRoot = join(outDir, "_work");
const srcDir = join(workRoot, "src/screens");
mkdirSync(srcDir, { recursive: true });

writeFileSync(join(workRoot, "tsconfig.json"), JSON.stringify({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    jsx: "preserve", jsxImportSource: "@plasma-media/kiln",
    strict: true,
    noEmit: true,
    paths: {
      "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "core/api/jsx-runtime.d.ts")],
    },
  },
  include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
}, null, 2));

writeFileSync(join(workRoot, "kiln.config.json"), JSON.stringify({
  version: 1,
  sourceRoot: "src",
  tsconfig: "tsconfig.json",
  outDir: "out",
}, null, 2));

const allCases = [
  ...layout59.map(c => ({ ...c, group: "layout59" })),
  ...extraCases.map(c => ({ ...c, group: c.name.startsWith("real-") ? "real6" : "sym4" })),
];

// 1. Verify the expected error cases are rejected with exact diagnostic codes
const diagnosticResults = [];
for (const c of allCases) {
  const expectedCode = expectedErrors.get(c.name);
  if (!expectedCode) continue;
  const errRoot = join(outDir, "_err_" + pascal(c.name));
  const errSrc = join(errRoot, "src/screens");
  mkdirSync(errSrc, { recursive: true });
  writeFileSync(join(errRoot, "tsconfig.json"), readFileSync(join(workRoot, "tsconfig.json"), "utf8"));
  writeFileSync(join(errRoot, "kiln.config.json"), readFileSync(join(workRoot, "kiln.config.json"), "utf8"));
  const { css, tsx } = buildScreenSources(c, Boolean(c.probes));
  writeFileSync(join(errSrc, `${pascal(c.name)}.module.css`), css);
  writeFileSync(join(errSrc, `${pascal(c.name)}.tsx`), tsx);
  const res = build({ config: join(errRoot, "kiln.config.json"), target: "compose", out: join(errRoot, "out") });
  const codes = res.diagnostics.map(d => d.code);
  if (!codes.includes(expectedCode)) {
    throw new Error(`Expected diagnostic ${expectedCode} for ${c.name}, got ${JSON.stringify(res.diagnostics)}`);
  }
  diagnosticResults.push({ name: c.name, expectedCode, actualCodes: codes });
  rmSync(errRoot, { recursive: true, force: true });
}

// 2. Write and compile all compilable cases in one batch through the REAL Kiln CLI
const registryEntries = [];
for (const c of allCases) {
  if (expectedErrors.has(c.name)) continue;
  const compName = pascal(c.name);
  const { css, tsx, textProps, probeColorMap } = buildScreenSources(c, Boolean(c.probes));
  writeFileSync(join(srcDir, `${compName}.module.css`), css);
  writeFileSync(join(srcDir, `${compName}.tsx`), tsx);
  registryEntries.push({
    name: c.name,
    group: c.group,
    compName,
    viewport: c.viewport,
    textProps,
    probeColorMap,
    hasProbes: Boolean(c.probes),
    rtl: c.root?.style?.direction === "rtl",
    rootAutoInline: c.root?.style?.["margin-left"] === "auto" && c.root?.style?.["margin-right"] === "auto",
  });
}

const compileOut = join(workRoot, "out");
const buildRes = build({ config: join(workRoot, "kiln.config.json"), target: "compose", out: compileOut });
const hardErrors = buildRes.diagnostics.filter(d => d.level === "error");
if (hardErrors.length > 0) {
  console.error("COMPILE ERRORS:", JSON.stringify(hardErrors, null, 2));
  process.exit(1);
}

// Copy emitted compose Kotlin into outDir
cpSync(join(compileOut, "compose"), join(outDir, "compose"), { recursive: true });

// Generate Kotlin registry calling the REAL compiled Screen_* functions
const regLines = [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal data class CompiledParityCase(",
  "    val name: String,",
  "    val group: String,",
  "    val width: Int,",
  "    val height: Int,",
  "    val probeColors: Map<Int, String>,",
  "    val rtl: Boolean,",
  "    val rootAutoInline: Boolean,",
  "    val render: @Composable () -> Unit,",
  ")",
  "",
  "internal object CompiledParityRegistry {",
  "    val verifiedDiagnostics: Map<String, String> = mapOf(",
  ...diagnosticResults.map(d => `        ${JSON.stringify(d.name)} to ${JSON.stringify(d.expectedCode)},`),
  "    )",
  "    val cases: List<CompiledParityCase> = listOf(",
];

for (const e of registryEntries) {
  const pkg = `kiln.generated.m_screens.m_${e.compName}_2e_tsx`;
  const args = e.textProps.map(p => `${p.name} = ${JSON.stringify(p.value).replaceAll("$", "\\$")}`).join(", ");
  const colorEntries = Object.entries(e.probeColorMap).map(([hex, id]) => {
    const argb = `0xFF${hex.slice(1).toUpperCase()}.toInt()`;
    return `${argb} to ${JSON.stringify(id)}`;
  }).join(", ");
  regLines.push(
    `        CompiledParityCase(${JSON.stringify(e.name)}, ${JSON.stringify(e.group)}, ${e.viewport[0]}, ${e.viewport[1]}, mapOf(${colorEntries}), ${e.rtl}, ${e.rootAutoInline}) { ${pkg}.Screen_${e.compName}(${args}) },`,
  );
}
regLines.push("    )", "}");

mkdirSync(join(outDir, "app/kiln/runtime"), { recursive: true });
writeFileSync(join(outDir, "app/kiln/runtime/CompiledParityRegistry.kt"), regLines.join("\n") + "\n");
rmSync(workRoot, { recursive: true, force: true });

console.log(`Generated ${registryEntries.length} compiled parity screens + verified ${diagnosticResults.length} diagnostic-rejected cases.`);
