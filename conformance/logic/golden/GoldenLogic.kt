@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.logic.m_golden

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

sealed interface T_Shape {
    val kind: String
}

data class T_Shape_circle(
    override val kind: String = "circle",
    val r: Double
) : T_Shape

data class T_Shape_rect(
    val h: Double,
    override val kind: String = "rect",
    val w: Double
) : T_Shape

data class T_PageMeta(
    val page: Int,
    val title: String
)

fun area(s: T_Shape): Double {
    when (s) {
        is T_Shape_circle -> {
            return ((3.14 * (s as T_Shape_circle).r) * (s as T_Shape_circle).r)
        }
        is T_Shape_rect -> {
            return ((s as T_Shape_rect).w * (s as T_Shape_rect).h)
        }
    }
}

fun nextPage(p: Int, __p_step: Int? = null): Int {
    var step: Int = __p_step ?: (kilnInt(1.0))
    return kilnIntAdd(p, step)
}

fun pageDelta(a: Int, b: Int): Double {
    return kilnIntToNumber(kilnIntAdd(a, b))
}

fun parseTitle(raw: String): String {
    val res: KilnJsonResult<T_PageMeta> = kilnJsonDecode(raw) { __jv -> run { val __jo_1 = kilnJsonExpectObject(__jv, "$"); T_PageMeta(page = kilnJsonExpectInt(kilnJsonExpectField(__jo_1, "page", ("$" + ".page")), ("$" + ".page")), title = kilnJsonExpectString(kilnJsonExpectField(__jo_1, "title", ("$" + ".title")), ("$" + ".title"))) } }
    if (res.ok) {
        val __kiln_destr_1: T_PageMeta = (res as KilnJsonOk<T_PageMeta>).value
        val title: String = __kiln_destr_1.title
        return title
    }
    return (res as KilnJsonErr).error
}

