package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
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

/**
 * KILN-77: a `0%` basis holds where the main size of the container is definite. A block-wide row has
 * one when it is bounded, a row as wide as its content only when its width is given.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class KilnFlexZeroBasisTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val zero = KilnFlexItem(grow = 1.0, basis = 0.0, basisIfDefinite = true, minWidth = 0.0)

    @Test
    fun aBoundOfAWidthIsDefiniteForABlockOnly() {
        compose.setContent {
            Column(Modifier.width(300.dp)) {
                for ((name, style) in listOf("block" to KilnFlexStyle(), "inline" to KilnFlexStyle(shrinkWrap = true))) {
                    KilnFlex(style = style) {
                        Box(Modifier.kilnFlexItem(zero).testTag("${name}_a")) { Box(Modifier.size(30.dp, 10.dp)) }
                        Box(Modifier.kilnFlexItem(zero).testTag("${name}_b")) { Box(Modifier.size(200.dp, 10.dp)) }
                    }
                }
            }
        }
        fun width(tag: String) = compose.onNodeWithTag(tag).getUnclippedBoundsInRoot().let { it.right - it.left }
        // Shares of the room from nothing.
        assertEquals(150.dp, width("block_a"))
        // The content, and an equal share of what it leaves: nothing.
        assertEquals(30.dp, width("inline_a"))
        assertEquals(200.dp, width("inline_b"))
    }
}
