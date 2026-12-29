import type { TranslationCatalog } from "@plasma-media/kiln-core/parse";
import { serialize } from "@plasma-media/kiln-core/ir";
import { safeIdentifier } from "@plasma-media/kiln-core/ir";
import { kotlinString } from "./strings.ts";

const interpolation = /\{\{\s*([A-Za-z_][\w]*)\s*\}\}/g;

function emitTemplate(text: string, plural: boolean): string {
  const parts: string[] = [];
  let countUses = 0;
  let cursor = 0;
  for (const match of text.matchAll(interpolation)) {
    const index = match.index!;
    if (index > cursor) parts.push(kotlinString(text.slice(cursor, index)));
    const name = match[1];
    if (name === "count" && plural) {
      countUses++;
      parts.push("__kiln_count");
    } else {
      parts.push("arg_" + safeIdentifier(name));
    }
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push(kotlinString(text.slice(cursor)));
  if (parts.length === 0) return '""';
  if (countUses === 1) return parts.map(part => part === "__kiln_count" ? "formatNumber(arg_count)" : part).join(" + ");
  if (countUses > 1) return `run { val __kiln_count = formatNumber(arg_count); ${parts.join(" + ")} }`;
  return parts.join(" + ");
}

export function emitComposeTranslations(
  catalog: TranslationCatalog,
  outputs: Map<string, string>,
  contractsPackage = "kiln.generated.contracts",
) {
  const entries = Object.entries(catalog.namespaces);
  const hasPlural = entries.some(([, messages]) => Object.values(messages).some(message => message.plural));
  const ktDir = contractsPackage === "kiln.generated.contracts" ? "compose/contracts" : `compose/${contractsPackage.replaceAll(".", "/")}`;
  outputs.set("translations.map.json", serialize({
    output: `${ktDir}/Translations.kt`,
    sources: catalog.sources.map(item => ({
      ...item,
      symbol: `Namespace_${safeIdentifier(item.namespace)}.t_${safeIdentifier(item.key)}`,
    })),
  }));
  const namespaces = entries.flatMap(([namespace, messages]) => {
    const name = "Namespace_" + safeIdentifier(namespace);
    const functions = Object.entries(messages).flatMap(([key, message]) => {
      const parameters = message.parameters.map(parameter =>
        "arg_" + safeIdentifier(parameter) + ": " + (parameter === "count" && message.plural ? "Number" : "String"));
      if (!message.plural) {
        const variants = Object.entries(message.texts).map(([locale, texts]) =>
          `        ${kotlinString(locale)} -> ${emitTemplate(texts[""], false)}`);
        return [
          `    fun t_${safeIdentifier(key)}(${parameters.join(", ")}): String = when (currentLocale()) {`,
          ...variants,
          '        else -> error("Unknown translation locale")',
          "    }",
        ];
      }
      const variants = Object.entries(message.texts).flatMap(([locale, texts]) => {
        const hasZero = Object.hasOwn(texts, "zero");
        const selector = hasZero
          ? 'if (count == 0.0) "zero" else rules.getValue(locale).select(count)'
          : "rules.getValue(locale).select(count)";
        const categories = Object.entries(texts).map(([category, text]) =>
          `                ${kotlinString(category)} -> ${emitTemplate(text, true)}`);
        return [
          `            ${kotlinString(locale)} -> when (${selector}) {`,
          ...categories,
          '                else -> error("Unknown translation category")',
          "            }",
        ];
      });
      return [
        `    fun t_${safeIdentifier(key)}(${parameters.join(", ")}): String {`,
        "        val locale = currentLocale()",
        "        val count = arg_count.toDouble()",
        "        return when (locale) {",
        ...variants,
        '            else -> error("Unknown translation locale")',
        "        }",
        "    }",
      ];
    });
    return [
      `class ${name} internal constructor() {`, ...functions, "}", "",
      `object Key_${safeIdentifier(namespace)} : Namespace<${name}>(${name}())`, "",
    ];
  });
  outputs.set(`${ktDir}/Translations.kt`, [
    `package ${contractsPackage}`, "",
    ...(hasPlural ? [
      "import android.icu.text.PluralRules",
      "import android.icu.util.ULocale",
    ] : []),
    "import androidx.compose.runtime.Composable",
    "import androidx.compose.runtime.mutableStateOf",
    "import app.kiln.runtime.kilnUiNotifyDep",
    "import app.kiln.runtime.kilnUiTrackDep", "",
    `private val locales = setOf(${catalog.locales.map(kotlinString).join(", ")})`,
    ...(hasPlural ? ["private val rules = locales.associateWith { PluralRules.forLocale(ULocale.forLanguageTag(it)) }"] : []),
    `private val translationLocale = mutableStateOf(${kotlinString(catalog.locales[0])})`, "",
    "private fun currentLocale(): String = kilnUiTrackDep(translationLocale) { translationLocale.value }", "",
    "fun setLocale(locale: String) {",
    '    require(locale in locales) { "Unknown translation locale" }',
    "    if (translationLocale.value == locale) return",
    "    translationLocale.value = locale",
    "    kilnUiNotifyDep(translationLocale)",
    "}", "",
    ...(hasPlural ? [
      "private fun formatNumber(value: Number): String {",
      "    val decimal = value.toString().toBigDecimalOrNull()?.stripTrailingZeros() ?: return value.toString()",
      "    val magnitude = kotlin.math.abs(value.toDouble())",
      "    return if (magnitude == 0.0 || (magnitude >= 1e-6 && magnitude < 1e21)) decimal.toPlainString()",
      "    else decimal.toString().lowercase()",
      "}", "",
    ] : []),
    "sealed class Namespace<T>(internal val instance: T)",
    "@Composable fun <T> useTranslation(namespace: Namespace<T>): T = namespace.instance", "",
    ...namespaces,
  ].join("\n"));
}
