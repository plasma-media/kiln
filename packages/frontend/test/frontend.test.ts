import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import registry from "../../../spec/diagnostics.json" with { type: "json" };
import { analyze } from "../src/index.ts";

const fixtures = resolve(import.meta.dirname, "../../../fixtures");

test("resolves paths, re-exports and props through the checker", () => {
  const { ir, diagnostics, inputFiles } = analyze(resolve(fixtures, "basic/kiln.config.json"));
  assert.deepEqual(diagnostics, []);
  const home = ir.modules.find(module => module.file === "screens/Home.tsx")!;
  const barrel = ir.modules.find(module => module.file === "routes/types.ts")!;
  assert.deepEqual(home.imports, [{ specifier: "@model/types", file: "routes/types.ts" }]);
  assert.deepEqual(barrel.imports, [{ specifier: "../model/options", file: "model/options.ts" }]);
  assert.deepEqual(home.components[0].props, [
    { name: "count", type: "number | undefined", optional: true },
    { name: "label", type: "string", optional: false },
  ]);
  assert.deepEqual(home.cssModules, ["screens/Home.module.css"]);
  assert.ok(inputFiles.some(file => file.endsWith("/Home.module.css")));

  const [node] = home.components[0].roots;
  assert.equal(node.kind, "primitive");
  assert.equal(node.name, "Box");
  assert.equal(node.children[0].name, "Button");
  const source = readFileSync(resolve(fixtures, "basic/src/screens/Home.tsx"), "utf8");
  const attrStart = source.indexOf("class=");
  assert.equal(node.attributes[0].value, '"Ё😀"');
  assert.equal(node.attributes[1].span.start, attrStart);
  assert.equal(source.slice(attrStart, node.attributes[1].span.end),
    "class={[styles.root, { [styles.expanded]: Boolean(props.label) }]}");
  assert.deepEqual(node.attributes[1].cssClasses?.map(({ module, name, span }) =>
    [module, name, source.slice(span.start, span.end)]), [
    ["screens/Home.module.css", "root", "root"],
    ["screens/Home.module.css", "expanded", "expanded"],
  ]);
  assert.notEqual(attrStart, Buffer.byteLength(source.slice(0, attrStart)));
});

test("reports a registered error at a relative, one-based UTF-16 position", () => {
  const { diagnostics } = analyze(resolve(fixtures, "broken/kiln.config.json"));
  assert.equal(diagnostics.length, 1);
  const [diagnostic] = diagnostics;
  assert.equal(registry.diagnostics[diagnostic.code as keyof typeof registry.diagnostics].level, "error");
  assert.deepEqual(diagnostic, {
    code: "KFR0001", level: "error", file: "Broken.tsx", line: 1, column: 42,
    span: { file: "Broken.tsx", start: 41, end: 48 },
    message: "TS2322: Type 'number' is not assignable to type 'string'.",
  });
  const source = readFileSync(resolve(fixtures, "broken/src/Broken.tsx"), "utf8");
  assert.equal(diagnostic.column, source.indexOf("invalid") + 1);
  assert.notEqual(diagnostic.column, Array.from(source.slice(0, source.indexOf("invalid"))).length + 1);
});
