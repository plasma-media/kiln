import { readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { contains, relativePath } from "./config.ts";

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** Пакет — файл, реальный путь которого лежит внутри `node_modules`. */
export const isPackageFile = (file: string) => realPath(file).split(sep).includes("node_modules");

/** Символические ссылки внутри `sourceRoot`: реальная цель → путь ссылки. */
function links(root: string): [string, string][] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry): [string, string][] => {
    const path = resolve(root, entry.name);
    if (entry.name === "node_modules" || entry.name === ".git") return [];
    if (entry.isSymbolicLink()) return statSync(path, { throwIfNoEntry: false }) ? [[realPath(path), path]] : [];
    return entry.isDirectory() ? links(path) : [];
  });
}

/**
 * Один файл — один путь (KILN-31): под `sourceRoot` путь не меняется; файл, до которого ведёт
 * ссылка из `sourceRoot`, называется путём ссылки; остальное — реальным путём.
 */
export function canonicalPaths(sourceRoot: string): (file: string) => string {
  const realRoot = realPath(sourceRoot);
  // Длинная цель раньше: вложенная ссылка точнее объемлющей.
  const linked = links(sourceRoot).sort((a, b) => b[0].length - a[0].length || (a[1] < b[1] ? -1 : 1));
  const cache = new Map<string, string>();
  return file => {
    let result = cache.get(file);
    if (result !== undefined) return result;
    if (contains(sourceRoot, file)) result = file;
    else {
      const real = realPath(file);
      const link = linked.find(([target]) => contains(target, real));
      result = link ? resolve(link[1], relativePath(link[0], real))
        : resolve(sourceRoot, relativePath(realRoot, real));
    }
    cache.set(file, result);
    return result;
  };
}

/**
 * Псевдоним `paths` → существующий файл. TypeScript не разрешает через него `*.module.css`:
 * тип приходит из `declare module`, поэтому путь ищется здесь по тем же правилам.
 */
export function resolvePathAlias(
  options: { paths?: unknown; pathsBasePath?: unknown; configFilePath?: unknown }, specifier: string,
): string | undefined {
  const paths = options.paths as Record<string, string[]> | undefined;
  if (!paths) return;
  const base = String(options.pathsBasePath ?? dirname(String(options.configFilePath)));
  let best: { prefix: number; matched: string; targets: string[] } | undefined;
  for (const [pattern, targets] of Object.entries(paths)) {
    const star = pattern.indexOf("*");
    const prefix = star < 0 ? pattern : pattern.slice(0, star);
    const suffix = star < 0 ? "" : pattern.slice(star + 1);
    if (star < 0 ? specifier !== pattern
      : specifier.length < prefix.length + suffix.length || !specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
    // Как в TypeScript: точное имя, затем самый длинный префикс.
    const rank = star < 0 ? Infinity : prefix.length;
    if (!best || rank > best.prefix) {
      best = { prefix: rank, matched: star < 0 ? "" : specifier.slice(prefix.length, specifier.length - suffix.length), targets };
    }
  }
  return best?.targets.map(target => resolve(base, target.replace("*", best.matched)))
    .find(file => statSync(file, { throwIfNoEntry: false })?.isFile());
}
