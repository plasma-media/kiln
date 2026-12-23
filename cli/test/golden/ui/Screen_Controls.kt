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
import kiln.generated.logic.m_model.m_increment.*

@Composable
fun Screen_Controls(label: String, image: String) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_state_image = rememberUpdatedState(image)
    KilnScreenHost { Ui_Controls(label = { __kiln_state_label.value }, image = { __kiln_state_image.value }) }
}
@Composable
internal fun Ui_Controls(label: () -> String, image: () -> String, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_image = rememberUpdatedState(image)
    val __kiln_prop_image = remember(__kiln_state_image) { { __kiln_state_image.value() } }
    val __kiln_owner_1 = kilnUiOwner()
    val __kiln_prev_2 = __kiln_owner_1.enter()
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
    __kiln_owner_1.leave(__kiln_prev_2)
    Box(modifier = modifier.kilnFocusGroup()) {
        FlexBox(modifier = Modifier.matchParentSize(), config = __kiln_flexCfg_1) {
            kiln.generated.m_screens.m_Label_2e_tsx.Ui_Label(
                label = { __kiln_prop_label() },
                modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) },
                children = {
                    BasicText(text = kilnTextValue(next()), modifier = Modifier, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                },
            )
            val __kiln_e_3 = __kiln_prop_label()
            Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(title = __kiln_e_3, onClick = change), contentAlignment = Alignment.TopStart) {
                BasicText(text = __kiln_e_3, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
            }
            val __kiln_e_4 = text()
            val __kiln_e_5 = kilnFn_4@{ value: String ->
    setText(value)
    kilnUi_flush()
}
            KilnInput(value = __kiln_e_4, onInput = __kiln_e_5, onSubmit = null, placeholder = null, disabled = kilnUiTruthy(false), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) })
            KilnScope {
                if (kilnUiTruthy((count() == 1.0))) {
                    key(0) {
                        BasicText(text = kilnTextValue(count()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                    }
                } else if (kilnUiTruthy((count() == 2.0))) {
                    key(1) {
                        BasicText(text = kilnTextValue(next()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                    }
                } else {
                    BasicText(text = kilnTextValue(__kiln_prop_label()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                }
            }
            KilnScope {
                val __kiln_e_6 = (count() > 0.0)
                if (kilnUiTruthy(__kiln_e_6)) {
                    BasicText(text = kilnTextValue(next()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                } else {
                    BasicText(text = kilnTextValue(__kiln_prop_label()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                }
            }
            KilnScrollViewport(horizontal = false) {
                FlexBox(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.verticalScroll(rememberScrollState()), config = __kiln_flexCfg_1) {
                    KilnScope {
                        val __kiln_e_7 = mutableListOf<Double>(1.0, 2.0)
                        val __kiln_e_8 = { item: Double -> item }
                        KilnFor(items = __kiln_e_7, selector = { __item, __index -> __kiln_e_8(__item) }, fallback = {
                        }) { __item, __index ->
                            val item = __item
                            BasicText(text = kilnTextValue(item()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                        }
                    }
                    KilnScope {
                        val __kiln_e_9 = mutableListOf<Double>(5.0, 6.0)
                        KilnFor(items = __kiln_e_9, selector = { __item, __index -> kilnUiIdentity(__item) }, fallback = {
                        }) { __item, __index ->
                            val item = __item()
                            BasicText(text = kilnTextValue(item), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                        }
                    }
                    KilnScope {
                        val __kiln_e_10 = mutableListOf<Double>(3.0, 4.0)
                        KilnFor(items = __kiln_e_10, selector = { __item, __index -> __index }, fallback = {
                        }) { __item, __index ->
                            val item = __item
                            val index = __index()
                            BasicText(text = kilnTextValue((item() + index)), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
                        }
                    }
                }
            }
        }
        KilnScope {
            val __kiln_e_11 = count()
            if (kilnUiTruthy(__kiln_e_11)) {
                key(kilnUiIdentity(__kiln_e_11)) {
                    FlexBox(modifier = Modifier.matchParentSize(), config = __kiln_flexCfg_1) {
                        val __kiln_e_12 = __kiln_prop_image()
                        val __kiln_e_13 = __kiln_prop_label()
                        KilnImageContent(src = __kiln_e_12, alt = __kiln_e_13, contentScale = ContentScale.Fit, modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) })
                    }
                }
            }
        }
    }
}

private val __kiln_flexCfg_1 = FlexBoxConfig { direction(ComposeFlexDirection.Row); alignItems(FlexAlignItems.Stretch) }
private val __kiln_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
