@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.logic.m_golden

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

sealed interface Shape {
    val kind: String
}

data class Shape_circle(
    override val kind: String = "circle",
    val r: Double
) : Shape

data class Shape_rect(
    val h: Double,
    override val kind: String = "rect",
    val w: Double
) : Shape

data class PageMeta(
    val page: Int,
    val title: String
)

data class Rec_1(
    val kind: String,
    val r: Double
)

data class Rec_2(
    val h: Double,
    val kind: String,
    val w: Double
)

data class Rec_3(
    val ok: Boolean,
    val value: PageMeta
)

data class Rec_4(
    val error: String,
    val ok: Boolean
)

fun area(s: Shape): Double {
    when (s) {
        is Shape_circle -> {
            return ((3.14 * (s as Shape_circle).r) * (s as Shape_circle).r)
        }
        is Shape_rect -> {
            return ((s as Shape_rect).w * (s as Shape_rect).h)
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
    val res: KilnJsonResult<PageMeta> = kilnJsonDecode(raw) { __jv -> run { val __jo_1 = kilnJsonExpectObject(__jv, "$"); PageMeta(page = kilnJsonExpectInt(kilnJsonExpectField(__jo_1, "page", ("$" + ".page")), ("$" + ".page")), title = kilnJsonExpectString(kilnJsonExpectField(__jo_1, "title", ("$" + ".title")), ("$" + ".title"))) } }
    if (res.ok) {
        val __kiln_destr_1: PageMeta = (res as KilnJsonOk<PageMeta>).value
        val title: String = __kiln_destr_1.title
        return title
    }
    return (res as KilnJsonErr).error
}

