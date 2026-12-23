import type { TranslationCatalog } from "@plasma-media/kiln-core/parse";
import { serialize } from "@plasma-media/kiln-core/ir";
import { safeIdentifier } from "@plasma-media/kiln-core/ir";
import { kotlinString } from "./strings.ts";

export function emitComposeTranslations(
  catalog: TranslationCatalog,
  outputs: Map<string, string>,
  contractsPackage = "kiln.generated.contracts",
) {
  const entries = Object.entries(catalog.namespaces);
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
      const argumentsMap = message.parameters.map(parameter =>
        kotlinString(parameter) + " to arg_" + safeIdentifier(parameter));
      const variants = Object.entries(message.texts).map(([locale, texts]) => {
        const textMap = Object.entries(texts).map(([category, text]) => kotlinString(category) + " to " + kotlinString(text));
        return `            ${kotlinString(locale)} -> mapOf(${textMap.join(", ")})`;
      });
      return [
        `    fun t_${safeIdentifier(key)}(${parameters.join(", ")}): String {`,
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
      `object Key_${safeIdentifier(namespace)} : Namespace<${name}>(::${name})`, "",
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