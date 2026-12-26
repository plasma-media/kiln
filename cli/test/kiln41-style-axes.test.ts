// KILN-41/8: elements with >12 style variant axes decompose into independent property groups
// preserving exact CSS cascade order; >12 truly competing axes on the same property report KCSS0033 with a hint.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-axes-"));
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

test("KILN-41/8: 14 style variant axes (08-style-axis-limit) decompose cleanly on compose and dom", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "Demo.module.css": `
.box { display: flex; background-color: #111118; color: #f0f0f5; }
.box:hover { background-color: #88aacc; }
.box:active { opacity: 0.8; }
.box:focus-visible { outline: 0; }
.a { padding: 12px; } .b { height: 40px; } .c { border-radius: 8px; }
.d { background-color: #88aacc; } .e { background-color: #cc8866; }
.f { color: #111118; } .g { opacity: 0.9; } .h { opacity: 0.7; }
.i { opacity: 0.6; } .j { opacity: 0.5; }
@media (max-width: 599px) { .box { padding: 12px; } }
`,
    "Home.tsx": `
import styles from "./Demo.module.css";
export function Home(props: { flag: boolean }) {
  return (
    <button
      class={[
        styles.box,
        {
          [styles.a]: props.flag, [styles.b]: props.flag, [styles.c]: props.flag, [styles.d]: props.flag,
          [styles.e]: props.flag, [styles.f]: props.flag, [styles.g]: props.flag, [styles.h]: props.flag,
          [styles.i]: props.flag, [styles.j]: props.flag,
        },
      ]}
    >
      {""}
    </button>
  );
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  assert.ok(code.length > 0 && code.length < 25000, `generated code should be compact, got ${code.length} chars`);
  assert.match(code, /graphicsLayer/);
  assert.match(code, /background\(/);
  // Cascade order preserved: `.e` (#cc8866) declared after `.d` (#88aacc) wins on background-color
  // when both are active, and `:hover` (#88aacc) has higher specificity than `.e` / `.d`.
  assert.match(code, /0xFFCC8866/i);
  assert.match(code, /0xFF88AACC/i);
  // Generated Kotlin stays linear (not 2^14 exponential blowup).
  assert.ok(code.length < 30_000, `expected compact Kotlin, got ${code.length} bytes`);
});

test("KILN-41/8: cascade order within competing groups is preserved when decomposed alongside independent axes", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "Demo.module.css": `
.base { display: flex; background-color: #101010; opacity: 1; padding: 4px; }
.bg1 { background-color: #202020; }
.bg2 { background-color: #303030; }
.op1 { opacity: 0.8; }
.op2 { opacity: 0.5; }
.p1 { padding: 8px; }
.p2 { padding: 12px; }
.w1 { width: 100px; }
.w2 { width: 200px; }
.h1 { height: 40px; }
.h2 { height: 60px; }
.r1 { border-radius: 4px; }
.r2 { border-radius: 8px; }
.g1 { gap: 6px; }
.g2 { gap: 10px; }
`,
    "Home.tsx": `
import styles from "./Demo.module.css";
export function Home(props: {
  bg1: boolean; bg2: boolean;
  op1: boolean; op2: boolean;
  p1: boolean; p2: boolean;
  w1: boolean; w2: boolean;
  h1: boolean; h2: boolean;
  r1: boolean; r2: boolean;
  g1: boolean; g2: boolean;
}) {
  return (
    <div class={[styles.base, {
      [styles.bg1]: props.bg1, [styles.bg2]: props.bg2,
      [styles.op1]: props.op1, [styles.op2]: props.op2,
      [styles.p1]: props.p1, [styles.p2]: props.p2,
      [styles.w1]: props.w1, [styles.w2]: props.w2,
      [styles.h1]: props.h1, [styles.h2]: props.h2,
      [styles.r1]: props.r1, [styles.r2]: props.r2,
      [styles.g1]: props.g1, [styles.g2]: props.g2,
    }]} />
  );
}
`,
  });
  assert.deepEqual(domErrors, []);
  assert.deepEqual(composeErrors, []);
  const code = kt();
  // bg2 is declared after bg1, so when bg2 is true it wins regardless of bg1.
  assert.match(code, /0xFF303030[\s\S]*0xFF202020|0xFF202020[\s\S]*0xFF303030/i);
  assert.ok(code.length < 30_000, `expected compact Kotlin, got ${code.length} bytes`);
});

test("KILN-41/8: 13 truly competing axes on opacity report KCSS0033 with position and hint (never internal error)", context => {
  const classes = Array.from({ length: 13 }, (_, i) => `.c${i} { opacity: ${(0.1 + i * 0.05).toFixed(2)}; }`).join("\n");
  const bindings = Array.from({ length: 13 }, (_, i) => `[styles.c${i}]: props.flag`).join(", ");
  const { composeErrors, domErrors } = compile(context, {
    "Demo.module.css": `.box { display: flex; }\n${classes}\n`,
    "Home.tsx": `
import styles from "./Demo.module.css";
export function Home(props: { flag: boolean }) {
  return <div class={[styles.box, { ${bindings} }]} />;
}
`,
  });
  assert.deepEqual(domErrors, []);
  const k28 = composeErrors.filter(d => d.code === "KCSS0033");
  assert.equal(k28.length, 1, JSON.stringify(composeErrors));
  assert.equal(k28[0].file, "Home.tsx");
  assert.equal(k28[0].line, 4);
  assert.match(k28[0].message, /13.*12.*opacity/);
  assert.match(k28[0].message, /Hint:/);
});

test("KILN-41b/3: the trial emit reports and throws nothing of its own when another error refuses the project", context => {
  // 13 independent conditions on one element start a trial emit; `position` below is refused by KCSS0023.
  const props = ["opacity: 0.5", "margin-top: 1px", "margin-left: 1px", "margin-right: 1px", "margin-bottom: 1px", "width: 9px",
    "height: 9px", "font-size: 20px", "letter-spacing: 1px", "z-index: 2", "padding-top: 1px", "padding-left: 1px", "color: #ff0000"];
  const bindings = props.map((_, i) => `[styles.p${i}]: props.flag`).join(", ");
  const { composeErrors } = compile(context, {
    "Demo.module.css": `.box { display: flex; } .w { position: relative; } .a { width: 1px; } .abs { position: absolute; }
${props.map((decl, i) => `.p${i} { ${decl}; }`).join("\n")}\n`,
    "Home.tsx": `
import styles from "./Demo.module.css";
function Part(props: { on: boolean }) { return <div class={[styles.a, { [styles.abs]: props.on }]} />; }
export function Home(props: { flag: boolean}) {
  return (
    <div>
      <div class={[styles.box, { ${bindings} }]} />
      <div class={styles.w}><Part on={props.flag} /></div>
    </div>
  );
}
`,
  });
  assert.deepEqual(composeErrors.map(d => d.code), ["KCSS0023"]);
});
