import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { lookupKotlinLocation, type KotlinSourceMap } from "@plasma-media/kiln-logic";
import { build } from "../src/index.ts";

const fixture = new URL("../../../fixtures/basic/", import.meta.url);
const dom = "dom/ui/screens/Home.tsx";
const compose = "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt";

function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-ui-tests-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const inputs = join(root, "inputs");
  cpSync(fixture, inputs, { recursive: true });
  return {
    source: join(inputs, "src/screens/Home.tsx"),
    config: join(inputs, "ui.kiln.config.json"),
    out: join(root, "out"),
  };
}

for (const eol of ["\n", "\r\n"]) test(`UI maps authored UTF-16 spans with ${eol.length === 1 ? "LF" : "CRLF"}`, context => {
  const { source, config, out } = prepare(context);
  const original = readFileSync(source, "utf8").replaceAll("\n", eol);
  writeFileSync(source, original);
  const sourceLine = original.split(eol).findIndex(line => line.includes("Ё😀"));
  const line = original.split(eol)[sourceLine];
  const authored = [...line.matchAll(/props\.label/g)].map(match => match.index);
  assert.equal(authored.length, 3);
  for (const target of ["compose", "dom"] as const) {
    const result = build({ config, target, out });
    assert.deepEqual(result.diagnostics, []);
    const file = target === "dom" ? dom : compose;
    const generated = readFileSync(join(out, file), "utf8");
    if (target === "compose") {
      const map = JSON.parse(readFileSync(join(out, file + ".map.json"), "utf8")) as KotlinSourceMap;
      const matches = generated.split("\n").flatMap((code, row) => {
        const col = code.indexOf("__kiln_prop_label()");
        return col < 0 ? [] : [lookupKotlinLocation(map, row + 1, col + 1)];
      });
      assert.equal(matches.length, 3);
      assert.deepEqual(matches.map(location => [location?.file, location?.line, location?.column])
        .sort((a, b) => Number(a[2]) - Number(b[2])),
      authored.map(column => ["screens/Home.tsx", sourceLine + 1, column + 1]));
      assert.equal(lookupKotlinLocation(map, 1, 1), undefined);
    } else {
      const v3 = JSON.parse(readFileSync(join(out, file + ".map"), "utf8"));
      assert.deepEqual(v3.sourcesContent, [original]);
      const map = new SourceMap({ ...v3, sourceRoot: "" });
      const generatedLines = generated.split("\n");
      const row = generatedLines.findIndex(line => line.includes("Ё😀"));
      const positions = [...generatedLines[row].matchAll(/props\.label/g)].map(match => match.index);
      assert.deepEqual(positions.map(column => {
        const mapped = map.findEntry(row, column);
        assert.ok("originalSource" in mapped);
        return [mapped.originalSource, mapped.originalLine, mapped.originalColumn];
      }), authored.map(column => ["screens/Home.tsx", sourceLine, column]));
    }
  }
});

test("diagnoses dialect boundaries and duplicate static keys at authored positions", context => {
  const { source, config, out } = prepare(context);
  const text = [
    'import { Box, For } from "@plasma-media/kiln-primitives";',
    'import { Label } from "./Label";',
    'export function Bad() {',
    '  const Dynamic = Box;',
    '  Label({ label: "" });',
    '  return <><Dynamic /><Box missing /><For each={[1, 1]} keyed={item => item}>{item => <Box title={String(item())} />}</For></>;',
    '}',
  ].join("\n");
  writeFileSync(source, text);
  const { diagnostics, manifest } = build({ config, target: "compose", out });
  assert.equal(manifest, undefined);
  const k = diagnostics.filter(diagnostic => /^K\d{3}$/.test(diagnostic.code));
  assert.deepEqual(k.map(diagnostic => diagnostic.code).sort(), ["K126", "K127", "K128", "K201"]);
  assert.deepEqual(k.map(diagnostic => text.slice(diagnostic.span!.start, diagnostic.span!.end).split(" ")[0]).sort(),
    ["<For", "Dynamic", "Label", "missing"]);
});

test("UI golden Kotlin and Oxc/Solid JavaScript compile from the same fixture", async context => {
  const { transform } = await import("@solidjs/compiler");
  const { stripTypeScriptTypes } = await import("node:module");
  const { config, out } = prepare(context);
  const goldenDir = new URL("golden/ui/", import.meta.url);
  for (const target of ["compose", "dom"] as const) {
    const { manifest, diagnostics } = build({ config, target, out });
    assert.deepEqual(diagnostics, []);
    const paths = manifest!.outputs.filter(file => target === "compose"
      ? file.startsWith("compose/m_screens/") && file.endsWith(".kt")
      : file.startsWith("dom/") && file.endsWith(".tsx"));
    assert.equal(paths.length, target === "compose" ? 4 : 5);
    for (const path of paths) {
      const source = readFileSync(join(out, path), "utf8");
      const file = path.split("/").at(-1)!;
      const code = (target === "dom"
        ? stripTypeScriptTypes(transform(source.replace(/\/\/# sourceMappingURL=.*\n$/, ""), {
          filename: path, generate: "dom", dev: false,
        }).code) : source).replace(/[ \t]+$/gm, "");
      const golden = new URL(file.replace(/\.tsx$/, ".mjs"), goldenDir);
      if (process.env.KILN_UPDATE_UI_GOLDENS === "1") writeFileSync(golden, code);
      else assert.equal(code, readFileSync(golden, "utf8"), file);
    }
  }
});
