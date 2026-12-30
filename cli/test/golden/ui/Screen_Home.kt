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

@Composable
fun Screen_Home(label: String, count: Double? = null) {
    val __kiln_state_label = app.kiln.runtime.kilnUiSource(label)
    val __kiln_state_count = app.kiln.runtime.kilnUiSource(count)
    app.kiln.runtime.KilnScreenHost { Ui_Home(u_label = __kiln_state_label, u_count = __kiln_state_count) }
}
@Composable
internal fun Ui_Home(u_label: () -> String, u_count: () -> Double? = { null }, modifier: Modifier = Modifier, __kilnParent: ((Int, androidx.compose.runtime.State<Float>) -> Modifier)? = null) {
    val __kiln_state_label = rememberUpdatedState(u_label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    val __kiln_state_count = rememberUpdatedState(u_count)
    val __kiln_prop_count = remember(__kiln_state_count) { { __kiln_state_count.value() } }
    val __kiln_vp_2 = rememberKilnViewport()
    val __kiln_m_1 by remember(__kiln_vp_2) { derivedStateOf { __kiln_vp_2.width >= 600.0 } }
    val __kiln_red_4 = LocalKilnReducedMotion.current
    val __kiln_m_3 = __kiln_red_4
    KilnFlexFrame({ __kiln_content_5 ->
        val __kiln_c_6 = kilnUiTruthy(kilnUiTruthy(__kiln_prop_label()))
        var __kiln_foc_7 by remember { mutableStateOf(false) }
        val __kiln_fh_8 = kilnFocusHost()
        val __kiln_int_9 = remember { MutableInteractionSource() }
        val __kiln_hov_10 by __kiln_int_9.collectIsHoveredAsState()
        val __kiln_an_11 = rememberKilnFloatTransition(targetValue = (if (__kiln_c_6) 299f else (if (__kiln_m_1) 299f else 112f)), durationMs = (if (__kiln_m_3) 0 else 200), delayMs = 0, easing = KilnEaseOut)
        val __kiln_pv_12 = (if (__kiln_c_6) 4 else 0)
        val __kiln_e_13 = "poster"
        val __kiln_e_14 = __kiln_prop_label()
        KilnFlex(modifier = modifier.then(__kilnParent?.invoke(__kiln_pv_12, __kiln_an_11) ?: Modifier).kilnRunningWidth(KilnRunningLength(__kiln_an_11, edge = 4.0, min = 4.0)).height((168.0).dp).graphicsLayer @androidx.compose.runtime.DontMemoize { this.alpha = (if (__kiln_hov_10) 0.9f else 1f) }.kilnLateStockBorder(2.dp, RectangleShape) @androidx.compose.runtime.DontMemoize { (if (kilnFocusVisible(__kiln_foc_7, __kiln_fh_8, "poster")) Color(0xFFF4F3F8) else Color.Transparent) }.hoverable(__kiln_int_9).testTag(__kiln_e_13).semantics { this.contentDescription = __kiln_e_14 }.absolutePadding(left = ((0.0 + 2.0)).dp, top = ((0.0 + 2.0)).dp, right = ((0.0 + 2.0)).dp, bottom = ((0.0 + 2.0)).dp), style = __kilnK_flexStyle_1, content = __kiln_content_5)
    }) {
        KilnScope {
            Box(modifier = Modifier.kilnButton(), contentAlignment = Alignment.TopStart) {
                BasicText(text = kilnCollapseWhitespace(kilnTextValue(__kiln_prop_label()), preLine = false, uppercase = false), style = kilnMergeTextStyle(__kilnK_text_2, declared = 0), modifier = Modifier.kilnWholeWords())
            }
        }
    }
}

private val __kilnK_flexStyle_1 = KilnFlexStyle()
private val __kilnK_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
