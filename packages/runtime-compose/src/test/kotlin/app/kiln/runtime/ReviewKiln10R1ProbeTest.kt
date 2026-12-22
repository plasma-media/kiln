package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.FlexDirection as ComposeFlexDirection
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-10-R1 F5, probe `r1/a`: Kotlin emitted by packages/cli for
 * `.row{height:100px;width:300px;align-items:center}` > `.col{flex-direction:column}` > 3x `.sq{50x50;flex-shrink:0}`.
 * As in Chromium the column is 150 high, centred on the row, and every square keeps its 50 dp.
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
                Column(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Center) }.wrapContentHeight(Alignment.CenterVertically, unbounded = true).testTag("col"), verticalArrangement = Arrangement.Top) {
                    Box(modifier = sq.testTag("s1"))
                    Box(modifier = sq.testTag("s2"))
                    Box(modifier = sq.testTag("s3"))
                }
            }
        }
        // Density 1: pixels are dp.
        fun bounds(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode()
            .let { it.positionInRoot.y.toInt() to it.size.height }
        assertEquals(-25 to 150, bounds("col"))
        assertEquals(listOf(-25 to 50, 25 to 50, 75 to 50), listOf("s1", "s2", "s3").map(::bounds))
    }
}
