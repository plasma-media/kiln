@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Trace_2e_tsx

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import app.kiln.runtime.*
import androidx.compose.runtime.*
import kiln.generated.logic.m_model.m_pending.*

private val __kilnStyles = listOf<KilnUiRule>(
    KilnUiRule("kiln_c_4c8b92c3ea8c6376d3c3ff94", "base", mapOf(), mapOf("width" to "80px", "height" to "40px", "flex-shrink" to "0")),
)
@Composable
fun Screen_Trace(label: String? = null, record: (String, Double) -> Unit) {
    kilnUiMount { Ui_Trace({ label }, { record }) }
}
@Composable
internal fun Ui_Trace(__kiln_prop_label: () -> String? = { null }, __kiln_prop_record: () -> (String, Double) -> Unit): List<LayoutNode> {
    val __kiln_value_1 = kilnUiOwner()
    val __kiln_value_2 = __kiln_value_1.enter()
    val log: (String, Double) -> Unit = __kiln_prop_record()
    val __kiln_destr_1: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val value: () -> Double = __kiln_destr_1.first
    val setValue: (Any?) -> Unit = __kiln_destr_1.second
    val __kiln_destr_2: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val effect: () -> Double = __kiln_destr_2.first
    val setEffect: (Any?) -> Unit = __kiln_destr_2.second
    val __kiln_destr_3: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val branch: () -> Double = __kiln_destr_3.first
    val setBranch: (Any?) -> Unit = __kiln_destr_3.second
    val __kiln_destr_4: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val noise: () -> Double = __kiln_destr_4.first
    val setNoise: (Any?) -> Unit = __kiln_destr_4.second
    val twice: () -> Double = kilnUi_createMemo({  (value() * 2.0) })
    val rows: () -> MutableList<Double> = kilnUi_createMemo({  (if ((value() == 0.0)) (mutableListOf<Double>(0.0, 9.0)) else (mutableListOf<Double>(9.0, value()))) })
    kilnUi_createEffect({  (effect() + kilnUi_untrack(noise)) }, kilnFn_1@{ current: Double ->
    log("apply", current)
    return@kilnFn_1 {  log("cleanup", current) }
})
    kilnUi_onCleanup({  log("screen", 0.0) })
    val advance: () -> Unit = kilnFn_2@{
    setValue({ old: Double -> (old + 1.0) })
    setValue({ old: Double -> (old * 2.0) })
    log("before", value())
    kilnUi_flush()
    log("after", twice())
}
    __kiln_value_1.leave(__kiln_value_2)
    val __kiln_value_4 = buildList<LayoutNode> {
        val __kiln_value_6 = "advance"
        val __kiln_value_7 = (__kiln_prop_label() ?: "")
        val __kiln_value_8 = advance
        val __kiln_value_9 = {  log("focus", 1.0) }
        val __kiln_value_10 = {  log("blur", 1.0) }
        val __kiln_value_5 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            id = __kiln_value_6,
            title = __kiln_value_7,
            onClick = __kiln_value_8,
            onFocus = __kiln_value_9,
            onBlur = __kiln_value_10,
            children = emptyList(),
        ))
        addAll(__kiln_value_5)
        val __kiln_value_12 = "noise"
        val __kiln_value_13 = (__kiln_prop_label() ?: "")
        val __kiln_value_14 = kilnFn_3@{
    setNoise(1.0)
    kilnUi_flush()
}
        val __kiln_value_15 = {  log("focus", 2.0) }
        val __kiln_value_16 = {  log("blur", 2.0) }
        val __kiln_value_11 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            id = __kiln_value_12,
            title = __kiln_value_13,
            onClick = __kiln_value_14,
            onFocus = __kiln_value_15,
            onBlur = __kiln_value_16,
            children = emptyList(),
        ))
        addAll(__kiln_value_11)
        val __kiln_value_18 = "effect"
        val __kiln_value_19 = (__kiln_prop_label() ?: "")
        val __kiln_value_20 = kilnFn_4@{
    setEffect({ old: Double -> (old + 1.0) })
    kilnUi_flush()
}
        val __kiln_value_17 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            id = __kiln_value_18,
            title = __kiln_value_19,
            onClick = __kiln_value_20,
            children = emptyList(),
        ))
        addAll(__kiln_value_17)
        val __kiln_value_22 = "branch"
        val __kiln_value_23 = (__kiln_prop_label() ?: "")
        val __kiln_value_24 = kilnFn_5@{
    setBranch({ old: Double -> (old + 1.0) })
    kilnUi_flush()
}
        val __kiln_value_21 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            id = __kiln_value_22,
            title = __kiln_value_23,
            onClick = __kiln_value_24,
            children = emptyList(),
        ))
        addAll(__kiln_value_21)
        val __kiln_value_26 = "close"
        val __kiln_value_27 = (__kiln_prop_label() ?: "")
        val __kiln_value_28 = kilnFn_6@{
    setBranch(0.0)
    kilnUi_flush()
}
        val __kiln_value_25 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            id = __kiln_value_26,
            title = __kiln_value_27,
            onClick = __kiln_value_28,
            children = emptyList(),
        ))
        addAll(__kiln_value_25)
        val __kiln_value_30 = "async"
        val __kiln_value_31 = (__kiln_prop_label() ?: "")
        val __kiln_value_32 = kilnUiAsyncHandler(kilnFn_7@{ signal: KilnAbortSignal ->
    log("started", 0.0)
    try {
        run { val __aw_8 = pending(signal); kotlinx.coroutines.yield(); __aw_8 }
        log("completed", 0.0)
    } finally {
        log("finished", 0.0)
    }
})
        val __kiln_value_29 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull(),
            id = __kiln_value_30,
            title = __kiln_value_31,
            onClick = __kiln_value_32,
            children = emptyList(),
        ))
        addAll(__kiln_value_29)
        val __kiln_value_34 = branch()
        val __kiln_value_33 = if (kilnUiTruthy(__kiln_value_34)) {
            key(kilnUiIdentity(__kiln_value_34)) {
                val key = requireNotNull(__kiln_value_34)
                val __kiln_value_35 = kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceBranch(
                    __kiln_prop_record = { __kiln_prop_record() },
                    __kiln_prop_value = { key },
                )
                __kiln_value_35
            }
        } else {
            emptyList()
        }
        addAll(__kiln_value_33)
        val __kiln_value_37 = rows()
        val __kiln_value_38 = { item: Double -> item }
        val __kiln_value_36 = if (__kiln_value_37.isNullOrEmpty()) {
            emptyList()
        } else {
            kilnUiFor(__kiln_value_37, { __item, __index -> __kiln_value_38(__item) }, fallback = {
                emptyList()
            }) { __item, __index ->
                val item = __item
                val __kiln_value_39 = kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceRow(
                    __kiln_prop_keyValue = { item() },
                    __kiln_prop_record = { log },
                )
                __kiln_value_39
            }
        }
        addAll(__kiln_value_36)
    }
    val __kiln_value_3 = listOf(kilnUiNode("FocusGroup", __kilnStyles, listOfNotNull(),
        children = __kiln_value_4,
    ))
    return __kiln_value_3
}
@Composable
fun Screen_TraceBranch(record: (String, Double) -> Unit, value: Double) {
    kilnUiMount { Ui_TraceBranch({ record }, { value }) }
}
@Composable
internal fun Ui_TraceBranch(__kiln_prop_record: () -> (String, Double) -> Unit, __kiln_prop_value: () -> Double): List<LayoutNode> {
    val __kiln_value_40 = kilnUiOwner()
    val __kiln_value_41 = __kiln_value_40.enter()
    val log: (String, Double) -> Unit = __kiln_prop_record()
    val value: Double = __kiln_prop_value()
    kilnUi_onCleanup({  log("branch", value) })
    __kiln_value_40.leave(__kiln_value_41)
    val __kiln_value_43 = buildList<LayoutNode> {
        val __kiln_value_44 = __kiln_prop_value()
        addAll(kilnUiTextNodes(__kiln_value_44))
    }
    val __kiln_value_42 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
        children = __kiln_value_43,
    ))
    return __kiln_value_42
}
@Composable
internal fun Ui_TraceRow(__kiln_prop_keyValue: () -> Double, __kiln_prop_record: () -> (String, Double) -> Unit): List<LayoutNode> {
    val log: (String, Double) -> Unit = __kiln_prop_record()
    val __kiln_destr_5: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val clicks: () -> Double = __kiln_destr_5.first
    val setClicks: (Any?) -> Unit = __kiln_destr_5.second
    val __kiln_value_46 = kilnToString(__kiln_prop_keyValue())
    val __kiln_value_47 = kilnFn_9@{
    setClicks({ value: Double -> (value + 1.0) })
    kilnUi_flush()
    log("row", clicks())
}
    val __kiln_value_48 = buildList<LayoutNode> {
        val __kiln_value_50 = buildList<LayoutNode> {
            val __kiln_value_51 = __kiln_prop_keyValue()
            addAll(kilnUiTextNodes(__kiln_value_51))
        }
        val __kiln_value_49 = listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull(),
            children = __kiln_value_50,
        ))
        addAll(__kiln_value_49)
    }
    val __kiln_value_45 = listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull("kiln_c_4c8b92c3ea8c6376d3c3ff94"),
        id = __kiln_value_46,
        onClick = __kiln_value_47,
        children = __kiln_value_48,
    ))
    return __kiln_value_45
}
