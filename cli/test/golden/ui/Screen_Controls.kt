@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Controls_2e_tsx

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
import kiln.generated.logic.m_model.m_increment.increment as u_increment

@Composable
fun Screen_Controls(label: String, image: String) {
    val __kiln_state_label = app.kiln.runtime.kilnUiSource(label)
    val __kiln_state_image = app.kiln.runtime.kilnUiSource(image)
    app.kiln.runtime.KilnScreenHost { Ui_Controls(u_label = __kiln_state_label, u_image = __kiln_state_image, modifier = androidx.compose.ui.Modifier.fillMaxWidth()) }
}
@Composable
internal fun Ui_Controls(u_label: () -> String, u_image: () -> String, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(u_label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_image = rememberUpdatedState(u_image)
    val __kiln_prop_image = remember(__kiln_state_image) { { __kiln_state_image.value() } }
    val __kiln_owner_1 = kilnUiOwner()
    val __kiln_prev_2 = __kiln_owner_1.enter()
    val __kiln_destr_1: Pair<() -> Double, (Any?) -> Unit> = kilnUi_createSignal(0.0)
    val u_count: () -> Double = __kiln_destr_1.first
    val u_setCount: (Any?) -> Unit = __kiln_destr_1.second
    val __kiln_destr_2: Pair<() -> String, (Any?) -> Unit> = kilnUi_createSignal("")
    val u_text: () -> String = __kiln_destr_2.first
    val u_setText: (Any?) -> Unit = __kiln_destr_2.second
    val u_next: () -> Double = kilnUi_createMemo({  u_increment(u_count()) })
    val u_change: () -> Unit = kilnFn_1@{
    u_setCount({ u_value: Double -> u_increment(u_value) })
    kilnUi_flush()
    Unit
}
    kilnUi_createEffect({  u_count() }, kilnFn_2@{ u_value: Double ->
    kilnUi_untrack({  u_value })
})
    kilnUi_onCleanup(kilnFn_3@{
    Unit
})
    __kiln_owner_1.leave(__kiln_prev_2)
    Box(modifier = modifier.kilnFocusGroup(), propagateMinConstraints = true) {
        KilnFlex(modifier = Modifier, style = __kilnK_flexStyle_1) {
            kiln.generated.m_screens.m_Label_2e_tsx.Ui_Label(
                u_label = { __kiln_prop_label() },
                u_children = {
                    if (kilnUiMemosReady(u_next)) {
                        KilnScope {
                            BasicText(text = kilnCollapseWhitespace(kilnTextValue(u_next()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                        }
                    }
                },
            )
            KilnScope {
                Box(modifier = Modifier.kilnButton(onClick = u_change), contentAlignment = Alignment.TopStart) {
                    BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_label()), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
                }
            }
            KilnScope {
                val __kiln_e_3 = u_text()
                val __kiln_e_4 = kilnFn_4@{ u_value: String ->
    u_setText(u_value)
    kilnUi_flush()
    Unit
}
                KilnInput(value = __kiln_e_3, onInput = __kiln_e_4, onSubmit = null, placeholder = null, disabled = kilnUiTruthy(false), modifier = Modifier, textStyle = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
            }
            KilnScope {
                if (kilnUiTruthy((u_count() == 1.0))) {
                    key(0) {
                        BasicText(text = kilnCollapseWhitespace(kilnTextValue(u_count()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                    }
                } else if (kilnUiTruthy((u_count() == 2.0))) {
                    key(1) {
                        if (kilnUiMemosReady(u_next)) {
                            BasicText(text = kilnCollapseWhitespace(kilnTextValue(u_next()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                        }
                    }
                } else {
                    BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_label()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                }
            }
            KilnScope {
                val __kiln_e_5 = (u_count() > 0.0)
                if (kilnUiTruthy(__kiln_e_5)) {
                    if (kilnUiMemosReady(u_next)) {
                        BasicText(text = kilnCollapseWhitespace(kilnTextValue(u_next()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                    }
                } else {
                    BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_label()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                }
            }
            KilnScrollViewport(horizontal = false) {
                KilnFlex(modifier = Modifier.kilnFlexItem(__kilnK_item_3).clipToBounds().kilnScroll(horizontal = false), style = __kilnK_flexStyle_1) {
                    val __kiln_row_6: @Composable (() -> Double, () -> Double) -> Unit = { __item, __index ->
                        val u_item = __item
                        BasicText(text = kilnCollapseWhitespace(kilnTextValue(u_item()), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                    }
                    KilnScope {
                        val __kiln_e_7 = mutableListOf<Double>(1.0, 2.0)
                        val __kiln_e_8 = { u_item: Double -> u_item }
                        KilnFor(items = __kiln_e_7, selector = { __item, __index -> __kiln_e_8(__item) }, fallback = {
                        }, content = __kiln_row_6)
                    }
                    val __kiln_row_9: @Composable (() -> Double, () -> Double) -> Unit = { __item, __index ->
                        val u_item = __item()
                        BasicText(text = kilnCollapseWhitespace(kilnTextValue(u_item), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                    }
                    KilnScope {
                        val __kiln_e_10 = mutableListOf<Double>(5.0, 6.0)
                        KilnFor(items = __kiln_e_10, selector = { __item, __index -> kilnUiIdentity(__item) }, fallback = {
                        }, content = __kiln_row_9)
                    }
                    val __kiln_row_11: @Composable (() -> Double, () -> Double) -> Unit = { __item, __index ->
                        val u_item = __item
                        val u_index = __index()
                        BasicText(text = kilnCollapseWhitespace(kilnTextValue((u_item() + u_index)), preLine = false, uppercase = false), modifier = Modifier.kilnWholeWords(), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0))
                    }
                    KilnScope {
                        val __kiln_e_12 = mutableListOf<Double>(3.0, 4.0)
                        KilnFor(items = __kiln_e_12, selector = { __item, __index -> __index }, fallback = {
                        }, content = __kiln_row_11)
                    }
                }
            }
        }
        Box(modifier = Modifier.matchParentSize()) {
            KilnScope {
                val __kiln_e_13 = u_count()
                if (kilnUiTruthy(__kiln_e_13)) {
                    key(kilnUiIdentity(__kiln_e_13)) {
                        KilnFlex(modifier = Modifier.matchParentSize().zIndex(0.001f), style = __kilnK_flexStyle_1) {
                            val __kiln_e_14 = __kiln_prop_image()
                            val __kiln_e_15 = __kiln_prop_label()
                            KilnImageContent(src = __kiln_e_14, alt = __kiln_e_15, contentScale = ContentScale.Fit, modifier = Modifier)
                        }
                    }
                }
            }
        }
    }
}

private val __kilnK_flexStyle_1 = KilnFlexStyle()
private val __kilnK_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
private val __kilnK_item_3 = KilnFlexItem(clips = true)
