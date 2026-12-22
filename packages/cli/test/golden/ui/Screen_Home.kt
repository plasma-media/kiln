@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Home_2e_tsx

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import app.kiln.runtime.*
import androidx.compose.runtime.*

private val __kilnStyles = listOf<KilnUiRule>(
    KilnUiRule("kiln_c_e3efb4cefd28bdbe761bfb5a", "base", mapOf(), mapOf("display" to "flex", "width" to "112px", "height" to "168px", "transition-property" to "width", "transition-duration" to "200ms", "transition-delay" to "0ms", "transition-timing-function" to "ease-out", "border-top-width" to "2px", "border-top-style" to "solid", "border-top-color" to "transparent", "border-right-width" to "2px", "border-right-style" to "solid", "border-right-color" to "transparent", "border-bottom-width" to "2px", "border-bottom-style" to "solid", "border-bottom-color" to "transparent", "border-left-width" to "2px", "border-left-style" to "solid", "border-left-color" to "transparent")),
    KilnUiRule("kiln_c_da631e132a9daf95995154a0", "base", mapOf(), mapOf("width" to "299px")),
    KilnUiRule("kiln_c_e3efb4cefd28bdbe761bfb5a", "base", mapOf("min-width" to "600px"), mapOf("width" to "299px")),
    KilnUiRule("kiln_c_e3efb4cefd28bdbe761bfb5a", "base", mapOf("prefers-reduced-motion" to "reduce"), mapOf("transition-duration" to "0ms")),
    KilnUiRule("kiln_c_e3efb4cefd28bdbe761bfb5a", "hover", mapOf(), mapOf("opacity" to "0.9")),
    KilnUiRule("kiln_c_e3efb4cefd28bdbe761bfb5a", "focus-visible", mapOf(), mapOf("border-top-color" to "#f4f3f8", "border-right-color" to "#f4f3f8", "border-bottom-color" to "#f4f3f8", "border-left-color" to "#f4f3f8")),
    KilnUiRule("kiln_c_e3efb4cefd28bdbe761bfb5a", "disabled", mapOf(), mapOf("opacity" to "0.5")),
)
@Composable
fun Screen_Home(label: String, count: Double? = null) {
    kilnUiMount { Ui_Home({ label }, { count }) }
}
@Composable
internal fun Ui_Home(__kiln_prop_label: () -> String, __kiln_prop_count: () -> Double? = { null }): List<LayoutNode> {
    val __kiln_value_2 = kilnUiTruthy(__kiln_prop_label())
    val __kiln_value_3 = __kiln_prop_label()
    val __kiln_value_4 = "poster"
    val __kiln_value_5 = buildList<LayoutNode> {
        val __kiln_value_7 = __kiln_prop_label()
        val __kiln_value_6 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            title = __kiln_value_7,
            children = emptyList(),
        ))
        addAll(__kiln_value_6)
    }
    val __kiln_value_1 = listOf(kilnUiNode("Box", __kilnStyles, listOfNotNull("kiln_c_e3efb4cefd28bdbe761bfb5a", "kiln_c_da631e132a9daf95995154a0".takeIf { kilnUiTruthy(__kiln_value_2) }),
        title = __kiln_value_3,
        id = __kiln_value_4,
        children = __kiln_value_5,
    ))
    return __kiln_value_1
}
