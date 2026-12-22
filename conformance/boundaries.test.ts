// KILN-16 §5: направление импортов между пакетами.
// core ↛ targets/cli/conformance; цель ↛ другая цель и cli; между пакетами — только по имени пакета.
// Plus: обход по пути (прямые ссылки на каталоги cli/bin, cli/src, conformance/ в исходниках core/targets).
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
    if (entry.name === "node_modules") continue;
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