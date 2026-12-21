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

data class Rec_1(
    val kind: String,
    val r: Double
)

data class Rec_2(
    val h: Double,
    val kind: String,
    val w: Double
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

fun nextPage(p: Int): Int {
    return kilnIntAdd(p, kilnInt(1.0))
}

