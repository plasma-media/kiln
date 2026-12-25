// KILN-41 R2: destructuring assignment statements (array, tuple, object, defaults, rest, nested)
// to params, let vars, array/dict elements, with JS evaluation order; immutable record fields
// and expression-position destructuring assignment report Kiln diagnostics with hints (never invalid Kotlin).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-r2-"));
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
  const kt = () => readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => f.endsWith("MLogic.kt")).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-41 R2: destructuring assignment statements emit valid Kotlin (no mutableListOf(...) = ...)", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "m.ts": `
interface Obj { x: number; y?: number; label: string }
export function swap(a: number, b: number): number {
  [a, b] = [b, a];
  return a - b;
}
export function arrayAndTuple(): string {
  let a = 0;
  let b = 0;
  let rest: number[] = [];
  const src: number[] = [10];
  [a, b = 99] = src;
  [a, ...rest] = [1, 2, 3];
  const pair: [string, number] = ["ok", 7];
  let s = "";
  let n = 0;
  [s, n] = pair;
  const xs: number[] = [4, 5];
  [xs[0], xs[1]] = [xs[1], xs[0]];
  const d: Record<string, number> = { p: 1, q: 2 };
  [d["p"], d["q"]] = [d["q"], d["p"]];
  return s + String(a + b + n + rest.length + xs[0] + d["p"]);
}
export function objectAndNested(obj: Obj): string {
  let x = 0;
  let y = 0;
  let label = "";
  ({ x, y = 5, label } = obj);
  let renamed = 0;
  ({ x: renamed } = obj);
  return label + String(x + y + renamed);
}
export function run(): string {
  return String(swap(1, 2)) + "|" + arrayAndTuple() + "|" + objectAndNested({ x: 3, label: "hi" });
}
`,
    "Home.tsx": `import { run } from "./m";\nexport function Home() { return <div>{run()}</div>; }\n`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  assert.doesNotMatch(code, /mutableListOf<[^>]*>\([^)]*\)\s*=/, `invalid Kotlin LHS:\n${code}`);
  assert.match(code, /fun swap\(__p_a: Double, __p_b: Double\): Double \{\n    var a: Double = __p_a\n    var b: Double = __p_b/);
});

test("KILN-41 R2: destructuring assignment into immutable record field reports KLOG0015 with hint", context => {
  const { composeErrors, domErrors } = compile(context, {
    "m.ts": `
interface Rec { a: number; b: number }
export function bad(r: Rec): number {
  [r.a, r.b] = [2, 1];
  return r.a;
}
`,
    "Home.tsx": `import { bad } from "./m";\nexport function Home() { return <div>{String(bad({ a: 1, b: 2 }))}</div>; }\n`,
  });
  for (const errs of [composeErrors, domErrors]) {
    assert.ok(errs.some(d => d.code === "KLOG0015" && /Hint:/.test(d.message)), JSON.stringify(errs));
  }
});

test("KILN-41 R2: destructuring assignment as expression value reports KLOG0014 with hint", context => {
  const { composeErrors, domErrors } = compile(context, {
    "m.ts": `
export function bad(a: number, b: number): number {
  const r = ([a, b] = [b, a]);
  return r[0];
}
`,
    "Home.tsx": `import { bad } from "./m";\nexport function Home() { return <div>{String(bad(1, 2))}</div>; }\n`,
  });
  for (const errs of [composeErrors, domErrors]) {
    assert.ok(errs.some(d => d.code === "KLOG0014" && /Hint:/.test(d.message)), JSON.stringify(errs));
  }
});
