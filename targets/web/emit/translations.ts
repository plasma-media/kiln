import type { TranslationCatalog } from "@plasma-media/kiln-core/parse";
import { serialize } from "@plasma-media/kiln-core/ir";

export function emitDomTranslations(catalog: TranslationCatalog, outputs: Map<string, string>) {
  const entries = Object.entries(catalog.namespaces);
  outputs.set("translations.map.json", serialize({
    output: "translations.mjs",
    sources: catalog.sources.map(item => ({
      ...item,
      symbol: `useTranslation(${JSON.stringify(item.namespace)}).t(${JSON.stringify(item.key)})`,
    })),
  }));
  outputs.set("translations.mjs", `import { createSignal } from "solid-js";

const catalog = JSON.parse(${JSON.stringify(JSON.stringify({ locales: catalog.locales, namespaces: catalog.namespaces }))});
const rules = new Map(catalog.locales.map(locale => [locale, new Intl.PluralRules(locale)]));
const [locale, setLocaleSignal] = createSignal(catalog.locales[0]);

export function setLocale(next) {
  if (!rules.has(next)) throw new RangeError("Unknown translation locale");
  setLocaleSignal(next);
}

export function useTranslation(namespace) {
  if (!Object.hasOwn(catalog.namespaces, namespace)) throw new RangeError("Unknown translation namespace");
  return { t(key, args = {}) {
    const language = locale();
    const messages = catalog.namespaces[namespace];
    if (!Object.hasOwn(messages, key)) throw new RangeError("Unknown translation key");
    const message = messages[key];
    const texts = message.texts[language];
    const category = message.plural
      ? args.count === 0 && Object.hasOwn(texts, "zero") ? "zero" : rules.get(language).select(args.count)
      : "";
    return texts[category].replace(/\\{\\{\\s*([A-Za-z_][\\w]*)\\s*\\}\\}/g, (_, name) => String(args[name]));
  } };
}
`);
  const signatures = entries.map(([namespace, messages]) => `  ${JSON.stringify(namespace)}: {\n` +
    Object.entries(messages).map(([key, message]) => `    t(key: ${JSON.stringify(key)}${message.parameters.length
      ? ", args: { " + message.parameters.map(parameter =>
        JSON.stringify(parameter) + ": " + (parameter === "count" && message.plural ? "number" : "string")).join("; ") + " }" : ""}): string;\n`).join("") +
    "  };");
  outputs.set("translations.d.mts", [
    `export type Locale = ${catalog.locales.map(locale => JSON.stringify(locale)).join(" | ")};`,
    "export interface Translators {", ...signatures, "}",
    "export type Namespace = keyof Translators;",
    "export function useTranslation<N extends Namespace>(namespace: N): Translators[N];",
    "export function setLocale(locale: Locale): void;", "",
  ].join("\n"));
}