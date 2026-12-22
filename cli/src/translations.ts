import { serialize } from "@plasma-media/kiln-core/ir";
import type { FrontendResult } from "@plasma-media/kiln-core/parse";

type Catalog = NonNullable<FrontendResult["translations"]>;

export const kotlinString = (value: string) => JSON.stringify(value)
  .replaceAll("$", "\\$").replace(/\\(?:\\|f)/g, escape => escape === "\\f" ? "\\u000c" : escape);
// Every generated identifier starts with a letter and escapes punctuation, including underscores.
export const kotlinIdentifier = (name: string) => Array.from(name, char => /[a-zA-Z0-9]/.test(char)
  ? char : `_${char.codePointAt(0)!.toString(16)}_`).join("");

export function emitTranslations(
  catalog: Catalog, target: "compose" | "dom", outputs: Map<string, string>,
  contractsPackage = "kiln.generated.contracts",
) {
  const entries = Object.entries(catalog.namespaces);
  const ktDir = contractsPackage === "kiln.generated.contracts" ? "compose/contracts" : `compose/${contractsPackage.replaceAll(".", "/")}`;
  outputs.set("translations.map.json", serialize({
    output: target === "dom" ? "translations.mjs" : `${ktDir}/Translations.kt`,
    sources: catalog.sources.map(item => ({
      ...item,
      symbol: target === "dom" ? `useTranslation(${JSON.stringify(item.namespace)}).t(${JSON.stringify(item.key)})`
        : `Namespace_${kotlinIdentifier(item.namespace)}.t_${kotlinIdentifier(item.key)}`,
    })),
  }));
  if (target === "dom") {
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
    return;
  }
  const namespaces = entries.flatMap(([namespace, messages]) => {
    const name = "Namespace_" + kotlinIdentifier(namespace);
    const functions = Object.entries(messages).flatMap(([key, message]) => {
      const parameters = message.parameters.map(parameter =>
        "arg_" + kotlinIdentifier(parameter) + ": " + (parameter === "count" && message.plural ? "Number" : "String"));
      const argumentsMap = message.parameters.map(parameter =>
        kotlinString(parameter) + " to arg_" + kotlinIdentifier(parameter));
      const variants = Object.entries(message.texts).map(([locale, texts]) => {
        const textMap = Object.entries(texts).map(([category, text]) => kotlinString(category) + " to " + kotlinString(text));
        return `            ${kotlinString(locale)} -> mapOf(${textMap.join(", ")})`;
      });
      return [
        `    fun t_${kotlinIdentifier(key)}(${parameters.join(", ")}): String {`,
        "        val texts = when (locale) {", ...variants,
        '            else -> error("Unknown translation locale")', "        }",
        message.plural
          ? '        val category = if (arg_count.toDouble() == 0.0 && "zero" in texts) "zero" else rules.getValue(locale).select(arg_count.toDouble())'
          : '        val category = ""',
        `        val args = mapOf<String, Any>(${argumentsMap.join(", ")})`,
        "        return interpolation.replace(texts.getValue(category)) { formatArgument(args.getValue(it.groupValues[1])) }",
        "    }",
      ];
    });
    return [
      `class ${name} internal constructor(private val locale: String) {`, ...functions, "}", "",
      `object Key_${kotlinIdentifier(namespace)} : Namespace<${name}>(::${name})`, "",
    ];
  });
  outputs.set(`${ktDir}/Translations.kt`, [
    `package ${contractsPackage}`, "",
    "import android.icu.text.PluralRules",
    "import android.icu.util.ULocale",
    "import androidx.compose.runtime.Composable",
    "import androidx.compose.runtime.mutableStateOf", "",
    `private val locales = setOf(${catalog.locales.map(kotlinString).join(", ")})`,
    "private val rules = locales.associateWith { PluralRules.forLocale(ULocale.forLanguageTag(it)) }",
    'private val interpolation = Regex("""\\{\\{\\s*([A-Za-z_][\\w]*)\\s*\\}\\}""")',
    `private val translationLocale = mutableStateOf(${kotlinString(catalog.locales[0])})`, "",
    "fun setLocale(locale: String) {",
    '    require(locale in locales) { "Unknown translation locale" }',
    "    translationLocale.value = locale",
    "}", "",
    "private fun formatArgument(value: Any): String {",
    "    if (value !is Number) return value.toString()",
    "    val decimal = value.toString().toBigDecimalOrNull()?.stripTrailingZeros() ?: return value.toString()",
    "    val magnitude = kotlin.math.abs(value.toDouble())",
    "    return if (magnitude == 0.0 || (magnitude >= 1e-6 && magnitude < 1e21)) decimal.toPlainString()",
    "    else decimal.toString().lowercase()",
    "}", "",
    "sealed class Namespace<T>(internal val bind: (String) -> T)",
    "@Composable fun <T> useTranslation(namespace: Namespace<T>): T = namespace.bind(translationLocale.value)", "",
    ...namespaces,
  ].join("\n"));
}
