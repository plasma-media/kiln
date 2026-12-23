@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Home_2e_tsx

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

@Composable
fun Screen_Home(label: String, count: Double? = null) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_state_count = rememberUpdatedState(count)
    KilnScreenHost { Ui_Home(label = { __kiln_state_label.value }, count = { __kiln_state_count.value }) }
}
@Composable
internal fun Ui_Home(label: () -> String, count: () -> Double? = { null }, modifier: Modifier = Modifier, __kilnParent: ((Int) -> Modifier)? = null) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_count = rememberUpdatedState(count)
    val __kiln_prop_count = remember(__kiln_state_count) { { __kiln_state_count.value() } }
    val __kiln_vp_2 = rememberKilnViewport()
    val __kiln_m_1 by remember(__kiln_vp_2) { derivedStateOf { __kiln_vp_2.width >= 600.0 } }
    val __kiln_red_4 = LocalKilnReducedMotion.current
    val __kiln_m_3 = __kiln_red_4
    val __kiln_c_5 = kilnUiTruthy(kilnUiTruthy(__kiln_prop_label()))
    var __kiln_foc_6 by remember { mutableStateOf(false) }
    val __kiln_fv_7 = kilnIsFocusVisible(__kiln_foc_6, "poster")
    val __kiln_int_8 = remember { MutableInteractionSource() }
    val __kiln_hov_9 by __kiln_int_8.collectIsHoveredAsState()
    val __kiln_an_10 = rememberKilnFloatTransition(targetValue = (if (__kiln_c_5) 299f else (if (__kiln_m_1) 299f else 112f)), durationMs = (if (__kiln_m_3) 0 else 200), delayMs = 0, easing = KilnEaseOut, reducedMotion = __kiln_red_4)
    val __kiln_pv_11 = (if (__kiln_fv_7) 1 else 0) or (if (__kiln_hov_9) 2 else 0) or (if (__kiln_c_5) 4 else 0)
    val __kiln_e_12 = "poster"
    val __kiln_e_13 = __kiln_prop_label()
    FlexBox(modifier = modifier.then(__kilnParent?.invoke(__kiln_pv_11) ?: Modifier).let { __m -> (((__kiln_an_10.value.toDouble()).kilnOuter(false, 4.0)).kilnClamp(null, null, 4.0))?.let { __m.width(it.dp) } ?: __m }.height((168.0).dp).then(if (__kiln_hov_9) Modifier.graphicsLayer { alpha = 0.9f } else Modifier).then(if (__kiln_fv_7) Modifier.border(2.dp, Color(0xFFF4F3F8), RectangleShape) else Modifier.border(2.dp, Color.Transparent, RectangleShape)).hoverable(__kiln_int_8).testTag(__kiln_e_12).semantics { contentDescription = __kiln_e_13 }.absolutePadding(left = ((0.0 + 2.0)).dp, top = ((0.0 + 2.0)).dp, right = ((0.0 + 2.0)).dp, bottom = ((0.0 + 2.0)).dp), config = __kiln_flexCfg_1) {
        val __kiln_e_14 = __kiln_prop_label()
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(title = __kiln_e_14), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_14, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false), softWrap = false, maxLines = 1)
        }
    }
}

private val __kiln_flexCfg_1 = FlexBoxConfig { direction(ComposeFlexDirection.Row); alignItems(FlexAlignItems.Stretch) }
private val __kiln_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
