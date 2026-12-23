import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { build } from "../src/index.ts";

// Компиляцию Kotlin этой фикстуры проверяет fixtures/android-app (generate-fixtures.mjs).
const config = resolve(import.meta.dirname, "../../fixtures/item19b/kiln.config.json");

test("KILN-19b: let без значения в .tsx — одно значение на обеих целях", async context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-19b-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(build({ config, target: "dom", out: root }).diagnostics, []);
  const code = stripTypeScriptTypes(readFileSync(join(root, "dom/ui/screens/Late.tsx"), "utf8"));
  const late = await import(`data:text/javascript,${encodeURIComponent(code)}`) as { lateState(): string };
  // На второй цели `undefined` и `null` — одно значение: String даёт "null".
  assert.equal(late.lateState(), "null,true,true,-1,false,null");
});
