import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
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