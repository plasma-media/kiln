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
import androidx.compose.foundation.layout.FlexDirection as ComposeFlexDirection
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.animation.core.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.FirstBaseline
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
    KilnScreenHost { Ui_Trace(label = { __kiln_state_label.value }, record = record) }
}
@Composable
internal fun Ui_Trace(label: () -> String? = { null }, record: (String, Double) -> Unit, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_record = rememberUpdatedState(record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val __kiln_owner_1 = kilnUiOwner()
    val __kiln_prev_2 = __kiln_owner_1.enter()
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
    __kiln_owner_1.leave(__kiln_prev_2)
    FlexBox(modifier = modifier.kilnFocusGroup(), config = __kiln_flexCfg_1) {
        val __kiln_e_3 = "advance"
        val __kiln_e_4 = (__kiln_prop_label() ?: "")
        val __kiln_e_5 = {  log("focus", 1.0) }
        val __kiln_e_6 = {  log("blur", 1.0) }
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(id = __kiln_e_3, title = __kiln_e_4, onFocus = __kiln_e_5, onBlur = __kiln_e_6, onClick = advance), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_4, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
        val __kiln_e_7 = "noise"
        val __kiln_e_8 = (__kiln_prop_label() ?: "")
        val __kiln_e_9 = {  log("focus", 2.0) }
        val __kiln_e_10 = {  log("blur", 2.0) }
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(id = __kiln_e_7, title = __kiln_e_8, onFocus = __kiln_e_9, onBlur = __kiln_e_10, onClick = kilnFn_3@{
    setNoise(1.0)
    kilnUi_flush()
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_8, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
        val __kiln_e_11 = "effect"
        val __kiln_e_12 = (__kiln_prop_label() ?: "")
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(id = __kiln_e_11, title = __kiln_e_12, onClick = kilnFn_4@{
    setEffect({ old: Double -> (old + 1.0) })
    kilnUi_flush()
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_12, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
        val __kiln_e_13 = "branch"
        val __kiln_e_14 = (__kiln_prop_label() ?: "")
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(id = __kiln_e_13, title = __kiln_e_14, onClick = kilnFn_5@{
    setBranch({ old: Double -> (old + 1.0) })
    kilnUi_flush()
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_14, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
        val __kiln_e_15 = "close"
        val __kiln_e_16 = (__kiln_prop_label() ?: "")
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(id = __kiln_e_15, title = __kiln_e_16, onClick = kilnFn_6@{
    setBranch(0.0)
    kilnUi_flush()
}), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_16, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
        val __kiln_e_17 = "async"
        val __kiln_e_18 = (__kiln_prop_label() ?: "")
        val __kiln_async_19 = kilnUiAsyncHandler(kilnFn_7@{ signal: KilnAbortSignal ->
    log("started", 0.0)
    try {
        run { val __aw_8 = pending(signal); kotlinx.coroutines.yield(); __aw_8 }
        log("completed", 0.0)
    } finally {
        log("finished", 0.0)
    }
})
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(id = __kiln_e_17, title = __kiln_e_18, onClick = __kiln_async_19), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_18, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
        KilnScope {
            val __kiln_e_20 = branch()
            if (kilnUiTruthy(__kiln_e_20)) {
                key(kilnUiIdentity(__kiln_e_20)) {
                    val key = requireNotNull(__kiln_e_20)
                    kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceBranch(
                        record = __kiln_prop_record(),
                        value = { key },
                        modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) },
                    )
                }
            }
        }
        KilnScope {
            val __kiln_e_21 = rows()
            val __kiln_e_22 = { item: Double -> item }
            KilnFor(items = __kiln_e_21, selector = { __item, __index -> __kiln_e_22(__item) }, fallback = {
            }) { __item, __index ->
                val item = __item
                kiln.generated.m_screens.m_Trace_2e_tsx.Ui_TraceRow(
                    keyValue = { item() },
                    record = log,
                    modifier = Modifier.flex { shrink(0f); basis((80.0).dp); alignSelf(FlexAlignSelf.Start) },
                )
            }
        }
    }
}
@Composable
fun Screen_TraceBranch(record: (String, Double) -> Unit, value: Double) {
    val __kiln_state_value = rememberUpdatedState(value)
    KilnScreenHost { Ui_TraceBranch(record = record, value = { __kiln_state_value.value }) }
}
@Composable
internal fun Ui_TraceBranch(record: (String, Double) -> Unit, value: () -> Double, modifier: Modifier = Modifier) {
    val __kiln_state_record = rememberUpdatedState(record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val __kiln_state_value = rememberUpdatedState(value)
    val __kiln_prop_value = remember(__kiln_state_value) { { __kiln_state_value.value() } }
    val __kiln_owner_23 = kilnUiOwner()
    val __kiln_prev_24 = __kiln_owner_23.enter()
    val log: (String, Double) -> Unit = __kiln_prop_record()
    val value: Double = __kiln_prop_value()
    kilnUi_onCleanup({  log("branch", value) })
    __kiln_owner_23.leave(__kiln_prev_24)
    BasicText(text = kilnTextValue(__kiln_prop_value()), modifier = modifier, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
}
@Composable
internal fun Ui_TraceRow(keyValue: () -> Double, record: (String, Double) -> Unit, modifier: Modifier = Modifier) {
    val __kiln_state_keyValue = rememberUpdatedState(keyValue)
    val __kiln_prop_keyValue = remember(__kiln_state_keyValue) { { __kiln_state_keyValue.value() } }
    val __kiln_state_record = rememberUpdatedState(record)
    val __kiln_prop_record = remember(__kiln_state_record) { { __kiln_state_record.value } }
    val log: (String, Double) -> Unit = __kiln_prop_record()
    val __kiln_destr_5: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val clicks: () -> Double = __kiln_destr_5.first
    val setClicks: (Any?) -> Unit = __kiln_destr_5.second
    val __kiln_e_25 = kilnToString(__kiln_prop_keyValue())
    FlexBox(modifier = modifier.width((80.0).dp).height((40.0).dp).kilnButton(id = __kiln_e_25, onClick = kilnFn_9@{
    setClicks({ value: Double -> (value + 1.0) })
    kilnUi_flush()
    log("row", clicks())
}), config = __kiln_flexCfg_1) {
        BasicText(text = kilnTextValue(__kiln_prop_keyValue()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
    }
}

private val __kiln_flexCfg_1 = FlexBoxConfig { direction(ComposeFlexDirection.Row); alignItems(FlexAlignItems.Stretch) }
private val __kiln_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
