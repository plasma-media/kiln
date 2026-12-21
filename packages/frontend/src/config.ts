import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

export const portable = (path: string) => path.split(sep).join("/");
export const relativePath = (root: string, path: string) => portable(relative(root, path));

export function contains(root: string, path: string): boolean {
  const name = relativePath(root, path);
  return !isAbsolute(name) && name !== ".." && !name.startsWith("../");
}

export function readConfig(path: string) {
  const config = resolve(path);
  const directory = dirname(config);
  const raw = JSON.parse(readFileSync(config, "utf8")) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Expected a Kiln configuration object.");
  }
  function projectPath(value: unknown, key: string) {
    if (typeof value !== "string" || !value || isAbsolute(value) || !contains(directory, resolve(directory, value))) {
      throw new Error(`Expected a project-relative path in ${key}.`);
    }
    return resolve(directory, value);
  }
  const sourceRoot = projectPath(raw.sourceRoot, "sourceRoot");
  if (!statSync(sourceRoot).isDirectory()) throw new Error("sourceRoot must be a directory.");
  const tsconfig = projectPath(raw.tsconfig ?? "tsconfig.json", "tsconfig");
  const routeRoot = raw.routeRoot === undefined ? undefined : projectPath(raw.routeRoot, "routeRoot");
  const translations = raw.translations === undefined ? undefined : projectPath(raw.translations, "translations");
  const tokens = raw.tokens === undefined ? undefined : projectPath(raw.tokens, "tokens");
  return { config, directory, sourceRoot, tsconfig, routeRoot, translations, tokens };
}

export function filesBelow(root: string): string[] {
  const info = statSync(root, { throwIfNoEntry: false });
  if (!info) return [];
  if (info.isFile()) return [root];
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const path = resolve(root, entry.name);
    if (entry.isFile()) return [path];
    if (entry.isDirectory() && !["node_modules", ".git", "build", "dist"].includes(entry.name)) {
      return filesBelow(path);
    }
    return [];
  });
}
