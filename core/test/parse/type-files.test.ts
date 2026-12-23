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

test("копия пакета в node_modules распознаётся по имени ближайшего package.json", context => {
  // Точный список — пути репозитория; в скопированных проектах типы лежат по
  // пути пакета. Принадлежность определяется именем ближайшего package.json.
  const root = mkdtempSync(resolve(tmpdir(), "kiln-pkg-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const pkgDir = join(root, "app", "node_modules", "@plasma-media", "kiln");
  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: "@plasma-media/kiln" }));
  const pkgFile = join(pkgDir, "prelude.d.ts");
  writeFileSync(pkgFile, "export type P = 1;\n");
  const empty = new Set<string>();
  assert.ok(isKilnTypeFile(pkgFile, empty), "путь пакета распознаётся без точного списка");
  // Чужой файл: реальный путь вверх не имеет package.json с именем Kiln.
  const foreign = join(root, "app", "src", "core", "api", "x.d.ts");
  mkdirSync(dirname(foreign), { recursive: true });
  writeFileSync(foreign, "export type X = 1;\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "some-app" }));
  assert.ok(!isKilnTypeFile(foreign, empty), "чужой путь не считается своим");
});

test("симлинк node_modules/@plasma-media/kiln на внешний каталог распознаётся", context => {
  // Реальный путь — внешний каталог; ближайший package.json его собственный.
  const root = mkdtempSync(resolve(tmpdir(), "kiln-link-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const ext = join(root, "ext");
  mkdirSync(ext, { recursive: true });
  writeFileSync(join(ext, "package.json"), JSON.stringify({ name: "@plasma-media/kiln-core" }));
  writeFileSync(join(ext, "index.d.ts"), "export type P = 1;\n");
  const linkDir = join(root, "node_modules", "@plasma-media");
  mkdirSync(linkDir, { recursive: true });
  symlinkSync(ext, join(linkDir, "kiln"));
  assert.ok(isKilnTypeFile(join(linkDir, "kiln", "index.d.ts"), new Set<string>()),
    "установленный пакет распознаётся через симлинк");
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