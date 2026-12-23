import { realpathSync } from "node:fs";

/**
 * Ядро знает только свои файлы типов; пути cli передаёт параметром в `analyze`.
 * Проверка «файл принадлежит Kiln» — сравнение реального пути (после симлинков)
 * с точным списком, а не подстрока пути (KILN-18-5).
 *
 * Точный список не покрывает проекты, где типы `@plasma-media/kiln` резолвятся
 * из собственного `node_modules` (фикстуры, TestKit-каталоги): там файл лежит по
 * пути `<…>/node_modules/@plasma-media/kiln/…`, и это расположение пакета — единственное
 * общее правило, которое осталось от прежних разных подстрочных проверок. Чужой
 * `app/src/core/api/x.d.ts` под этот путь не попадает и в точный список не входит.
 */
export const apiTypeUrls = ["../api/index.d.ts", "../api/prelude.d.ts", "../api/css.d.ts", "../package.json"].map(
  file => new URL(file, import.meta.url),
);

const KILN_PACKAGE_MARKER = "/node_modules/@plasma-media/kiln/";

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
  return real !== null && (typeFiles.has(real) || real.includes(KILN_PACKAGE_MARKER));
}