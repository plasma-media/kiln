@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")
package kiln.generated.m_screens.m_Label_2e_tsx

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
fun Screen_Label(label: String, children: @Composable () -> Unit = {}) {
    val __kiln_state_label = rememberUpdatedState(label)
    KilnScreenHost { Ui_Label(label = { __kiln_state_label.value }, children = children) }
}
@Composable
internal fun Ui_Label(label: () -> String, children: @Composable () -> Unit = {}, modifier: Modifier = Modifier) {
    val __kiln_state_label = rememberUpdatedState(label)
    val __kiln_prop_label = remember(__kiln_state_label) { { __kiln_state_label.value() } }
    FlexBox(modifier = modifier, config = __kiln_flexCfg_1) {
        BasicText(text = kilnTextValue(__kiln_prop_label()), modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Stretch) }, style = kilnMergeTextStyle(__kiln_text_2, explicitColor = false, explicitSize = false))
        children()
    }
}

private val __kiln_flexCfg_1 = FlexBoxConfig { direction(ComposeFlexDirection.Row); alignItems(FlexAlignItems.Stretch) }
private val __kiln_text_2 = TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)
