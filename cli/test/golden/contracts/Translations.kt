package kiln.generated.contracts

import android.icu.text.PluralRules
import android.icu.util.ULocale
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import app.kiln.runtime.kilnUiNotifyDep
import app.kiln.runtime.kilnUiTrackDep

private val locales = setOf("ru", "en", "uk", "kk")
private val rules = locales.associateWith { PluralRules.forLocale(ULocale.forLanguageTag(it)) }
private val translationLocale = mutableStateOf("ru")

private fun currentLocale(): String = kilnUiTrackDep(translationLocale) { translationLocale.value }

fun setLocale(locale: String) {
    require(locale in locales) { "Unknown translation locale" }
    if (translationLocale.value == locale) return
    translationLocale.value = locale
    kilnUiNotifyDep(translationLocale)
}

private fun formatNumber(value: Number): String {
    val decimal = value.toString().toBigDecimalOrNull()?.stripTrailingZeros() ?: return value.toString()
    val magnitude = kotlin.math.abs(value.toDouble())
    return if (magnitude == 0.0 || (magnitude >= 1e-6 && magnitude < 1e21)) decimal.toPlainString()
    else decimal.toString().lowercase()
}

sealed class Namespace<T>(internal val instance: T)
@Composable fun <T> useTranslation(namespace: Namespace<T>): T = namespace.instance

class Namespace_catalog internal constructor() {
    fun t_home(): String = when (currentLocale()) {
        "ru" -> "Главная"
        "en" -> "Home"
        "uk" -> "Головна"
        "kk" -> "Басты бет"
        else -> error("Unknown translation locale")
    }
    fun t_player(): String = when (currentLocale()) {
        "ru" -> "Плеер"
        "en" -> "Player"
        "uk" -> "Плеєр"
        "kk" -> "Ойнатқыш"
        else -> error("Unknown translation locale")
    }
    fun t_results_2e_count(arg_count: Number, arg_name: String): String {
        val locale = currentLocale()
        val count = arg_count.toDouble()
        return when (locale) {
            "ru" -> when (rules.getValue(locale).select(count)) {
                "one" -> arg_name + ": " + formatNumber(arg_count) + " результат"
                "few" -> arg_name + ": " + formatNumber(arg_count) + " результата"
                "many" -> arg_name + ": " + formatNumber(arg_count) + " результатов"
                "other" -> arg_name + ": " + formatNumber(arg_count) + " результата"
                else -> error("Unknown translation category")
            }
            "en" -> when (if (count == 0.0) "zero" else rules.getValue(locale).select(count)) {
                "one" -> arg_name + ": " + formatNumber(arg_count) + " result"
                "other" -> arg_name + ": " + formatNumber(arg_count) + " results"
                "zero" -> arg_name + ": no results"
                else -> error("Unknown translation category")
            }
            "uk" -> when (rules.getValue(locale).select(count)) {
                "one" -> arg_name + ": " + formatNumber(arg_count) + " результат"
                "few" -> arg_name + ": " + formatNumber(arg_count) + " результати"
                "many" -> arg_name + ": " + formatNumber(arg_count) + " результатів"
                "other" -> arg_name + ": " + formatNumber(arg_count) + " результату"
                else -> error("Unknown translation category")
            }
            "kk" -> when (rules.getValue(locale).select(count)) {
                "one" -> arg_name + ": " + formatNumber(arg_count) + " нәтиже"
                "other" -> arg_name + ": " + formatNumber(arg_count) + " нәтижелер"
                else -> error("Unknown translation category")
            }
            else -> error("Unknown translation locale")
        }
    }
    fun t_search(): String = when (currentLocale()) {
        "ru" -> "Поиск"
        "en" -> "Search"
        "uk" -> "Пошук"
        "kk" -> "Іздеу"
        else -> error("Unknown translation locale")
    }
    fun t_settings(): String = when (currentLocale()) {
        "ru" -> "Настройки"
        "en" -> "Settings"
        "uk" -> "Налаштування"
        "kk" -> "Баптаулар"
        else -> error("Unknown translation locale")
    }
}

object Key_catalog : Namespace<Namespace_catalog>(Namespace_catalog())
