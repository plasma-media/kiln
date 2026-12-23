// Compiles the screens of behaviour-screens.mjs with the real Kiln CLI for CompiledBehaviourTest.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { composeArguments, screens, writeBehaviourScreens } from "./behaviour-screens.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-behaviour-tests"));
const work = join(outDir, "project");
rmSync(outDir, { recursive: true, force: true });
writeBehaviourScreens(work);
const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, "out") });
if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) {
  console.error(JSON.stringify(result.diagnostics, null, 2));
  process.exit(1);
}
cpSync(join(work, "out/compose"), join(outDir, "compose"), { recursive: true });
rmSync(work, { recursive: true });
// `Screen_Row` and others could meet the screens of another test project.
const { readdirSync, readFileSync } = await import("node:fs");
for (const file of readdirSync(join(outDir, "compose"), { recursive: true })) {
  if (!file.endsWith(".kt")) continue;
  const path = join(outDir, "compose", file);
  writeFileSync(path, readFileSync(path, "utf8").replaceAll("kiln.generated.", "kiln.generated.behaviour."));
}

writeFileSync(join(outDir, "CompiledBehaviourScreens.kt"), [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal val compiledBehaviourScreens: Map<String, @Composable (state: BehaviourState) -> Unit> = mapOf(",
  ...Object.keys(screens).map(name => `    "${name}" to { state -> ` +
    `kiln.generated.behaviour.m_screens.m_${name}_2e_tsx.Screen_${name}(${composeArguments[name]}) },`),
  ")",
  "",
].join("\n"));
