package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.FlexDirection as ComposeFlexDirection
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-10-R1 review probe: verbatim Kotlin emitted by packages/cli for
 * `.row{height:100px;width:300px;align-items:center}` > `.col{flex-direction:column}` > 3x `.sq{50x50;flex-shrink:0}`.
 * CSS (Chromium): .col height 150 (overflows), every square is 50x50.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
class ReviewKiln10R1ProbeTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val cfg = FlexBoxConfig { direction(ComposeFlexDirection.Row); alignItems(FlexAlignItems.Center) }
    private val sq = Modifier.width((50.0).dp).height((50.0).dp)

    @Test
    fun autoHeightColumnInFixedHeightParent() {
        compose.setContent {
            FlexBox(modifier = Modifier.width((300.0).dp).height((100.0).dp), config = cfg) {
                Column(modifier = Modifier.testTag("col").flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Center) }, verticalArrangement = Arrangement.Top) {
                    Box(modifier = sq.testTag("s1"))
                    Box(modifier = sq.testTag("s2"))
                    Box(modifier = sq.testTag("s3"))
                }
            }
        }
        for (t in listOf("col", "s1", "s2", "s3")) {
            val n = compose.onNodeWithTag(t).fetchSemanticsNode()
            println("R1PROBE $t size=${n.size} pos=${n.positionInRoot}")
        }
    }
}
