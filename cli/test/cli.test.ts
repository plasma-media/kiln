import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import test, { type TestContext } from "node:test";

const fixture = resolve(import.meta.dirname, "../../fixtures/basic");
const bin = resolve(import.meta.dirname, "../bin/kiln.mjs");

function setup(context: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "kiln-test-"));
  context.after(() => rmSync(directory, { force: true, recursive: true }));
  const inputs = join(directory, "inputs");
  cpSync(fixture, inputs, { recursive: true });
  const out = join(directory, "out");
  const compile = (target = "compose") => spawnSync(process.execPath, [
    bin, "build", "--target", target, "--config", join(inputs, "kiln.config.json"), "--out", out,
  ], { encoding: "utf8" });
  return { inputs, out, compile };
}

function contents(directory: string) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .sort()
    .map(file => [relative(directory, file), readFileSync(file)]);
}

test("a write failure during staging leaves every previous file intact", context => {
  const { out, compile } = setup(context);
  const first = compile();
  assert.equal(first.status, 0, first.stderr);
  writeFileSync(join(out, "index.tsx"), "user file");
  const before = contents(out);
  const second = compile("dom");
  assert.equal(second.status, 1);
  assert.match(second.stderr, /EEXIST/);
  assert.deepEqual(contents(out), before);
  assert.deepEqual(readdirSync(resolve(out, "..")).sort(), ["inputs", "out"]);
});

test("deleting a source removes its outputs and keeps unrelated files", context => {
  const { inputs, out, compile } = setup(context);
  const first = compile();
  assert.equal(first.status, 0, first.stderr);
  const manifest = join(out, "manifest.json");
  const oldScreen = JSON.parse(readFileSync(manifest, "utf8")).outputs.find((path: string) => path.endsWith("/Screen_Home.kt"));
  assert.ok(existsSync(join(out, oldScreen)));
  writeFileSync(join(out, "note.txt"), "user file");
  rmSync(join(inputs, "src/screens"), { recursive: true });
  const second = compile();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(existsSync(join(out, oldScreen)), false);
  // The file of types only is still imported by the route, so its declarations stay.
  assert.deepEqual(JSON.parse(readFileSync(manifest, "utf8")).outputs, ["compose/contracts/Translations.kt",
    "compose/kiln/generated/logic/m_model/m_options/OptionsLogic.kt", "compose/kiln/generated/logic/m_model/m_options/OptionsLogic.kt.map.json",
    "ir.json", "logic-ir.json", "manifest.json", "translations.map.json"]);
  assert.equal(readFileSync(join(out, "note.txt"), "utf8"), "user file");

  rmSync(join(inputs, "src/model"), { recursive: true });
  rmSync(join(inputs, "src/routes"), { recursive: true });
  const empty = compile();
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "ir.json"), "utf8")).modules, []);
});

test("the same input yields byte-identical IR and manifests across builds", context => {
  const { out, compile } = setup(context);
  const first = compile("dom");
  assert.equal(first.status, 0, first.stderr);
  const before = contents(out);
  const second = compile("dom");
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(contents(out), before);
  const originalOut = join(out, "..", "original");
  const original = spawnSync(process.execPath, [
    bin, "build", "--target", "dom", "--config", join(fixture, "kiln.config.json"), "--out", originalOut,
  ], { encoding: "utf8" });
  assert.equal(original.status, 0, original.stderr);
  assert.deepEqual(contents(originalOut), before);
});

test("CSS and theme are build inputs and DOM output maps back to authored CSS", context => {
  const { out, inputs, compile } = setup(context);
  const first = compile("dom");
  assert.equal(first.status, 0, first.stderr);
  const before = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(before.cssIr, "css-ir.json");
  assert.ok(before.inputs["theme.json"]);
  assert.ok(before.inputs["src/screens/Home.module.css"]);
  assert.ok(before.compilerInputs["spec/css/catalog.json"]);
  assert.match(readFileSync(join(out, "index.tsx"), "utf8"), /import "\.\/styles.css"/);
  const sheet = JSON.parse(readFileSync(join(out, before.cssIr), "utf8"));
  const home = sheet.modules.find((module: { file: string }) => module.file === "screens/Home.module.css");
  const root = home.classes.root;
  assert.equal(home.rules[0].declarations.width.css, "112px");
  assert.match(readFileSync(join(out, "styles.css"), "utf8"), new RegExp(`\\.${root} \\{`));
  const map = JSON.parse(readFileSync(join(out, "styles.css.map"), "utf8"));
  assert.deepEqual(map.sources, ["screens/Controls.module.css", "screens/Home.module.css", "screens/Label.module.css", "screens/Trace.module.css"]);
  assert.deepEqual(map.sourcesContent, map.sources.map((file: string) => readFileSync(join(inputs, "src", file), "utf8")));
  const [mappedDeclaration] = map.mappings.split(";").filter(Boolean);
  assert.equal(mappedDeclaration, "IAAS"); // indent 4, source 0 (Controls.module.css), original line 1, column 10
  const theme = join(inputs, "theme.json");
  writeFileSync(theme, readFileSync(theme, "utf8").replace("112px", "121px"));
  const second = compile("compose");
  assert.equal(second.status, 0, second.stderr);
  const after = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.notEqual(before.inputs["theme.json"], after.inputs["theme.json"]);
  assert.equal(existsSync(join(out, "styles.css")), false);
  assert.equal(JSON.parse(readFileSync(join(out, after.cssIr), "utf8")).modules.find((module: { file: string }) => module.file === "screens/Home.module.css").rules[0].declarations.width.css, "121px");
});

test("an unknown CSS class or invalid declaration fails the build at its source location", context => {
  const { inputs, out, compile } = setup(context);
  const tsx = join(inputs, "src/screens/Home.tsx");
  const source = readFileSync(tsx, "utf8");
  writeFileSync(tsx, source.replace("styles.expanded", "styles.typographicalError"));
  const column = source.split("\n")[4].indexOf("styles.expanded") + "styles.".length + 1;
  const first = compile("compose");
  assert.equal(first.status, 1);
  assert.match(first.stderr, new RegExp(`screens/Home.tsx:5:${column}: error KCSS0013`));
  assert.equal(existsSync(out), false);

  writeFileSync(tsx, source);
  writeFileSync(join(inputs, "src/screens/Home.module.css"), "/* 🐈 */\r\n.root { width: 12vw; }\r\n");
  const second = compile("dom");
  assert.equal(second.status, 1);
  assert.match(second.stderr, /screens\/Home.module.css:2:16: error KCSS0003/);
  assert.equal(existsSync(out), false);
});
