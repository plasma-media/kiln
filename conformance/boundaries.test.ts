// KILN-16 §5: направление импортов между пакетами.
// core ↛ targets/cli/conformance; цель ↛ другая цель и cli; между пакетами — только по имени пакета.
// Plus: обход по пути (прямые ссылки на каталоги cli/bin, cli/src, conformance/ в исходниках core/targets).
// KILN-18-8: ядро не знает путей cli; cli/src не печатает .tsx; зависимости package.json
// повторяют направление импортов; слова платформ запрещены в core/**/*.ts вне тестов.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

// Имя пакета (первые два сегмента @scope/name) → каталог-владелец.
const PKG_BY_NAME: Record<string, string> = {
  "@plasma-media/kiln-core": "core",
  "@plasma-media/kiln-target-compose": "targets/compose",
  "@plasma-media/kiln-target-web": "targets/web",
  "@plasma-media/kiln-vite-plugin": "targets/web/vite-plugin",
  "@plasma-media/kiln-runtime-web": "targets/web/runtime",
  "@plasma-media/kiln": "cli",
  "@plasma-media/kiln-layout-parity": "conformance",
};

// Корни сканирования; targets/web покрывает вложенные vite-plugin и runtime обходом.
const SCAN_ROOTS = ["core", "cli", "targets/compose", "targets/web"];

// Обход по пути: в исходниках core и targets (кроме папок test) запрещены прямые ссылки на эти каталоги.
const PATH_BYPASS = ["cli/bin", "cli/src", "conformance/"];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "build", ".gradle"].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(?:[cm]?ts|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Убрать шаблонные строки, блочные и строчные комментарии, чтобы не ловить импорты в фикстурах и примерах.
function strip(s: string): string {
  return s
    .replace(/`(?:[^`\\]|\\.)*`/gs, '""')
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

// Статические import/export на строках начала; динамические import("…") и import.meta.resolve("…") — где угодно.
const SPEC_RE = /^(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\sfrom\s+)?["']([^"']+)["']/gm;
const DYNAMIC_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const META_RESOLVE_RE = /\bimport\.meta\.resolve\s*\(\s*["']([^"']+)["']\s*\)/g;

// Направление по спецификатору для файла, живущего в пакете pkg.
function checkSpec(spec: string, file: string, pkg: string, violations: string[]) {
  const relFile = relative(repoRoot, file);
  const pkgName = spec.split("/").slice(0, 2).join("/");
  const target = PKG_BY_NAME[pkgName];
  if (target) {
    if (pkg === "core" && target !== "core") {
      violations.push(`${relFile}: core → ${spec} (${target})`);
    }
    if (pkg.startsWith("targets/") && target.startsWith("targets/") &&
        target.split("/")[1] !== pkg.split("/")[1]) {
      violations.push(`${relFile}: ${pkg} → ${spec} (${target}), другая цель`);
    }
    if (pkg.startsWith("targets/") && target === "cli") {
      violations.push(`${relFile}: ${pkg} → ${spec} (cli)`);
    }
  }
  // Между пакетами — только по имени пакета; относительный импорт в другой пакет запрещён.
  // spec/ и прочие не-пакетные каталоги (данные) не считаем пакетами.
  if (spec.startsWith(".")) {
    const resolved = normalize(join(dirname(file), spec));
    const top = relative(repoRoot, resolved).split("/")[0];
    const fileTop = pkg.split("/")[0];
    if (["core", "targets", "cli", "conformance"].includes(top) && top !== fileTop) {
      violations.push(`${relFile}: относительный импорт ${spec} выходит из пакета ${fileTop} в ${top}`);
    }
  }
}

test("импорты не нарушают направление core ↛ targets/cli/conformance, цель ↛ другая цель и cli", () => {
  const violations: string[] = [];
  for (const root of SCAN_ROOTS) {
    const pkg = root;
    for (const file of walk(join(repoRoot, root))) {
      const stripped = strip(readFileSync(file, "utf8"));
      for (const re of [SPEC_RE, DYNAMIC_RE, META_RESOLVE_RE]) {
        for (const match of stripped.matchAll(re)) checkSpec(match[1], file, pkg, violations);
      }
    }
  }
  assert.deepEqual(violations, [], `нарушены границы пакетов:\n${violations.join("\n")}`);
});

test("обход по пути: в исходниках core и targets (кроме папок test) нет ссылок на cli/bin, cli/src, conformance/", () => {
  const violations: string[] = [];
  for (const root of ["core", "targets"]) {
    for (const file of walk(join(repoRoot, root))) {
      if (relative(repoRoot, file).split("/").includes("test")) continue;
      const stripped = strip(readFileSync(file, "utf8"));
      const relFile = relative(repoRoot, file);
      for (const pattern of PATH_BYPASS) {
        if (stripped.includes(pattern)) violations.push(`${relFile}: обход по пути «${pattern}»`);
      }
    }
  }
  assert.deepEqual(violations, [], `обход по пути:\n${violations.join("\n")}`);
});

// KILN-18-8: ядро знает только свои пути; пути cli передаёт параметром (KILN-18-5).
const CORE_CLI_PATH_RES = [
  /(?:^|["'`])(?:\.\.\/)+cli\//, // строковый путь к каталогу cli/
  /new URL\([^)]*cli\//,         // URL-конструктор на файл cli/
];

function coreCliPathViolations(relFile: string, content: string): string[] {
  return CORE_CLI_PATH_RES.flatMap((re, index) => re.test(content) ? [`${relFile}: путь к cli/ (шаблон ${index + 1})`] : []);
}

// KILN-18-2: cli/src не печатает код цели — строки .tsx там запрещены.
function cliTsxViolations(relFile: string, content: string): string[] {
  return /\.tsx/.test(content) ? [`${relFile}: строка .tsx в cli`] : [];
}

// KILN-18-5: слова платформ в ядре (комментарии тоже считаются — текст без имён платформ).
const CORE_FORBIDDEN_WORDS = ["kotlin", "compose", "androidx", "gradle"];

function coreWordViolations(relFile: string, content: string): string[] {
  return CORE_FORBIDDEN_WORDS.filter(word => new RegExp(word, "i").test(content))
    .map(word => `${relFile}: слово «${word}» в ядре`);
}

// Направление зависимостей package.json повторяет направление импортов.
function dependencyViolations(relFile: string, pkg: string, deps: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const spec of Object.keys(deps)) {
    const owner = PKG_BY_NAME[spec.split("/").slice(0, 2).join("/")];
    if (!owner) continue;
    if (pkg === "core" && owner !== "core") out.push(`${relFile}: ${pkg} → зависимость ${spec} (${owner})`);
    if (pkg.startsWith("targets/") && owner.startsWith("targets/") && owner.split("/")[1] !== pkg.split("/")[1]) {
      out.push(`${relFile}: ${pkg} → зависимость ${spec} (${owner}), другая цель`);
    }
    if (pkg.startsWith("targets/") && owner === "cli") out.push(`${relFile}: ${pkg} → зависимость ${spec} (cli)`);
  }
  return out;
}

function packageJsons(root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(repoRoot, root), { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = join(repoRoot, root, entry.name);
    if (entry.isDirectory()) packageJsons(join(root, entry.name), out);
    else if (entry.name === "package.json") out.push(full);
  }
  return out;
}

test("ядро не содержит путей и URL на cli/", () => {
  const violations: string[] = [];
  for (const file of walk(join(repoRoot, "core"))) {
    if (relative(repoRoot, file).split("/").includes("test")) continue;
    violations.push(...coreCliPathViolations(relative(repoRoot, file), readFileSync(file, "utf8")));
  }
  assert.deepEqual(violations, [], `пути к cli в ядре:\n${violations.join("\n")}`);
});

test("cli не содержит строк .tsx", () => {
  const violations: string[] = [];
  for (const file of [...walk(join(repoRoot, "cli"))]) {
    if (relative(repoRoot, file).split("/").includes("test")) continue;
    violations.push(...cliTsxViolations(relative(repoRoot, file), readFileSync(file, "utf8")));
  }
  assert.deepEqual(violations, [], `строки .tsx в cli:\n${violations.join("\n")}`);
});

test("в core/**/*.ts вне тестов нет слов kotlin, compose, androidx, gradle", () => {
  const violations: string[] = [];
  for (const file of walk(join(repoRoot, "core"))) {
    if (relative(repoRoot, file).split("/").includes("test")) continue;
    violations.push(...coreWordViolations(relative(repoRoot, file), readFileSync(file, "utf8")));
  }
  assert.deepEqual(violations, [], `слова платформ в ядре:\n${violations.join("\n")}`);
});

test("зависимости package.json не нарушают направление пакетов", () => {
  const violations: string[] = [];
  for (const root of ["core", "cli", "targets"]) {
    for (const file of packageJsons(root)) {
      if (file.includes("/build/")) continue;
      const pkg = relative(repoRoot, dirname(file));
      const deps = (JSON.parse(readFileSync(file, "utf8")) as { dependencies?: Record<string, unknown> }).dependencies ?? {};
      violations.push(...dependencyViolations(relative(repoRoot, file), pkg, deps));
    }
  }
  assert.deepEqual(violations, [], `зависимости:\n${violations.join("\n")}`);
});

test("мутация: каждый новый вид границы ловится, чистые случаи не ложны", () => {
  assert.ok(coreCliPathViolations("core/x.ts", 'const u = new URL("../../cli/package.json", import.meta.url);').length > 0);
  assert.ok(coreCliPathViolations("core/x.ts", 'import x from "../../cli/src/index.ts";').length > 0);
  assert.ok(cliTsxViolations("cli/src/x.ts", 'outputs.set("index.tsx", s);').length > 0);
  assert.ok(coreWordViolations("core/x.ts", 'const s = "compose";').length > 0);
  assert.ok(coreWordViolations("core/x.ts", "// Gradle-задача").length > 0);
  assert.ok(dependencyViolations("core/package.json", "core", { "@plasma-media/kiln": "workspace:*" }).length > 0);
  assert.ok(dependencyViolations("targets/compose/package.json", "targets/compose", { "@plasma-media/kiln": "workspace:*" }).length > 0);
  assert.ok(dependencyViolations("targets/compose/package.json", "targets/compose", { "@plasma-media/kiln-target-web": "workspace:*" }).length > 0);
  assert.deepEqual(coreCliPathViolations("core/x.ts", 'const u = new URL("../api/index.d.ts", import.meta.url);'), []);
  assert.deepEqual(cliTsxViolations("cli/src/x.ts", "export const x = 1;"), []);
  assert.deepEqual(coreWordViolations("core/x.ts", "export const x = 1;"), []);
  assert.deepEqual(dependencyViolations("cli/package.json", "cli",
    { "@plasma-media/kiln-core": "workspace:*", "@plasma-media/kiln-target-compose": "workspace:*" }), []);
});
