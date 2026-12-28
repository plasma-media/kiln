// Kotlin фикстур компилятора в одном модуле: пакеты у фикстур совпадают, поэтому у каждой свой корень.
// node generate-fixtures.mjs <выходной каталог>
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build as kiln, formatDiagnostic } from "../../cli/src/index.ts";
import { writeKiln34Project } from "../../conformance/scripts/kiln34-project.mjs";
import { writeRouteProject } from "../kiln45/project.mjs";
import { documents } from "../../tools/docs.mjs";
import { examples, writeExample } from "../../tools/docs-examples.mjs";

export const FIXTURES = ["item5", "item19a-r2", "item19a-r3", "item19b", "item81"];

const root = resolve(import.meta.dirname, "../..");
const out = resolve(process.argv[2]);
rmSync(out, { recursive: true, force: true });
/** Kotlin of one built project under the package `kiln.generated.<id>`. */
function collect(id, build) {
  const files = readdirSync(build, { recursive: true }).filter(file => file.endsWith(".kt"));
  mkdirSync(join(out, id), { recursive: true });
  files.forEach((file, index) => writeFileSync(join(out, id, `${index}_${file.split("/").pop()}`),
    readFileSync(join(build, file), "utf8").replace(/\bkiln\.generated\b/g, `kiln.generated.${id}`)));
  return files.length;
}

function compile(id, config, build) {
  const result = kiln({ config, target: "compose", out: build });
  const errors = result.diagnostics.filter(item => item.level === "error");
  if (errors.length) throw new Error(`${id}:\n${errors.map(formatDiagnostic).join("\n")}`);
  return collect(id, build);
}

function temporary(run) {
  const directory = mkdtempSync(join(tmpdir(), "kiln-fixture-"));
  try { return run(directory); } finally { rmSync(directory, { recursive: true, force: true }); }
}

for (const fixture of FIXTURES) {
  const count = temporary(directory =>
    compile(`fx_${fixture.replaceAll("-", "_")}`, join(root, "fixtures", fixture, "kiln.config.json"), directory));
  if (count === 0) throw new Error(`${fixture}: нет Kotlin в выводе`);
}

// KILN-33: имена раньше объявления и код под `import type`.
temporary(directory => {
  cpSync(join(root, "fixtures/basic/node_modules"), join(directory, "node_modules"), { recursive: true });
  cpSync(join(root, "fixtures/kiln33"), directory, { recursive: true });
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src" }));
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({ extends: "@plasma-media/kiln/tsconfig", include: ["src"] }));
  compile("kiln33", join(directory, "kiln.config.json"), join(directory, "out"));
});

// KILN-45: screens which a route renders without arguments.
temporary(directory => {
  writeRouteProject(directory);
  compile("kiln45", join(directory, "kiln.config.json"), join(directory, "out"));
});

// KILN-34: screens as a person writes them from llms.txt.
temporary(directory => {
  writeKiln34Project(directory);
  cpSync(join(root, "fixtures/basic/node_modules"), join(directory, "node_modules"), { recursive: true });
  compile("kiln34", join(directory, "kiln.config.json"), join(directory, "out"));
});

// Screens which a model wrote from the documents alone (KILN-28): sources without a package.
for (const name of readdirSync(join(root, "fixtures/eval28"))) {
  temporary(directory => {
    cpSync(join(root, "fixtures/basic/node_modules"), join(directory, "node_modules"), { recursive: true });
    cpSync(join(root, "fixtures/eval28", name), directory, { recursive: true });
    writeFileSync(join(directory, "kiln.config.json"),
      JSON.stringify({ sourceRoot: "src", translations: { root: "strings", locales: ["en"] } }));
    writeFileSync(join(directory, "tsconfig.json"),
      JSON.stringify({ extends: "@plasma-media/kiln/tsconfig", include: ["src"] }));
    compile(`eval_${name}`, join(directory, "kiln.config.json"), join(directory, "out"));
  });
}

// Every positive example of the documents: what the documents show must compile as Kotlin.
for (const file of documents()) {
  for (const example of examples(readFileSync(join(root, file), "utf8"))) {
    if (example.main.meta.error) continue;
    const id = `doc_${file.replace(/^docs\/guide\/|\.(md|txt)$/g, "").replace(/\W+/g, "_")}_${example.main.line}`;
    temporary(directory => compile(id, writeExample(example, directory), join(directory, "out")));
  }
}
