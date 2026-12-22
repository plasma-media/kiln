@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Controls_2e_tsx

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import app.kiln.runtime.*
import androidx.compose.runtime.*
import kiln.generated.logic.m_model.m_increment.*

private val __kilnStyles = listOf<KilnUiRule>(
)
@Composable
fun Screen_Controls(label: String, image: String) {
    kilnUiMount { Ui_Controls({ label }, { image }) }
}
@Composable
internal fun Ui_Controls(__kiln_prop_label: () -> String, __kiln_prop_image: () -> String): List<LayoutNode> {
    val __kiln_value_1 = kilnUiOwner()
    val __kiln_value_2 = __kiln_value_1.enter()
    val __kiln_destr_1: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val count: () -> Double = __kiln_destr_1.first
    val setCount: (Any?) -> Unit = __kiln_destr_1.second
    val __kiln_destr_2: Pair<() -> String, (Any?) -> Unit> = kilnUi_createSignal("")
    val text: () -> String = __kiln_destr_2.first
    val setText: (Any?) -> Unit = __kiln_destr_2.second
    val next: () -> Double = kilnUi_createMemo({  increment(count()) })
    val change: () -> Unit = kilnFn_1@{
    setCount({ value: Double -> increment(value) })
    kilnUi_flush()
}
    kilnUi_createEffect({  count() }, kilnFn_2@{ value: Double ->
    kilnUi_untrack({  value })
})
    kilnUi_onCleanup(kilnFn_3@{

})
    __kiln_value_1.leave(__kiln_value_2)
    val __kiln_value_4 = buildList<LayoutNode> {
        val __kiln_value_5 = kiln.generated.m_screens.m_Label_2e_tsx.Ui_Label(
            __kiln_prop_label = { __kiln_prop_label() },
            __kiln_prop_children = {
                val __kiln_value_6 = buildList<LayoutNode> {
                    val __kiln_value_8 = buildList<LayoutNode> {
                        val __kiln_value_9 = next()
                        addAll(kilnUiTextNodes(__kiln_value_9))
                    }
                    val __kiln_value_7 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_8,
                    ))
                    addAll(__kiln_value_7)
                }
                __kiln_value_6
            },
        )
        addAll(__kiln_value_5)
        val __kiln_value_11 = change
        val __kiln_value_12 = __kiln_prop_label()
        val __kiln_value_10 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            onClick = __kiln_value_11,
            title = __kiln_value_12,
            children = emptyList(),
        ))
        addAll(__kiln_value_10)
        val __kiln_value_14 = text()
        val __kiln_value_15 = kilnFn_4@{ value: String ->
    setText(value)
    kilnUi_flush()
}
        val __kiln_value_13 = listOf(kilnUiNode("Input", __kilnStyles, listOfNotNull(),
            value = __kiln_value_14,
            onInput = __kiln_value_15,
            children = emptyList(),
        ))
        addAll(__kiln_value_13)
        val __kiln_value_16 = run {
            val __kiln_value_17 = (count() == 1.0)
            if (kilnUiTruthy(__kiln_value_17)) return@run key(0) {
                val __kiln_value_18 = buildList<LayoutNode> {
                    val __kiln_value_20 = buildList<LayoutNode> {
                        val __kiln_value_21 = count()
                        addAll(kilnUiTextNodes(__kiln_value_21))
                    }
                    val __kiln_value_19 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_20,
                    ))
                    addAll(__kiln_value_19)
                }
                __kiln_value_18
            }
            val __kiln_value_22 = (count() == 2.0)
            if (kilnUiTruthy(__kiln_value_22)) return@run key(1) {
                val __kiln_value_23 = buildList<LayoutNode> {
                    val __kiln_value_25 = buildList<LayoutNode> {
                        val __kiln_value_26 = next()
                        addAll(kilnUiTextNodes(__kiln_value_26))
                    }
                    val __kiln_value_24 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_25,
                    ))
                    addAll(__kiln_value_24)
                }
                __kiln_value_23
            }
            val __kiln_value_28 = buildList<LayoutNode> {
                val __kiln_value_29 = __kiln_prop_label()
                addAll(kilnUiTextNodes(__kiln_value_29))
            }
            val __kiln_value_27 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                children = __kiln_value_28,
            ))
            __kiln_value_27
        }
        addAll(__kiln_value_16)
        val __kiln_value_31 = (count() > 0.0)
        val __kiln_value_30 = if (kilnUiTruthy(__kiln_value_31)) {
            val __kiln_value_32 = buildList<LayoutNode> {
                val __kiln_value_34 = buildList<LayoutNode> {
                    val __kiln_value_35 = next()
                    addAll(kilnUiTextNodes(__kiln_value_35))
                }
                val __kiln_value_33 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                    children = __kiln_value_34,
                ))
                addAll(__kiln_value_33)
            }
            __kiln_value_32
        } else {
            val __kiln_value_37 = buildList<LayoutNode> {
                val __kiln_value_38 = __kiln_prop_label()
                addAll(kilnUiTextNodes(__kiln_value_38))
            }
            val __kiln_value_36 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                children = __kiln_value_37,
            ))
            __kiln_value_36
        }
        addAll(__kiln_value_30)
        val __kiln_value_40 = count()
        val __kiln_value_39 = if (kilnUiTruthy(__kiln_value_40)) {
            key(kilnUiIdentity(__kiln_value_40)) {
                val __kiln_value_41 = buildList<LayoutNode> {
                    val __kiln_value_43 = buildList<LayoutNode> {
                        val __kiln_value_45 = __kiln_prop_image()
                        val __kiln_value_46 = __kiln_prop_label()
                        val __kiln_value_44 = listOf(kilnUiNode("Image", __kilnStyles, listOfNotNull(),
                            src = __kiln_value_45,
                            alt = __kiln_value_46,
                            children = emptyList(),
                        ))
                        addAll(__kiln_value_44)
                    }
                    val __kiln_value_42 = listOf(kilnUiNode("Overlay", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_43,
                    ))
                    addAll(__kiln_value_42)
                }
                __kiln_value_41
            }
        } else {
            emptyList()
        }
        addAll(__kiln_value_39)
        val __kiln_value_48 = buildList<LayoutNode> {
            val __kiln_value_50 = mutableListOf<Double>(1.0, 2.0)
            val __kiln_value_51 = { item: Double -> item }
            val __kiln_value_49 = if (__kiln_value_50.isNullOrEmpty()) {
                emptyList()
            } else {
                kilnUiFor(__kiln_value_50, { __item, __index -> __kiln_value_51(__item) }, fallback = {
                    emptyList()
                }) { __item, __index ->
                    val item = __item
                    val __kiln_value_53 = buildList<LayoutNode> {
                        val __kiln_value_54 = item()
                        addAll(kilnUiTextNodes(__kiln_value_54))
                    }
                    val __kiln_value_52 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_53,
                    ))
                    __kiln_value_52
                }
            }
            addAll(__kiln_value_49)
            val __kiln_value_56 = mutableListOf<Double>(5.0, 6.0)
            val __kiln_value_55 = if (__kiln_value_56.isNullOrEmpty()) {
                emptyList()
            } else {
                kilnUiFor(__kiln_value_56, { __item, __index -> kilnUiIdentity(__item) }, fallback = {
                    emptyList()
                }) { __item, __index ->
                    val item = __item()
                    val __kiln_value_58 = buildList<LayoutNode> {
                        val __kiln_value_59 = item
                        addAll(kilnUiTextNodes(__kiln_value_59))
                    }
                    val __kiln_value_57 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_58,
                    ))
                    __kiln_value_57
                }
            }
            addAll(__kiln_value_55)
            val __kiln_value_61 = mutableListOf<Double>(3.0, 4.0)
            val __kiln_value_60 = if (__kiln_value_61.isNullOrEmpty()) {
                emptyList()
            } else {
                kilnUiFor(__kiln_value_61, { __item, __index -> __index }, fallback = {
                    emptyList()
                }) { __item, __index ->
                    val item = __item
                    val index = __index()
                    val __kiln_value_63 = buildList<LayoutNode> {
                        val __kiln_value_64 = (item() + index)
                        addAll(kilnUiTextNodes(__kiln_value_64))
                    }
                    val __kiln_value_62 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_63,
                    ))
                    __kiln_value_62
                }
            }
            addAll(__kiln_value_60)
        }
        val __kiln_value_47 = listOf(kilnUiNode("Scroll", __kilnStyles, listOfNotNull(),
            children = __kiln_value_48,
        ))
        addAll(__kiln_value_47)
    }
    val __kiln_value_3 = listOf(kilnUiNode("FocusGroup", __kilnStyles, listOfNotNull(),
        children = __kiln_value_4,
    ))
    return __kiln_value_3
}
