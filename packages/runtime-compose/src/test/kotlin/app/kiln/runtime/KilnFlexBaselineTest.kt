package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** KILN-12: a container which its parent aligns by baseline reports that of its first item, as CSS does. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class KilnFlexBaselineTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Composable
    private fun Leaf(height: Int, baseline: Int, tag: String = "") {
        Layout(modifier = Modifier.testTag(tag)) { _, _ -> layout(30, height, mapOf(FirstBaseline to baseline)) {} }
    }

    @Test
    fun nestedContainerTakesTheBaselineOfItsFirstItem() {
        compose.setContent {
            KilnFlex(style = KilnFlexStyle(alignItems = LayoutAlignment.Baseline)) {
                KilnFlex(Modifier.testTag("nested"), KilnFlexStyle(alignItems = LayoutAlignment.Start, reportsBaseline = true)) {
                    Leaf(height = 20, baseline = 15)
                    Leaf(height = 20, baseline = 5)
                }
                Leaf(height = 40, baseline = 30, tag = "sibling")
            }
        }
        // 30 - 15. Compose's own merge would give the lowest baseline (25), a synthesized one 10.
        assertEquals(15.dp, compose.onNodeWithTag("nested").getUnclippedBoundsInRoot().top)
        assertEquals(0.dp, compose.onNodeWithTag("sibling").getUnclippedBoundsInRoot().top)
    }
}
