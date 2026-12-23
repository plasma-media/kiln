// Kotlin фикстур компилятора в одном модуле: пакеты у фикстур совпадают, поэтому у каждой свой корень.
// node generate-fixtures.mjs <выходной каталог>
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const FIXTURES = ["item5", "item19a-r2", "item19a-r3", "item19b"];

const root = resolve(import.meta.dirname, "../..");
const out = resolve(process.argv[2]);
rmSync(out, { recursive: true, force: true });
for (const fixture of FIXTURES) {
  const build = mkdtempSync(join(tmpdir(), "kiln-fixture-"));
  const result = spawnSync(process.execPath, [join(root, "cli/bin/kiln.mjs"), "build",
    "--config", join(root, "fixtures", fixture, "kiln.config.json"), "--target", "compose", "--out", build], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
  const id = `fx_${fixture.replaceAll("-", "_")}`;
  const files = readdirSync(build, { recursive: true }).filter(file => file.endsWith(".kt"));
  if (files.length === 0) throw new Error(`${fixture}: нет Kotlin в выводе`);
  mkdirSync(join(out, id), { recursive: true });
  files.forEach((file, index) => writeFileSync(join(out, id, `${index}_${file.split("/").pop()}`),
    readFileSync(join(build, file), "utf8").replace(/\bkiln\.generated\b/g, `kiln.generated.${id}`)));
  rmSync(build, { recursive: true, force: true });
}
