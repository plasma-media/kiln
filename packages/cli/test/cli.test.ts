import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";

const fixture = resolve(import.meta.dirname, "../../../fixtures/basic");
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
    .map(file => [file, readFileSync(file)]);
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
  const oldScreen = JSON.parse(readFileSync(manifest, "utf8")).outputs.find((path: string) => path.endsWith(".kt"));
  assert.ok(existsSync(join(out, oldScreen)));
  writeFileSync(join(out, "note.txt"), "user file");
  rmSync(join(inputs, "src/screens/Home.tsx"));
  const second = compile();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(existsSync(join(out, oldScreen)), false);
  assert.deepEqual(JSON.parse(readFileSync(manifest, "utf8")).outputs, ["ir.json", "manifest.json"]);
  assert.equal(readFileSync(join(out, "note.txt"), "utf8"), "user file");

  rmSync(join(inputs, "src/model"), { recursive: true });
  rmSync(join(inputs, "src/routes"), { recursive: true });
  rmSync(join(inputs, "src/primitives.d.ts"));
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
});
