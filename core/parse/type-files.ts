import { realpathSync } from "node:fs";

/**
 * Ядро знает только свои файлы типов; пути cli передаёт параметром в `analyze`.
 * Проверка «файл принадлежит Kiln» — сравнение реального пути (после симлинков)
 * с точным списком, а не подстрока пути.
 */
export const apiTypeUrls = ["../api/index.d.ts", "../api/prelude.d.ts", "../api/css.d.ts", "../package.json"].map(
  file => new URL(file, import.meta.url),
);

const realpathCache = new Map<string, string | null>();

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
  return real !== null && typeFiles.has(real);
}