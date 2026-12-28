// Compiles the screens of scripts/calc-project.mjs with the real Kiln CLI for CompiledCalcTest.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { writeCalcProject } from "./calc-project.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-calc-tests"));
const work = join(outDir, "project");
rmSync(outDir, { recursive: true, force: true });
const screens = writeCalcProject(work);
const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, "out") });
if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) {
  console.error(JSON.stringify(result.diagnostics, null, 2));
  process.exit(1);
}
cpSync(join(work, "out/compose"), join(outDir, "compose"), { recursive: true });
rmSync(work, { recursive: true });
// Its own packages: other test projects have screens and modules of the same names.
for (const name of readdirSync(join(outDir, "compose"), { recursive: true })) {
  if (!name.endsWith(".kt")) continue;
  const file = join(outDir, "compose", name);
  writeFileSync(file, readFileSync(file, "utf8").replaceAll("kiln.generated", "kiln.generated.calc"));
}
mkdirSync(join(outDir, "app/kiln/runtime"), { recursive: true });
writeFileSync(join(outDir, "app/kiln/runtime/CompiledCalcRegistry.kt"), [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal val compiledCalcScreens: Map<String, @Composable () -> Unit> = mapOf(",
  ...screens.map(name => `    "${name}" to { kiln.generated.calc.m_${name}_2e_tsx.Screen_${name}() },`),
  ")",
  "",
].join("\n"));
