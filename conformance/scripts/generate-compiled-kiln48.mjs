// Compiles the screens of fixtures/kiln48 with the real Kiln CLI for CompiledKiln48Test.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { writeKiln48Project } from "./kiln48-project.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-kiln48-tests"));
const work = join(outDir, "project");
rmSync(outDir, { recursive: true, force: true });
writeKiln48Project(work);
const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, "out") });
if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) {
  console.error(JSON.stringify(result.diagnostics, null, 2));
  process.exit(1);
}
cpSync(join(work, "out/compose"), join(outDir, "compose"), { recursive: true });
if (existsSync(join(work, "out/assets"))) {
  cpSync(join(work, "out/assets"), join(outDir, "assets"), { recursive: true });
}
rmSync(work, { recursive: true });
// Its own packages: other test projects have screens and modules of the same names.
for (const name of readdirSync(join(outDir, "compose"), { recursive: true })) {
  if (!name.endsWith(".kt")) continue;
  const file = join(outDir, "compose", name);
  writeFileSync(file, readFileSync(file, "utf8").replaceAll("kiln.generated", "kiln.generated.kiln48"));
}
