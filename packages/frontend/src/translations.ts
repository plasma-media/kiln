import { readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { compareText, type Span } from "@plasma-media/kiln-ir";
import type { Diagnostic } from "./index.ts";
import { filesBelow, relativePath, type readConfig } from "./config.ts";

export type TranslationCode = `KI18N000${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
export const interpolation = /\{\{\s*([A-Za-z_][\w]*)\s*\}\}/g;
const plural = /_(zero|one|two|few|many|other)$/;

interface Message {
  plural: boolean;
  parameters: string[];
  texts: Record<string, Record<string, string>>;
}

export interface TranslationCatalog {
  locales: string[];
  namespaces: Record<string, Record<string, Message>>;
  sources: { locale: string; namespace: string; key: string; category: string; span: Span }[];
}

export function readTranslations(config: ReturnType<typeof readConfig>, diagnostics: Diagnostic[]): TranslationCatalog | undefined {
  const root = config.translations;
  if (!root) return;
  const locales = config.locales ?? [basename(root, ".json")];
  const legacy = !config.locales;
  if (legacy && statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    locales.splice(0, 1, ...filesBelow(root).filter(file => extname(file) === ".json").map(file => basename(file, ".json")).sort(compareText));
  }
  const catalog: TranslationCatalog = { locales, namespaces: Object.create(null), sources: [] };
  const byLocale = new Map<string, Map<string, Map<string, { value: string; offset: number; end: number }>>>();
  const locations = new Map<string, { file: string; source: string }>();
  function report(code: TranslationCode, message: string, file: string, source = "", offset = 0) {
    const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
    diagnostics.push({ code, level: "error", file: relativePath(config.directory, file),
      line: lines.length, column: lines.at(-1)!.length + 1, message });
  }
  if (!locales.length) report("KI18N0009", "No translation locales found.", root);

  for (const locale of locales) {
    const localeRoot = legacy ? root : join(root, locale);
    const paths = legacy
      ? [statSync(root, { throwIfNoEntry: false })?.isDirectory() ? join(root, locale + ".json") : root]
      : filesBelow(localeRoot).filter(file => extname(file) === ".json" && relativePath(localeRoot, file) === basename(file)).sort(compareText);
    const namespaces = new Map<string, Map<string, { value: string; offset: number; end: number }>>();
    byLocale.set(locale, namespaces);
    if (!paths.length) report("KI18N0009", "No namespace files found for locale " + locale + ".", localeRoot);
    for (const file of paths) {
      const namespace = legacy ? "common" : basename(file, ".json");
      const strings = new Map<string, { value: string; offset: number; end: number }>();
      namespaces.set(namespace, strings);
      let source = "";
      let offset = 0;
      try {
        source = readFileSync(file, "utf8");
        JSON.parse(source);
        // JSON syntax has been validated. Walk tokens to retain property positions and detect duplicate keys.
        const tokens = [...source.matchAll(/"(?:[^"\\]|\\.)*"|[{}:,]|[^\s{}:,"]+/g)];
        let cursor = 0;
        function walk(prefix: string) {
          if (tokens[cursor++]?.[0] !== "{") throw new Error();
          const seen = new Set<string>();
          while (tokens[cursor]?.[0] !== "}") {
            const token = tokens[cursor++];
            offset = token.index;
            const property = JSON.parse(token[0]) as string;
            if (!property || property.includes(".") || seen.has(property)) throw new Error();
            seen.add(property);
            const key = prefix + property;
            cursor++; // colon
            if (tokens[cursor]?.[0] === "{") walk(key + ".");
            else {
              const literal = tokens[cursor++];
              const value = JSON.parse(literal[0]) as unknown;
              if (typeof value !== "string" || /\{\{|\}\}/.test(value.replaceAll(interpolation, ""))) throw new Error();
              strings.set(key, { value, offset, end: literal.index + literal[0].length });
            }
            if (tokens[cursor]?.[0] === ",") cursor++;
          }
          cursor++;
        }
        walk("");
        locations.set(locale + "/" + namespace, { file, source });
      } catch (error) {
        const position = / at position (\d+)/.exec(error instanceof SyntaxError ? error.message : "");
        if (position) offset = Number(position[1]);
        report("KI18N0009", "Expected a JSON object with unique segments and string messages using {{name}}.", file, source, offset);
      }
    }
  }

  const reference = byLocale.get(locales[0]);
  if (!reference) return catalog;
  const baseKey = (key: string) => key.replace(plural, "");
  const keys = (strings: Map<string, unknown>) => new Set([...strings.keys()].map(baseKey));
  for (const [namespace, strings] of reference) {
    const messages: Record<string, Message> = Object.create(null);
    catalog.namespaces[namespace] = messages;
    for (const key of [...keys(strings)].sort(compareText)) {
      const isPlural = !strings.has(key) || [...strings.keys()].some(form => form !== key && baseKey(form) === key);
      const message: Message = { plural: isPlural, parameters: [], texts: Object.create(null) };
      messages[key] = message;
      for (const [locale, namespaces] of byLocale) {
        const forms = namespaces.get(namespace);
        const location = locations.get(locale + "/" + namespace);
        const issue = (code: TranslationCode, detail: string, offset = 0) => report(code, detail,
          location?.file ?? join(root, locale, namespace + ".json"), location?.source, offset);
        const candidates = forms && [...forms].filter(([form]) => baseKey(form) === key);
        if (!candidates?.length) {
          issue("KI18N0001", `Missing translation ${namespace}:${key}.`);
          continue;
        }
        const required = isPlural ? new Intl.PluralRules(locale).resolvedOptions().pluralCategories : [""];
        const texts: Record<string, string> = Object.create(null);
        message.texts[locale] = texts;
        const params = new Set<string>(isPlural ? ["count"] : []);
        for (const category of required) {
          const full = category ? key + "_" + category : key;
          if (!forms!.has(full)) issue(isPlural ? "KI18N0004" : "KI18N0001", `Missing translation ${namespace}:${full}.`);
        }
        for (const [form, { value, offset, end }] of candidates) {
          const category = form === key ? "" : form.slice(key.length + 1);
          if (!required.includes(category) && !(isPlural && category === "zero")) {
            issue("KI18N0002", `Unexpected translation ${namespace}:${form}.`, offset);
            continue;
          }
          texts[category] = value;
          if (location) catalog.sources.push({ locale, namespace, key, category, span: {
            file: relativePath(config.directory, location.file), start: offset, end,
          } });
          const args = new Set([...value.matchAll(interpolation)].map(match => match[1]));
          args.forEach(parameter => params.add(parameter));
        }
        const parameters = [...params].sort(compareText);
        if (locale === locales[0]) message.parameters = parameters;
        else if (parameters.join(",") !== message.parameters.join(",")) {
          issue("KI18N0003", `Different parameters for ${namespace}:${key}.`, candidates[0][1].offset);
        }
      }
    }
  }
  for (const [locale, namespaces] of byLocale) {
    for (const [namespace, strings] of namespaces) {
      const expected = reference.get(namespace);
      const location = locations.get(locale + "/" + namespace);
      if (!location) continue;
      for (const [form, { offset }] of strings) {
        if (!expected || !keys(expected).has(baseKey(form))) {
          report("KI18N0002", `Unexpected translation ${namespace}:${form}.`, location.file, location.source, offset);
        }
      }
    }
  }
  return catalog;
}
