// Compiles the screens of scroll-screens.mjs with the real Kiln CLI for CompiledScrollTest.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { aligns, growAligns, kinds, nestedScreens, screenName, writeScrollScreens } from "./scroll-screens.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-scroll-tests"));
const work = join(outDir, "project");
rmSync(outDir, { recursive: true, force: true });
writeScrollScreens(work);
const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, "out") });
if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) {
  console.error(JSON.stringify(result.diagnostics, null, 2));
  process.exit(1);
}
cpSync(join(work, "out/compose"), join(outDir, "compose"), { recursive: true });
rmSync(work, { recursive: true });

const call = (name, args) => `kiln.generated.m_screens.m_${name}_2e_tsx.Screen_${name}(${args})`;
writeFileSync(join(outDir, "CompiledScrollCases.kt"), [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal val compiledScrollScreens: Map<String, @Composable (items: MutableList<String>, long: String, pad: Boolean) -> Unit> = mapOf(",
  ...[...kinds.flatMap(kind => aligns.map(align => [kind, align])), ...growAligns.map(align => ["grow", align])]
    .map(([kind, align]) => `    "${kind}-${align}" to { items, long, pad -> ` +
      `${call(screenName(kind, align), "items = items, long = long, pad = pad")} },`),
  ")",
  "",
  "internal val compiledScrollNested: Map<String, @Composable (rows: MutableList<String>, items: MutableList<String>) -> Unit> = mapOf(",
  ...Object.keys(nestedScreens).map(name => `    "${name}" to { rows, items -> ${call(name, "rows = rows, items = items")} },`),
  ")",
  "",
].join("\n"));
