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

test("KILN-19b: console, Date.now и structuredClone в .tsx — на обеих целях", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-19b-clock-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(build({ config, target: "dom", out: join(root, "dom") }).diagnostics, []);
  const web = readFileSync(join(root, "dom/dom/ui/screens/Main.tsx"), "utf8");
  // `Date.now()` читает часы Kiln, которые подменяет тест.
  assert.match(web, /import \{ now as __kilnDateNow \} from "@plasma-media\/kiln-runtime-web";/);
  assert.equal(web.match(/__kilnDateNow\(\)/g)?.length, 2);
  assert.doesNotMatch(web, /Date\.now/);
});
