// KILN-41/7: a type-only module that emits no Kotlin declarations (e.g. `export type Mode = "a" | "b"`)
// must not be imported by `.ts` or `.tsx` Kotlin outputs, otherwise incremental kotlinc fails with Unresolved reference.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

test("KILN-41/7: neither .ts nor .tsx emits imports of a type-only module with no Kotlin declarations", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-empty-"));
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
  writeFileSync(join(root, "src/types.ts"), `export type Mode = "a" | "b";\n`);
  writeFileSync(join(root, "src/helper.ts"), `import type { Mode } from "./types";\nexport function show(m: Mode): string { return m; }\n`);
  writeFileSync(join(root, "src/Home.tsx"), `import type { Mode } from "./types";\nimport { show } from "./helper";\nexport function Home() { const m: Mode = "a"; return <div>{show(m)}</div>; }\n`);
  const out = join(root, "out");
  const res = build({ config: join(root, "kiln.config.json"), target: "compose", out });
  assert.deepEqual(res.diagnostics.filter(d => d.level === "error"), []);
  const ktFiles = readdirSync(out, { recursive: true }).map(String).filter(f => f.endsWith(".kt"));
  assert.ok(!ktFiles.some(f => f.endsWith("TypesLogic.kt")), `empty TypesLogic.kt should not be emitted: ${ktFiles}`);
  for (const f of ktFiles) {
    const text = readFileSync(join(out, f), "utf8");
    assert.doesNotMatch(text, /import kiln\.generated\.logic\.m_types\b/, `stale import in ${f}:\n${text}`);
  }
});
