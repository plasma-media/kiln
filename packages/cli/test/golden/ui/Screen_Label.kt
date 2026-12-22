@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Label_2e_tsx

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import app.kiln.runtime.*
import androidx.compose.runtime.*

private val __kilnStyles = listOf<KilnUiRule>(
)
@Composable
fun Screen_Label(label: String, children: @Composable () -> List<LayoutNode> = { emptyList() }) {
    kilnUiMount { Ui_Label({ label }, children) }
}
@Composable
internal fun Ui_Label(__kiln_prop_label: () -> String, __kiln_prop_children: @Composable () -> List<LayoutNode> = { emptyList() }): List<LayoutNode> {
    val __kiln_value_2 = buildList<LayoutNode> {
        val __kiln_value_4 = buildList<LayoutNode> {
            val __kiln_value_5 = __kiln_prop_label()
            addAll(kilnUiTextNodes(__kiln_value_5))
        }
        val __kiln_value_3 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
            children = __kiln_value_4,
        ))
        addAll(__kiln_value_3)
        addAll(__kiln_prop_children())
    }
    val __kiln_value_1 = listOf(kilnUiNode("Box", __kilnStyles, listOfNotNull(),
        children = __kiln_value_2,
    ))
    return __kiln_value_1
}
