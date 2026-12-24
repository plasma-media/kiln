// Compiles the screens of platform-screens.mjs with the real Kiln CLI for CompiledPlatformTest.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { writePlatformProject } from "./platform-screens.mjs";
import { pruneFiles } from "./prune-screens.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-platform-tests"));
const work = join(outDir, "project");
rmSync(outDir, { recursive: true, force: true });
function compile(out) {
  const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, out) });
  if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) {
    console.error(JSON.stringify(result.diagnostics, null, 2));
    process.exit(1);
  }
  // Two builds land in one source set, and hooks-tests sits next to it: each keeps its shape classes apart.
  const compose = join(work, out, "compose");
  for (const file of readdirSync(compose, { recursive: true }).filter(name => name.endsWith(".kt"))) {
    const code = readFileSync(join(compose, file), "utf8").replaceAll("kiln.generated.shapes", `kiln.generated.platform_${out}.shapes`);
    const to = join(outDir, "compose", file.replace("kiln/generated/shapes", `kiln/generated/platform_${out}/shapes`));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, code);
  }
}
writePlatformProject(work);
compile("out");
// KILN-30: a project with dead branches removed must still be valid Kotlin. Its own folder, its own packages.
rmSync(work, { recursive: true });
writePlatformProject(work, {}, Object.fromEntries(Object.entries(pruneFiles).map(([name, text]) => [`prune/${name}`, text])));
compile("pruned");
rmSync(work, { recursive: true });
