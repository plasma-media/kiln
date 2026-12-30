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
import kiln.generated.logic.m_model.m_pending.pending as u_pending

@Composable
fun Screen_Trace(label: String? = null, record: (String, Double) -> Unit) {
    val __kiln_state_label = app.kiln.runtime.kilnUiSource(label)
    app.kiln.runtime.KilnScreenHost { Ui_Trace(u_label = __kiln_state_label, u_record = record, modifier = androidx.compose.ui.Modifier.fillMaxWidth()) }
}
@Composable
internal fun Ui_Trace(u_label: () -> String? = { null }, u_record: (String, Double) -> Unit, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(u_label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_record = rememberUpdatedState(u_record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val __kiln_owner_1 = kilnUiOwner()
    val __kiln_prev_2 = __kiln_owner_1.enter()
    val u_log: (String, Double) -> Unit = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_record() }) } }
    val __kiln_destr_1: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val u_value: () -> Double = __kiln_destr_1.first
    val u_setValue: (Any?) -> Unit = __kiln_destr_1.second
    val __kiln_destr_2: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val u_effect: () -> Double = __kiln_destr_2.first
    val u_setEffect: (Any?) -> Unit = __kiln_destr_2.second
    val __kiln_destr_3: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val u_branch: () -> Double = __kiln_destr_3.first
    val u_setBranch: (Any?) -> Unit = __kiln_destr_3.second
    val __kiln_destr_4: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val u_noise: () -> Double = __kiln_destr_4.first
    val u_setNoise: (Any?) -> Unit = __kiln_destr_4.second
    val u_twice: () -> Double = kilnUi_createMemo({  (u_value() * 2.0) })
    val u_rows: () -> MutableList<Double> = kilnUi_createMemo({  (if ((u_value() == 0.0)) (mutableListOf<Double>(0.0, 9.0)) else (mutableListOf<Double>(9.0, u_value()))) })
    kilnUi_createEffect({  (u_effect() + kilnUi_untrack(u_noise)) }, kilnFn_1@{ u_current: Double ->
    u_log("apply", u_current)
    return@kilnFn_1 {  u_log("cleanup", u_current); Unit }
})
    kilnUi_onCleanup({  u_log("screen", 0.0); Unit })
    val u_advance: () -> Unit = kilnFn_2@{
    u_setValue({ u_old: Double -> (u_old + 1.0) })
    u_setValue({ u_old: Double -> (u_old * 2.0) })
    u_log("before", u_value())
    kilnUi_flush()
    u_log("after", u_twice())
    Unit
}
    __kiln_owner_1.leave(__kiln_prev_2)
    if (!kilnUiMemosReady(u_rows)) return
    KilnFlex(modifier = modifier.kilnFocusGroup(), style = __kilnK_flexStyle_1) {
        KilnScope {
            val __kiln_e_3 = "advance"
            val __kiln_e_4 = {  u_log("focus", 1.0); Unit }
            val __kiln_e_5 = {  u_log("blur", 1.0); Unit }
            Box(modifier = Modifier.kilnButton(id = __kiln_e_3, onFocus = __kiln_e_4, onBlur = __kiln_e_5, onClick = u_advance), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
        KilnScope {
            val __kiln_e_6 = "noise"
            val __kiln_e_7 = {  u_log("focus", 2.0); Unit }
            val __kiln_e_8 = {  u_log("blur", 2.0); Unit }
            Box(modifier = Modifier.kilnButton(id = __kiln_e_6, onFocus = __kiln_e_7, onBlur = __kiln_e_8, onClick = kilnFn_3@{
    u_setNoise(1.0)
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
        KilnScope {
            val __kiln_e_9 = "effect"
            Box(modifier = Modifier.kilnButton(id = __kiln_e_9, onClick = kilnFn_4@{
    u_setEffect({ u_old: Double -> (u_old + 1.0) })
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
        KilnScope {
            val __kiln_e_10 = "branch"
            Box(modifier = Modifier.kilnButton(id = __kiln_e_10, onClick = kilnFn_5@{
    u_setBranch({ u_old: Double -> (u_old + 1.0) })
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
        KilnScope {
            val __kiln_e_11 = "close"
            Box(modifier = Modifier.kilnButton(id = __kiln_e_11, onClick = kilnFn_6@{
    u_setBranch(0.0)
    kilnUi_flush()
    Unit
}), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
        KilnScope {
            val __kiln_e_12 = "async"
            val __kiln_async_13 = kilnUiAsyncHandler(kilnFn_7@{ u_signal: KilnAbortSignal ->
    u_log("started", 0.0)
    try {
        run { val __aw_8 = u_pending(u_signal); kotlinx.coroutines.yield(); __aw_8 }
        u_log("completed", 0.0)
    } finally {
        u_log("finished", 0.0)
    }
    Unit
})
            Box(modifier = Modifier.kilnButton(id = __kiln_e_12, onClick = __kiln_async_13), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue((__kiln_prop_label() ?: "")), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
        KilnScope {
            val __kiln_e_14 = u_branch()
            if (kilnUiTruthy(__kiln_e_14)) {
                key(kilnUiIdentity(__kiln_e_14)) {
                    val u_key = requireNotNull(__kiln_e_14)
                    kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceBranch(
                        u_record = __kiln_prop_record(),
                        u_value = { u_key },
                    )
                }
            }
        }
        val __kiln_row_15: @Composable (() -> Double, () -> Double) -> Unit = { __item, __index ->
            val u_item = __item
            kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceRow(
                u_keyValue = { u_item() },
                u_record = u_log,
                modifier = Modifier.kilnFlexItem(__kilnK_item_3),
            )
        }
        KilnScope {
            val __kiln_e_16 = u_rows()
            val __kiln_e_17 = { u_item: Double -> u_item }
            KilnFor(items = __kiln_e_16, selector = { __item, __index -> __kiln_e_17(__item) }, fallback = {
            }, content = __kiln_row_15)
        }
    }
}
@Composable
fun Screen_TraceBranch(record: (String, Double) -> Unit, value: Double) {
    val __kiln_state_value = app.kiln.runtime.kilnUiSource(value)
    app.kiln.runtime.KilnScreenHost { Ui_TraceBranch(u_record = record, u_value = __kiln_state_value, modifier = androidx.compose.ui.Modifier.fillMaxWidth()) }
}
@Composable
internal fun Ui_TraceBranch(u_record: (String, Double) -> Unit, u_value: () -> Double, modifier: Modifier = Modifier) {
    val __kiln_state_record = rememberUpdatedState(u_record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val __kiln_state_value = rememberUpdatedState(u_value)
    val __kiln_prop_value = remember(__kiln_state_value) { { __kiln_state_value.value() } }
    val __kiln_owner_18 = kilnUiOwner()
    val __kiln_prev_19 = __kiln_owner_18.enter()
    val u_log: (String, Double) -> Unit = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_record() }) } }
    val u_value: Double = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_value() }) } }
    kilnUi_onCleanup({  u_log("branch", u_value); Unit })
    __kiln_owner_18.leave(__kiln_prev_19)
    BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_value()), preLine = false, uppercase = false), modifier = modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
}
@Composable
internal fun Ui_TraceRow(u_keyValue: () -> Double, u_record: (String, Double) -> Unit, modifier: Modifier = Modifier) {
    val __kiln_state_keyValue = rememberUpdatedState(u_keyValue)
    val __kiln_prop_keyValue = remember(__kiln_state_keyValue) { { __kiln_state_keyValue.value() } }
    val __kiln_state_record = rememberUpdatedState(u_record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val u_log: (String, Double) -> Unit = remember { kilnUi_untrack { kilnUi_untrack({  __kiln_prop_record() }) } }
    val __kiln_destr_5: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val u_clicks: () -> Double = __kiln_destr_5.first
    val u_setClicks: (Any?) -> Unit = __kiln_destr_5.second
    KilnFlexFrame({ __kiln_content_20 ->
        val __kiln_e_21 = kilnToString(__kiln_prop_keyValue())
        KilnFlex(modifier = modifier.width((80.0).dp).height((40.0).dp).kilnButton(id = __kiln_e_21, onClick = kilnFn_9@{
    u_setClicks({ u_value: Double -> (u_value + 1.0) })
    kilnUi_flush()
    u_log("row", u_clicks())
    Unit
}), style = __kilnK_flexStyle_1, content = __kiln_content_20)
    }) {
        BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_keyValue()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
    }
}

private val __kilnK_flexStyle_1 = KilnFlexStyle()
private val __kilnK_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
private val __kilnK_item_3 = KilnFlexItem(shrink = 0.0, basis = 80.0, width = 80.0, height = 40.0)
