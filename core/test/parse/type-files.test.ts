import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { apiTypeUrls, isKilnTypeFile } from "../../parse/type-files.ts";

const typeFiles = new Set(apiTypeUrls.map(url => resolve(fileURLToPath(url))));

test("свои файлы типов распознаются по точному списку", () => {
  assert.ok(isKilnTypeFile(fileURLToPath(apiTypeUrls[0]), typeFiles));
  assert.ok(apiTypeUrls.every(url => isKilnTypeFile(fileURLToPath(url), typeFiles)));
});

test("чужой файл с похожим путём не считается своим", () => {
  // Раньше проверка была подстрокой "/core/api/" — такой путь совпадал бы.
  assert.ok(!isKilnTypeFile(resolve("/proj/app/src/core/api/x.d.ts"), typeFiles));
  assert.ok(!isKilnTypeFile(resolve("/proj/cli/types.d.ts"), typeFiles));
});

test("файл пакета @plasma-media/kiln в node_modules распознаётся (фикстуры, TestKit)", context => {
  // Точный список — пути репозитория; в скопированных проектах типы лежат по
  // пути пакета. Чужой файл под этот путь не попадает.
  const root = mkdtempSync(resolve(tmpdir(), "kiln-pkg-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const pkgFile = join(root, "app", "node_modules", "@plasma-media", "kiln", "prelude.d.ts");
  mkdirSync(dirname(pkgFile), { recursive: true });
  writeFileSync(pkgFile, "export type P = 1;\n");
  const empty = new Set<string>();
  assert.ok(isKilnTypeFile(pkgFile, empty), "путь пакета распознаётся без точного списка");
  assert.ok(!isKilnTypeFile(join(root, "app", "src", "core", "api", "x.d.ts"), empty), "чужой путь не считается своим");
});

test("симлинк на свой файл типов распознаётся через realpath", () => {
  const dir = mkdtempSync(resolve(tmpdir(), "kiln-typefiles-"));
  try {
    const link = resolve(dir, "index.d.ts");
    symlinkSync(fileURLToPath(apiTypeUrls[0]), link);
    assert.ok(isKilnTypeFile(link, typeFiles));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});