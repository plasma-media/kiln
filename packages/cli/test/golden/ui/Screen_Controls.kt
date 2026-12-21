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
    kilnUiMount(Ui_Controls({ label }, { image }))
}
@Composable
internal fun Ui_Controls(__kiln_prop_label: () -> String, __kiln_prop_image: () -> String): List<LayoutNode> {
    val __kiln_value_1 = kilnUiOwner()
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
    __kiln_value_1.cleanup(5, kilnFn_3@{

})
    val __kiln_value_3 = buildList<LayoutNode> {
        val __kiln_value_4 = kiln.generated.m_screens.m_Label_2e_tsx.Ui_Label(
            __kiln_prop_label = { __kiln_prop_label() },
            __kiln_prop_children = {
                val __kiln_value_5 = buildList<LayoutNode> {
                    val __kiln_value_7 = buildList<LayoutNode> {
                        val __kiln_value_8 = next()
                        addAll(kilnUiTextNodes(__kiln_value_8))
                    }
                    val __kiln_value_6 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_7,
                    ))
                    addAll(__kiln_value_6)
                }
                __kiln_value_5
            },
        )
        addAll(__kiln_value_4)
        val __kiln_value_10 = change
        val __kiln_value_11 = __kiln_prop_label()
        val __kiln_value_9 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            onClick = __kiln_value_10,
            title = __kiln_value_11,
            children = emptyList(),
        ))
        addAll(__kiln_value_9)
        val __kiln_value_13 = text()
        val __kiln_value_14 = kilnFn_4@{ value: String ->
    setText(value)
    kilnUi_flush()
}
        val __kiln_value_12 = listOf(kilnUiNode("Input", __kilnStyles, listOfNotNull(),
            value = __kiln_value_13,
            onInput = __kiln_value_14,
            children = emptyList(),
        ))
        addAll(__kiln_value_12)
        val __kiln_value_15 = run {
            val __kiln_value_16 = (count() == 1.0)
            if (kilnUiTruthy(__kiln_value_16)) return@run key(0) {
                val __kiln_value_17 = buildList<LayoutNode> {
                    val __kiln_value_19 = buildList<LayoutNode> {
                        val __kiln_value_20 = count()
                        addAll(kilnUiTextNodes(__kiln_value_20))
                    }
                    val __kiln_value_18 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_19,
                    ))
                    addAll(__kiln_value_18)
                }
                __kiln_value_17
            }
            val __kiln_value_21 = (count() == 2.0)
            if (kilnUiTruthy(__kiln_value_21)) return@run key(1) {
                val __kiln_value_22 = buildList<LayoutNode> {
                    val __kiln_value_24 = buildList<LayoutNode> {
                        val __kiln_value_25 = next()
                        addAll(kilnUiTextNodes(__kiln_value_25))
                    }
                    val __kiln_value_23 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_24,
                    ))
                    addAll(__kiln_value_23)
                }
                __kiln_value_22
            }
            val __kiln_value_27 = buildList<LayoutNode> {
                val __kiln_value_28 = __kiln_prop_label()
                addAll(kilnUiTextNodes(__kiln_value_28))
            }
            val __kiln_value_26 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                children = __kiln_value_27,
            ))
            __kiln_value_26
        }
        addAll(__kiln_value_15)
        val __kiln_value_30 = (count() > 0.0)
        val __kiln_value_29 = if (kilnUiTruthy(__kiln_value_30)) {
            val __kiln_value_31 = buildList<LayoutNode> {
                val __kiln_value_33 = buildList<LayoutNode> {
                    val __kiln_value_34 = next()
                    addAll(kilnUiTextNodes(__kiln_value_34))
                }
                val __kiln_value_32 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                    children = __kiln_value_33,
                ))
                addAll(__kiln_value_32)
            }
            __kiln_value_31
        } else {
            val __kiln_value_36 = buildList<LayoutNode> {
                val __kiln_value_37 = __kiln_prop_label()
                addAll(kilnUiTextNodes(__kiln_value_37))
            }
            val __kiln_value_35 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                children = __kiln_value_36,
            ))
            __kiln_value_35
        }
        addAll(__kiln_value_29)
        val __kiln_value_39 = count()
        val __kiln_value_38 = if (kilnUiTruthy(__kiln_value_39)) {
            key(kilnUiIdentity(__kiln_value_39)) {
                val __kiln_value_40 = buildList<LayoutNode> {
                    val __kiln_value_42 = buildList<LayoutNode> {
                        val __kiln_value_44 = __kiln_prop_image()
                        val __kiln_value_45 = __kiln_prop_label()
                        val __kiln_value_43 = listOf(kilnUiNode("Image", __kilnStyles, listOfNotNull(),
                            src = __kiln_value_44,
                            alt = __kiln_value_45,
                            children = emptyList(),
                        ))
                        addAll(__kiln_value_43)
                    }
                    val __kiln_value_41 = listOf(kilnUiNode("Overlay", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_42,
                    ))
                    addAll(__kiln_value_41)
                }
                __kiln_value_40
            }
        } else {
            emptyList()
        }
        addAll(__kiln_value_38)
        val __kiln_value_47 = buildList<LayoutNode> {
            val __kiln_value_49 = mutableListOf<Double>(1.0, 2.0)
            val __kiln_value_50 = { item: Double -> item }
            val __kiln_value_48 = if (__kiln_value_49.isNullOrEmpty()) {
                emptyList()
            } else {
                kilnUiFor(__kiln_value_49, { __item, __index -> __kiln_value_50(__item) }, fallback = {
                    emptyList()
                }) { __item, __index ->
                    val item = __item
                    val __kiln_value_52 = buildList<LayoutNode> {
                        val __kiln_value_53 = item()
                        addAll(kilnUiTextNodes(__kiln_value_53))
                    }
                    val __kiln_value_51 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_52,
                    ))
                    __kiln_value_51
                }
            }
            addAll(__kiln_value_48)
            val __kiln_value_55 = mutableListOf<Double>(5.0, 6.0)
            val __kiln_value_54 = if (__kiln_value_55.isNullOrEmpty()) {
                emptyList()
            } else {
                kilnUiFor(__kiln_value_55, { __item, __index -> kilnUiIdentity(__item) }, fallback = {
                    emptyList()
                }) { __item, __index ->
                    val item = __item()
                    val __kiln_value_57 = buildList<LayoutNode> {
                        val __kiln_value_58 = item
                        addAll(kilnUiTextNodes(__kiln_value_58))
                    }
                    val __kiln_value_56 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_57,
                    ))
                    __kiln_value_56
                }
            }
            addAll(__kiln_value_54)
            val __kiln_value_60 = mutableListOf<Double>(3.0, 4.0)
            val __kiln_value_59 = if (__kiln_value_60.isNullOrEmpty()) {
                emptyList()
            } else {
                kilnUiFor(__kiln_value_60, { __item, __index -> __index }, fallback = {
                    emptyList()
                }) { __item, __index ->
                    val item = __item
                    val index = __index()
                    val __kiln_value_62 = buildList<LayoutNode> {
                        val __kiln_value_63 = (item() + index)
                        addAll(kilnUiTextNodes(__kiln_value_63))
                    }
                    val __kiln_value_61 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
                        children = __kiln_value_62,
                    ))
                    __kiln_value_61
                }
            }
            addAll(__kiln_value_59)
        }
        val __kiln_value_46 = listOf(kilnUiNode("Scroll", __kilnStyles, listOfNotNull(),
            children = __kiln_value_47,
        ))
        addAll(__kiln_value_46)
    }
    val __kiln_value_2 = listOf(kilnUiNode("FocusGroup", __kilnStyles, listOfNotNull(),
        children = __kiln_value_3,
    ))
    return __kiln_value_2
}
