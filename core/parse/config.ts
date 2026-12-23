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
  const translationOptions = raw.translations && typeof raw.translations === "object" && !Array.isArray(raw.translations)
    ? raw.translations as Record<string, unknown> : undefined;
  const translations = raw.translations === undefined ? undefined
    : projectPath(translationOptions ? translationOptions.root : raw.translations, "translations.root");
  let locales: string[] | undefined;
  if (translationOptions) {
    const values = translationOptions.locales;
    if (!Array.isArray(values) || !values.length || !values.every(locale =>
      typeof locale === "string" && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(locale) &&
      Intl.PluralRules.supportedLocalesOf([locale]).length === 1)) {
      throw new Error("Expected supported BCP 47 tags in translations.locales.");
    }
    if (new Set(Intl.getCanonicalLocales(values)).size !== values.length) throw new Error("Duplicate translation locale.");
    locales = values;
  }
  const tokens = raw.tokens === undefined ? undefined : projectPath(raw.tokens, "tokens");
  let logic: string[] | undefined;
  if (raw.logic !== undefined) {
    if (!Array.isArray(raw.logic) || !raw.logic.every(item => typeof item === "string" && item.length > 0)) {
      throw new Error("Expected an array of sourceRoot-relative paths in logic.");
    }
    logic = raw.logic.map(item => {
      if (isAbsolute(item)) throw new Error("Expected a sourceRoot-relative path in logic.");
      const resolved = resolve(sourceRoot, item);
      if (!contains(sourceRoot, resolved)) throw new Error("Expected a sourceRoot-relative path in logic.");
      return resolved;
    });
  }
  const contractsPackage = typeof raw.contractsPackage === "string" && /^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(raw.contractsPackage)
    ? raw.contractsPackage : "kiln.generated.contracts";
  let targets: string[] | undefined;
  if (raw.targets !== undefined) {
    if (!Array.isArray(raw.targets) || !raw.targets.length ||
        !raw.targets.every(item => typeof item === "string" && item.length > 0)) {
      throw new Error("Expected a nonempty array of target names in targets.");
    }
    if (new Set(raw.targets).size !== raw.targets.length) throw new Error("Duplicate target name in targets.");
    targets = raw.targets as string[];
  }
  return { config, directory, sourceRoot, tsconfig, routeRoot, translations, locales, tokens, logic, contractsPackage, targets };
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
