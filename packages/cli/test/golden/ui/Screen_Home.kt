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
    KilnScreenHost { Ui_Home(label = label, count = count) }
}
@OptIn(ExperimentalFlexBoxApi::class)
@Composable
internal fun Ui_Home(label: String, count: Double? = null, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value } }
    val __kiln_state_count = rememberUpdatedState(count)
    val __kiln_prop_count = remember(__kiln_state_count) { { __kiln_state_count.value } }
    val __kiln_c_1 = kilnUiTruthy(kilnUiTruthy(__kiln_prop_label()))
    val __cfg = LocalConfiguration.current
    val __kiln_red_2 = LocalKilnReducedMotion.current
    var __kiln_foc_3 by remember { mutableStateOf(false) }
    val __kiln_fv_4 = kilnIsFocusVisible(__kiln_foc_3, "poster")
    val __kiln_int_5 = remember { MutableInteractionSource() }
    val __kiln_hov_6 by __kiln_int_5.collectIsHoveredAsState()
    val __kiln_w_7 = rememberKilnDpTransition(targetValue = if (__kiln_c_1) 299.dp else 112.dp, durationMs = 200, delayMs = 0, easing = KilnEaseOut, reducedMotion = __kiln_red_2)
    val __kiln_e_8 = "poster"
    val __kiln_e_9 = __kiln_prop_label()
    FlexBox(modifier = modifier.width(__kiln_w_7.value).height((168.0).dp).border(2.dp, Color.Transparent, RectangleShape).then(if (__kiln_fv_4) Modifier.border(2.dp, Color(0xFFF4F3F8), RectangleShape) else Modifier).testTag(__kiln_e_8).semantics { contentDescription = __kiln_e_9 }.absolutePadding(left = ((0.0 + 2.0)).dp, top = ((0.0 + 2.0)).dp, right = ((0.0 + 2.0)).dp, bottom = ((0.0 + 2.0)).dp), config = __kiln_flexCfg_1) {
        val __kiln_e_10 = __kiln_prop_label()
        Box(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }.kilnButton(title = __kiln_e_10), contentAlignment = Alignment.TopStart) {
            BasicText(text = __kiln_e_10, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
        }
    }
}

@OptIn(ExperimentalFlexBoxApi::class) private val __kiln_flexCfg_1 = FlexBoxConfig { direction(ComposeFlexDirection.Row); alignItems(FlexAlignItems.Stretch) }
private val __kiln_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
