import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const bin = fileURLToPath(new URL("../bin/kiln.mjs", import.meta.url));

function project(context: TestContext, lines: string[]) {
  const root = mkdtempSync(join(tmpdir(), "kiln-platform-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  writeFileSync(join(root, "src/screens/Home.tsx"), lines.join("\n"));
  return { root, config: join(root, "kiln.config.json"), out: join(root, "out") };
}

const screen = (body: string) => [
  'import { Box, usePlatform } from "@plasma-media/kiln";',
  "export function Home() {",
  "  const p = usePlatform();",
  `  return ${body};`,
  "}",
];

test("every target's platforms are names of Platform; a typo is a type error", context => {
  const { config } = project(context, screen('<Box id={p === "android" || p === "web" || p === "tizen" || p === "webos" ? "a" : "b"} />'));
  assert.deepEqual(check({ config }).diagnostics, []);
  const typo = project(context, screen('<Box id={usePlatform() === "androd" ? "a" : "b"} />'));
  const found = check({ config: typo.config }).diagnostics.filter(d => d.level === "error");
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0].message, /TS2367.*androd/s);
});

test("an unknown platform of a target is an error which lists the known ones", context => {
  const { config, out } = project(context, screen("<Box />"));
  assert.throws(() => build({ config, target: "dom", platform: "android", out }),
    /Unknown platform "android" for target dom; expected one of: web, tizen, webos\./);
  assert.throws(() => build({ config, target: "compose", platform: "web", out }), /expected one of: android\./);
  const cli = spawnSync(process.execPath, [bin, "build", "--config", config, "--target", "dom", "--platform", "ios", "--out", out], { encoding: "utf8" });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /Unknown platform "ios" for target dom; expected one of: web, tizen, webos\./);
  execFileSync(process.execPath, [bin, "build", "--config", config, "--target", "dom", "--platform", "tizen", "--out", out]);
  assert.match(readFileSync(join(out, "manifest.json"), "utf8"), /"dom"/);
});

test("a function which reads usePlatform is a custom hook, so it is not called from markup (KILN-32)", context => {
  const { config } = project(context, [
    'import { Box, usePlatform } from "@plasma-media/kiln";',
    "function read() { return usePlatform(); }",
    "export function Home() { return <Box id={read()} />; }",
  ]);
  const errors = check({ config }).diagnostics.filter(d => d.level === "error");
  assert.deepEqual(errors.map(d => [d.code, d.line]), [["KLOG0026", 3]], JSON.stringify(errors));
});
