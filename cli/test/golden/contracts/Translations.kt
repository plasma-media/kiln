package kiln.generated.contracts

import android.icu.text.PluralRules
import android.icu.util.ULocale
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf

private val locales = setOf("ru", "en", "uk", "kk")
private val rules = locales.associateWith { PluralRules.forLocale(ULocale.forLanguageTag(it)) }
private val interpolation = Regex("""\{\{\s*([A-Za-z_][\w]*)\s*\}\}""")
private val translationLocale = mutableStateOf("ru")

fun setLocale(locale: String) {
    require(locale in locales) { "Unknown translation locale" }
    translationLocale.value = locale
}

private fun formatArgument(value: Any): String {
    if (value !is Number) return value.toString()
    val decimal = value.toString().toBigDecimalOrNull()?.stripTrailingZeros() ?: return value.toString()
    val magnitude = kotlin.math.abs(value.toDouble())
    return if (magnitude == 0.0 || (magnitude >= 1e-6 && magnitude < 1e21)) decimal.toPlainString()
    else decimal.toString().lowercase()
}

sealed class Namespace<T>(internal val bind: (String) -> T)
@Composable fun <T> useTranslation(namespace: Namespace<T>): T = namespace.bind(translationLocale.value)

class Namespace_catalog internal constructor(private val locale: String) {
    fun t_home(): String {
        val texts = when (locale) {
            "ru" -> mapOf("" to "Главная")
            "en" -> mapOf("" to "Home")
            "uk" -> mapOf("" to "Головна")
            "kk" -> mapOf("" to "Басты бет")
            else -> error("Unknown translation locale")
        }
        val category = ""
        val args = mapOf<String, Any>()
        return interpolation.replace(texts.getValue(category)) { formatArgument(args.getValue(it.groupValues[1])) }
    }
    fun t_player(): String {
        val texts = when (locale) {
            "ru" -> mapOf("" to "Плеер")
            "en" -> mapOf("" to "Player")
            "uk" -> mapOf("" to "Плеєр")
            "kk" -> mapOf("" to "Ойнатқыш")
            else -> error("Unknown translation locale")
        }
        val category = ""
        val args = mapOf<String, Any>()
        return interpolation.replace(texts.getValue(category)) { formatArgument(args.getValue(it.groupValues[1])) }
    }
    fun t_results_2e_count(arg_count: Number, arg_name: String): String {
        val texts = when (locale) {
            "ru" -> mapOf("one" to "{{name}}: {{count}} результат", "few" to "{{name}}: {{count}} результата", "many" to "{{name}}: {{count}} результатов", "other" to "{{name}}: {{count}} результата")
            "en" -> mapOf("one" to "{{name}}: {{count}} result", "other" to "{{name}}: {{count}} results", "zero" to "{{name}}: no results")
            "uk" -> mapOf("one" to "{{name}}: {{count}} результат", "few" to "{{name}}: {{count}} результати", "many" to "{{name}}: {{count}} результатів", "other" to "{{name}}: {{count}} результату")
            "kk" -> mapOf("one" to "{{name}}: {{count}} нәтиже", "other" to "{{name}}: {{count}} нәтижелер")
            else -> error("Unknown translation locale")
        }
        val category = if (arg_count.toDouble() == 0.0 && "zero" in texts) "zero" else rules.getValue(locale).select(arg_count.toDouble())
        val args = mapOf<String, Any>("count" to arg_count, "name" to arg_name)
        return interpolation.replace(texts.getValue(category)) { formatArgument(args.getValue(it.groupValues[1])) }
    }
    fun t_search(): String {
        val texts = when (locale) {
            "ru" -> mapOf("" to "Поиск")
            "en" -> mapOf("" to "Search")
            "uk" -> mapOf("" to "Пошук")
            "kk" -> mapOf("" to "Іздеу")
            else -> error("Unknown translation locale")
        }
        val category = ""
        val args = mapOf<String, Any>()
        return interpolation.replace(texts.getValue(category)) { formatArgument(args.getValue(it.groupValues[1])) }
    }
    fun t_settings(): String {
        val texts = when (locale) {
            "ru" -> mapOf("" to "Настройки")
            "en" -> mapOf("" to "Settings")
            "uk" -> mapOf("" to "Налаштування")
            "kk" -> mapOf("" to "Баптаулар")
            else -> error("Unknown translation locale")
        }
        val category = ""
        val args = mapOf<String, Any>()
        return interpolation.replace(texts.getValue(category)) { formatArgument(args.getValue(it.groupValues[1])) }
    }
}

object Key_catalog : Namespace<Namespace_catalog>(::Namespace_catalog)
