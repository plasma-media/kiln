// KILN-41/10b: reassigning function parameters (regular, destructured, rest, arrow, inline callback,
// for...of, catch (e), and closure-captured) must emit mutable `var` in Kotlin and `let` in JS.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-reassign-"));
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
  const js = () => readdirSync(join(out, "dom"), { recursive: true }).map(String)
    .filter(f => f.endsWith("m.mjs")).map(f => readFileSync(join(out, "dom", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
    js,
  };
}

test("KILN-41/10b: reassigned params (regular, destructured, rest, arrow, for-of, catch, closure) emit var in Kotlin and let in JS", context => {
  const { composeErrors, domErrors, kt, js } = compile(context, {
    "m.ts": `
interface Box { a: number; b: string }
export function plain(v: string | null): string {
  v = v ?? "def";
  return v;
}
export function destructured({ a, b }: Box, [x, y]: [number, number]): string {
  a += 1;
  x = x * 2;
  return String(a + x + y) + b;
}
export function withRest(...xs: number[]): number {
  xs = [9];
  return xs[0];
}
export function withArrow(): string {
  const f = (n: number): number => { n += 10; return n; };
  const mapped = [1, 2].map((v, i) => { v += i; i += 1; return v + i; });
  return String(f(5)) + ":" + mapped.join(",");
}
export function withForOf(): string {
  const m = new Map<string, number>([["a", 1], ["b", 2]]);
  let out = "";
  for (let [k, v] of m) {
    k = k.toUpperCase();
    v += 10;
    out += k + String(v);
  }
  return out;
}
export function withCatch(): string {
  try {
    throw new Error("boom");
  } catch (e) {
    e = "caught";
    return String(e);
  }
}
export function withClosure(v: number): number {
  const bump = (): void => { v += 3; };
  bump();
  bump();
  return v;
}
export function run(): string {
  return plain(null) + destructured({ a: 1, b: "q" }, [2, 3]) + String(withRest(1)) + withArrow() + withForOf() + withCatch() + String(withClosure(4));
}
`,
    "Home.tsx": `import { run } from "./m";\nexport function Home() { return <div>{run()}</div>; }\n`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const kotlin = kt();
  const web = js();
  // Plain param shadow var
  assert.match(kotlin, /fun plain\(__p_v: String\?\): String \{\n    var v: String\? = __p_v/);
  // Destructured params must be var in Kotlin and let in JS (never const!)
  assert.match(kotlin, /var a: Double =/);
  assert.match(kotlin, /var x: Double =/);
  assert.match(web, /let a =/);
  assert.match(web, /let x =/);
  // Rest param reassigned -> var
  assert.match(kotlin, /var xs: MutableList<Double> = __rest_xs\.toMutableList\(\)/);
  // Arrow param reassigned -> __p_n + var n
  assert.match(kotlin, /__p_n: Double -> var n: Double = __p_n;/);
  // Destructured for...of -> var k, var v
  assert.match(kotlin, /var k: String = __raw_k_/);
  assert.match(kotlin, /var v: Double = __raw_v_/);
  // catch (e) reassigned -> var e
  assert.match(kotlin, /var e: Any\? = if/);
  // Closure-captured param -> var v
  assert.match(kotlin, /fun withClosure\(__p_v: Double\): Double \{\n    var v: Double = __p_v/);
});
