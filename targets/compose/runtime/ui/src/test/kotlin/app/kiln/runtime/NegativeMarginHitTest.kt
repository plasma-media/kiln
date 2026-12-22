package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The chain emitted for `margin-left: -20px; width: 100px` after a 60 dp sibling: the element keeps
 * 100 dp, starts 20 dp early, is above that sibling and takes clicks and focus over its whole width.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
class NegativeMarginHitTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun overhangIsClickableAndFocusable() {
        val clicks = mutableListOf<String>()
        val focus = FocusRequester()
        compose.setContent {
            Row(Modifier.width(300.dp).height(100.dp)) {
                Box(Modifier.width(60.dp).height(40.dp).clickable { clicks += "previous" })
                Box(
                    Modifier.width(80.dp).wrapContentWidth(AbsoluteAlignment.Right, unbounded = true).width(100.dp)
                        .height(40.dp).testTag("overlap").focusRequester(focus).focusable().clickable { clicks += "overlap" }
                )
                Box(Modifier.width(60.dp).height(40.dp).testTag("next").clickable { clicks += "next" })
            }
        }
        // Density 1: pixels are dp.
        fun bounds(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot
            .let { it.left.toInt() to it.right.toInt() }
        assertEquals(40 to 140, bounds("overlap"))
        assertEquals(140 to 200, bounds("next"))
        for (x in listOf(30f, 41f, 139f, 141f)) compose.onRoot().performTouchInput { down(Offset(x, 20f)); up() }
        compose.runOnIdle { assertEquals(listOf("previous", "overlap", "overlap", "next"), clicks) }
        compose.runOnIdle { focus.requestFocus() }
        compose.waitForIdle()
        compose.onNodeWithTag("overlap").assertIsFocused()
    }
}
