import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { KILN_LOGIC_DTS } from "@plasma-media/kiln-core/logic";

const repoRoot = resolve(import.meta.dirname, "../..");

const bin = resolve(import.meta.dirname, "../bin/kiln.mjs");

function createProject(context: TestContext, logicSource: string, extraConfig: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "kiln-logic-cli-"));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "src");
  mkdirSync(src, { recursive: true });
  writeFileSync(
    join(dir, "kiln-logic.d.ts"),
    KILN_LOGIC_DTS + `\ndeclare namespace JSX { interface IntrinsicElements { div: { children?: unknown }; } }\n`,
    "utf8",
  );
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "es2022",
        module: "esnext",
        moduleResolution: "bundler",
        jsx: "preserve", jsxImportSource: "@plasma-media/kiln",
        paths: { "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "core/api/jsx-runtime.d.ts")] },
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        lib: ["es2022", "dom"],
      },
      include: ["kiln-logic.d.ts", "src/**/*.ts", "src/**/*.tsx"],
    }),
    "utf8",
  );
  writeFileSync(
    join(dir, "kiln.config.json"),
    JSON.stringify({ sourceRoot: "src", ...extraConfig }),
    "utf8",
  );
  writeFileSync(join(src, "calc.ts"), logicSource, "utf8");
  writeFileSync(join(src, "ui.d.ts"), 'declare function Box(props: { children?: number }): JSX.Element;');
  writeFileSync(
    join(src, "Screen.tsx"),
    `import { doubleVal } from "./calc";\nexport function Home() { const v = doubleVal(3); return <div>{v}</div>; }\n`,
    "utf8",
  );
  return dir;
}

test("CLI compiles imported logic modules to Kotlin and JS with source maps", context => {
  const dir = createProject(
    context,
    `export function doubleVal(x: number): number {\n  return x * 2;\n}\n`,
  );
  const composeOut = join(dir, "out-compose");
  const domOut = join(dir, "out-dom");

  const r1 = spawnSync(
    process.execPath,
    [bin, "build", "--target", "compose", "--config", join(dir, "kiln.config.json"), "--out", composeOut],
    { encoding: "utf8" },
  );
  assert.equal(r1.status, 0, r1.stderr);
  assert.ok(existsSync(join(composeOut, "logic-ir.json")));
  assert.ok(existsSync(join(composeOut, "compose/kiln/generated/logic/m_calc/CalcLogic.kt")));
  assert.ok(existsSync(join(composeOut, "compose/kiln/generated/logic/m_calc/CalcLogic.kt.map.json")));

  const r2 = spawnSync(
    process.execPath,
    [bin, "build", "--target", "dom", "--config", join(dir, "kiln.config.json"), "--out", domOut],
    { encoding: "utf8" },
  );
  assert.equal(r2.status, 0, r2.stderr);
  assert.ok(existsSync(join(domOut, "logic-ir.json")));
  assert.ok(existsSync(join(domOut, "dom/logic/calc.mjs")));
  assert.ok(existsSync(join(domOut, "dom/logic/calc.mjs.map")));
  assert.match(readFileSync(join(domOut, "dom/logic/calc.mjs"), "utf8"), /export function doubleVal/);
});

test("CLI rejects forbidden constructs in imported logic module with file:line:col", context => {
  const dir = createProject(
    context,
    `export function doubleVal(x: number): number {\n  return Date.parse("2026-12-21") + x;\n}\n`,
  );
  const out = join(dir, "out");
  const res = spawnSync(
    process.execPath,
    [bin, "build", "--target", "compose", "--config", join(dir, "kiln.config.json"), "--out", out],
    { encoding: "utf8" },
  );
  assert.equal(res.status, 1);
  assert.match(res.stderr, /calc\.ts:2:10: error KLOG0013/);
  assert.equal(existsSync(out), false);
});

test("CLI emits portable data operations from a screen's logic module", context => {
  const dir = createProject(context, `
import { QueryClient, invoke } from "@plasma-media/kiln";
export function doubleVal(x: number): number { return x * 2; }
export async function run(url: string): Promise<string> {
  const client = new QueryClient();
  try {
    const result = await client.fetchQuery({
      queryKey: ["catalog", 1],
      queryFn: async () => {
        const response = await fetch(url);
        return await response.text();
      },
    });
    const saved = await invoke<string, string, string>("catalog.save", result);
    return saved.tag;
  } finally {
    client.close();
  }
}
`);
  for (const target of ["compose", "dom"]) {
    const out = join(dir, "out-" + target);
    const result = spawnSync(process.execPath,
      [bin, "build", "--target", target, "--config", join(dir, "kiln.config.json"), "--out", out],
      { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const generated = target === "compose"
      ? "compose/kiln/generated/logic/m_calc/CalcLogic.kt"
      : "dom/logic/calc.mjs";
    const code = readFileSync(join(out, generated), "utf8");
    for (const symbol of ["KilnQueryClient", "kilnFetch", "kilnInvoke"]) {
      assert.ok(code.includes(symbol), `${target}: missing ${symbol}`);
    }
  }
});
