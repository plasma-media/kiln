import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { checkTarget, collectUsage, type TargetInput } from "../../core/target/index.ts";
import { compose } from "../../targets/compose/index.ts";
import { dom } from "../../targets/web/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");

function setup(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-svg-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) {
    rmSync(join(root, "src/screens", file), { recursive: true });
  }
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(root, "src/screens", rel), content);
  }
  const configPath = join(root, "kiln.config.json");
  const result = analyze(configPath);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources,
  };
  return { result, input };
}

test("<svg> compiles static vector icons with all shapes, inheritance, currentColor, and a11y on both targets", context => {
  const { result, input } = setup(context, {
    "Icons.module.css": [
      ".row { display: flex; column-gap: 8px; }",
      ".btn { color: #aaaaaa; transition: color 150ms ease; }",
      ".btn:focus-visible { color: #ffffff; }",
      ".icon { width: 24px; height: 24px; }",
      "",
    ].join("\n"),
    "Icons.tsx": [
      'import styles from "./Icons.module.css";',
      "export function Icons(props: { playLabel: string }) {",
      "  return <div class={styles.row}>",
      "    <button class={styles.btn} aria-label={props.playLabel}>",
      '      <svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true">',
      '        <path d="M5 3l14 9-14 9z" fill="currentColor" />',
      "      </svg>",
      "    </button>",
      '    <svg class={styles.icon} viewBox="0 0 24 24" role="img" aria-label={props.playLabel} fill="none" stroke="currentColor" stroke-width="2">',
      '      <g stroke-linecap="round" stroke-linejoin="round">',
      '        <circle cx="12" cy="12" r="9" />',
      '        <rect x="4" y="4" width="16" height="16" rx="2" ry="2" opacity="0.5" />',
      '        <ellipse cx="12" cy="12" rx="4" ry="2" />',
      '        <line x1="2" y1="2" x2="22" y2="22" />',
      '        <polyline points="2,12 12,2 22,12" />',
      '        <polygon points="12,2 22,22 2,22" fill="#ff0000" fill-rule="evenodd" fill-opacity="0.8" />',
      '        <path d="M2 12a1 1 0 012 2" />',
      "      </g>",
      "    </svg>",
      "  </div>;",
      "}",
      "",
    ].join("\n"),
  });

  const errors = [
    ...result.diagnostics.filter(d => d.level === "error"),
    ...checkTarget(compose, input),
    ...checkTarget(dom, input),
  ];
  assert.deepEqual(errors, []);

  const usage = collectUsage(input);
  assert.ok(usage.capabilities.has("Svg" as never), "usage records Svg");

  const composeOut = compose.emit(input);
  const kt = String([...composeOut.entries()].find(([k]) => k.endsWith("Screen_Icons.kt"))?.[1] ?? "");
  assert.match(kt, /KilnSvgIcon\(/, "SVG icon is hoisted as KilnSvgIcon");
  assert.match(kt, /KilnSvg\(/, "Compose emits KilnSvg");

  const domOut = dom.emit(input);
  const tsx = String([...domOut.entries()].find(([k]) => k.endsWith("Icons.tsx"))?.[1] ?? "");
  assert.match(tsx, /<svg data-kiln-ui=""/);
  assert.match(tsx, /<path d="M5 3l14 9-14 9z"/);
});

test("<svg> uses Group layer only when opacity covers more than one paint", context => {
  const { result, input } = setup(context, {
    "Op.module.css": ".row { display: flex; }\n.icon { width: 24px; height: 24px; }\n",
    "Op.tsx": [
      'import s from "./Op.module.css";',
      "export function Op() {",
      "  return <div class={s.row}>",
      '    <svg class={s.icon} viewBox="0 0 24 24" aria-hidden="true">',
      '      <g opacity="0.5"><circle cx="10" cy="12" r="6" fill="#ff0000" /><rect x="10" y="6" width="10" height="12" fill="#ff0000" /></g>',
      "    </svg>",
      '    <svg class={s.icon} viewBox="0 0 24 24" aria-hidden="true">',
      '      <g opacity="0.5"><circle cx="12" cy="12" r="6" fill="#00ff00" /></g>',
      "    </svg>",
      "  </div>;",
      "}",
      "",
    ].join("\n"),
  });
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
  const composeOut = compose.emit(input);
  const kt = String([...composeOut.entries()].find(([k]) => k.endsWith("Screen_Op.kt"))?.[1] ?? "");
  assert.equal((kt.match(/KilnSvgShape\.Group\(/g) ?? []).length, 1, "Group emitted only for multi-paint opacity group, not single paint");
});

test("<svg> rejects missing viewBox, missing a11y, dynamic attributes, unsupported tags, transform, and missing CSS size", context => {
  const cases: { name: string; css?: string; tsx: string; code: string }[] = [
    {
      name: "missing viewBox",
      tsx: 'import s from "./A.module.css"; export function A() { return <div class={s.r}><svg class={s.i} aria-hidden="true"><path d="M0 0L1 1" /></svg></div>; }\n',
      code: "K127",
    },
    {
      name: "missing a11y",
      tsx: 'import s from "./A.module.css"; export function A() { return <div class={s.r}><svg class={s.i} viewBox="0 0 24 24"><path d="M0 0L1 1" /></svg></div>; }\n',
      code: "K127",
    },
    {
      name: "dynamic attribute expression",
      tsx: 'import s from "./A.module.css"; export function A(props: { d: string }) { return <div class={s.r}><svg class={s.i} viewBox="0 0 24 24" aria-hidden="true"><path d={props.d} /></svg></div>; }\n',
      code: "K127",
    },
    {
      name: "unsupported child tag defs",
      tsx: 'import s from "./A.module.css"; export function A() { return <div class={s.r}><svg class={s.i} viewBox="0 0 24 24" aria-hidden="true"><defs /></svg></div>; }\n',
      code: "K127",
    },
    {
      name: "unsupported transform",
      tsx: 'import s from "./A.module.css"; export function A() { return <div class={s.r}><svg class={s.i} viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(45)"><path d="M0 0L1 1" /></g></svg></div>; }\n',
      code: "K127",
    },
    {
      name: "missing CSS size",
      css: ".r { display: flex; }\n.i { color: #fff; }\n",
      tsx: 'import s from "./A.module.css"; export function A() { return <div class={s.r}><svg class={s.i} viewBox="0 0 24 24" aria-hidden="true"><path d="M0 0L1 1" /></svg></div>; }\n',
      code: "KCSS0027",
    },
  ];
  for (const item of cases) {
    const { result, input } = setup(context, {
      "A.module.css": item.css ?? ".r { display: flex; }\n.i { width: 24px; height: 24px; }\n",
      "A.tsx": item.tsx,
    });
    const errors = [
      ...result.diagnostics.filter(d => d.level === "error"),
      ...checkTarget(compose, input),
      ...checkTarget(dom, input),
    ];
    assert.ok(errors.some(d => d.code === item.code), `${item.name}: expected ${item.code}, got ${JSON.stringify(errors)}`);
  }
});
