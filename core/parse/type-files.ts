import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Ядро знает только свои файлы типов; пути cli передаёт параметром в `analyze`.
 * Проверка «файл принадлежит Kiln» — точный список реальных путей (после симлинков),
 * а для проектов, где типы резолвятся из собственного `node_modules` (фикстуры,
 * TestKit-каталоги), — имя ближайшего `package.json` вверх от реального пути файла:
 * `@plasma-media/kiln` или `@plasma-media/kiln-core`. Подстрока пути больше не
 * используется: чужой `app/src/core/api/x.d.ts` под путь пакета не попадает
 * (KILN-18-5, KILN-18-R1 правка 3).
 */
export const apiTypeUrls = ["../api/index.d.ts", "../api/prelude.d.ts", "../api/css.d.ts", "../api/jsx-runtime.d.ts", "../package.json"].map(
  file => new URL(file, import.meta.url),
);

const KILN_PACKAGES = new Set(["@plasma-media/kiln", "@plasma-media/kiln-core"]);

const realpathCache = new Map<string, string | null>();
const packageCache = new Map<string, boolean>();

/** Имя ближайшего package.json вверх от реального пути: файл принадлежит пакету Kiln. */
function nearestPackageIsKiln(real: string): boolean {
  const cached = packageCache.get(real);
  if (cached !== undefined) return cached;
  let dir = dirname(real);
  let result = false;
  for (;;) {
    try {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: unknown };
      result = typeof manifest.name === "string" && KILN_PACKAGES.has(manifest.name);
      break;
    } catch {
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  packageCache.set(real, result);
  return result;
}

export function isKilnTypeFile(file: string, typeFiles: ReadonlySet<string>): boolean {
  let real = realpathCache.get(file);
  if (real === undefined) {
    try {
      real = realpathSync(file);
    } catch {
      real = null;
    }
    realpathCache.set(file, real);
  }
  return real !== null && (typeFiles.has(real) || nearestPackageIsKiln(real));
}