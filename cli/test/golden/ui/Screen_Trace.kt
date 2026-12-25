@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Trace_2e_tsx

import app.kiln.logic.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import app.kiln.runtime.*
import androidx.compose.runtime.*
import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.animation.core.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.LayoutDirection as ComposeLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kiln.generated.logic.m_model.m_pending.*

@Composable
fun Screen_Trace(label: String? = null, record: (String, Double) -> Unit) {
    val __kiln_state_label = rememberUpdatedState(label)
    KilnScreenHost { Ui_Trace(label = { __kiln_state_label.value }, record = record, modifier = Modifier.fillMaxWidth()) }
}
@Composable
internal fun Ui_Trace(label: () -> String? = { null }, record: (String, Double) -> Unit, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_record = rememberUpdatedState(record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val __kiln_owner_1 = kilnUiOwner()
    val __kiln_prev_2 = __kiln_owner_1.enter()
    val log: (String, Double) -> Unit = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_record() }) } }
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
    return@kilnFn_1 {  log("cleanup", current); Unit }
})
    kilnUi_onCleanup({  log("screen", 0.0); Unit })
    val advance: () -> Unit = kilnFn_2@{
    setValue({ old: Double -> (old + 1.0) })
    setValue({ old: Double -> (old * 2.0) })
    log("before", value())
    kilnUi_flush()
    log("after", twice())
    Unit
}
    __kiln_owner_1.leave(__kiln_prev_2)
    KilnFlex(modifier = modifier.kilnFocusGroup(), style = __kiln_flexStyle_1) {
        val __kiln_e_3 = "advance"
        val __kiln_e_4 = {  log("focus", 1.0); Unit }
        val __kiln_e_5 = {  log("blur", 1.0); Unit }
        Box(modifier = Modifier.kilnButton(id = __kiln_e_3, onFocus = __kiln_e_4, onBlur = __kiln_e_5, onClick = advance), contentAlignment = Alignment.TopStart) {
            BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kiln_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
        }
        val __kiln_e_6 = "noise"
        val __kiln_e_7 = {  log("focus", 2.0); Unit }
        val __kiln_e_8 = {  log("blur", 2.0); Unit }
        Box(modifier = Modifier.kilnButton(id = __kiln_e_6, onFocus = __kiln_e_7, onBlur = __kiln_e_8, onClick = kilnFn_3@{
    setNoise(1.0)
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kiln_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
        }
        val __kiln_e_9 = "effect"
        Box(modifier = Modifier.kilnButton(id = __kiln_e_9, onClick = kilnFn_4@{
    setEffect({ old: Double -> (old + 1.0) })
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kiln_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
        }
        val __kiln_e_10 = "branch"
        Box(modifier = Modifier.kilnButton(id = __kiln_e_10, onClick = kilnFn_5@{
    setBranch({ old: Double -> (old + 1.0) })
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kiln_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
        }
        val __kiln_e_11 = "close"
        Box(modifier = Modifier.kilnButton(id = __kiln_e_11, onClick = kilnFn_6@{
    setBranch(0.0)
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kiln_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
        }
        val __kiln_e_12 = "async"
        val __kiln_async_13 = kilnUiAsyncHandler(kilnFn_7@{ signal: KilnAbortSignal ->
    log("started", 0.0)
    try {
        run { val __aw_8 = pending(signal); kotlinx.coroutines.yield(); __aw_8 }
        log("completed", 0.0)
    } finally {
        log("finished", 0.0)
    }
    Unit
})
        Box(modifier = Modifier.kilnButton(id = __kiln_e_12, onClick = __kiln_async_13), contentAlignment = Alignment.TopStart) {
            BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kiln_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
        }
        KilnScope {
            val __kiln_e_14 = branch()
            if (kilnUiTruthy(__kiln_e_14)) {
                key(kilnUiIdentity(__kiln_e_14)) {
                    val key = requireNotNull(__kiln_e_14)
                    kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceBranch(
                        record = __kiln_prop_record(),
                        value = { key },
                    )
                }
            }
        }
        KilnScope {
            val __kiln_e_15 = rows()
            val __kiln_e_16 = { item: Double -> item }
            KilnFor(items = __kiln_e_15, selector = { __item, __index -> __kiln_e_16(__item) }, fallback = {
            }) { __item, __index ->
                val item = __item
                kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceRow(
                    keyValue = { item() },
                    record = log,
                    modifier = Modifier.kilnFlexItem(__kiln_item_3),
                )
            }
        }
    }
}
@Composable
fun Screen_TraceBranch(record: (String, Double) -> Unit, value: Double) {
    val __kiln_state_value = rememberUpdatedState(value)
    KilnScreenHost { Ui_TraceBranch(record = record, value = { __kiln_state_value.value }, modifier = Modifier.fillMaxWidth()) }
}
@Composable
internal fun Ui_TraceBranch(record: (String, Double) -> Unit, value: () -> Double, modifier: Modifier = Modifier) {
    val __kiln_state_record = rememberUpdatedState(record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val __kiln_state_value = rememberUpdatedState(value)
    val __kiln_prop_value = remember(__kiln_state_value) { { __kiln_state_value.value() } }
    val __kiln_owner_17 = kilnUiOwner()
    val __kiln_prev_18 = __kiln_owner_17.enter()
    val log: (String, Double) -> Unit = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_record() }) } }
    val value: Double = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_value() }) } }
    kilnUi_onCleanup({  log("branch", value); Unit })
    __kiln_owner_17.leave(__kiln_prev_18)
    BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_value()), preLine = false, uppercase = false), modifier = modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kiln_text_2, declared = 0))
}
@Composable
internal fun Ui_TraceRow(keyValue: () -> Double, record: (String, Double) -> Unit, modifier: Modifier = Modifier) {
    val __kiln_state_keyValue = rememberUpdatedState(keyValue)
    val __kiln_prop_keyValue = remember(__kiln_state_keyValue) { { __kiln_state_keyValue.value() } }
    val __kiln_state_record = rememberUpdatedState(record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val log: (String, Double) -> Unit = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_record() }) } }
    val __kiln_destr_5: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val clicks: () -> Double = __kiln_destr_5.first
    val setClicks: (Any?) -> Unit = __kiln_destr_5.second
    val __kiln_e_19 = kilnToString(__kiln_prop_keyValue())
    KilnFlex(modifier = modifier.width((80.0).dp).height((40.0).dp).kilnButton(id = __kiln_e_19, onClick = kilnFn_9@{
    setClicks({ value: Double -> (value + 1.0) })
    kilnUi_flush()
    log("row", clicks())
    Unit
}), style = __kiln_flexStyle_1) {
        BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_keyValue()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kiln_text_2, declared = 0))
    }
}

private val __kiln_flexStyle_1 = KilnFlexStyle()
private val __kiln_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
private val __kiln_item_3 = KilnFlexItem(shrink = 0.0, basis = 80.0, width = 80.0, height = 40.0)
