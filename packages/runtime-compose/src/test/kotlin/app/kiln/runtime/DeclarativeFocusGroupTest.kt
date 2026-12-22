package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.pressKey
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class DeclarativeFocusGroupTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun declarativeFocusGroupsDriveRailShelfMemoryAndInitialFocus() {
        val focusedLog = mutableListOf<String>()
        val rules = listOf(
            KilnUiRule("btn", "base", emptyMap(), mapOf("width" to "100px", "height" to "100px")),
            KilnUiRule("btn", "focus-visible", emptyMap(), mapOf("border-top-width" to "3px", "border-top-style" to "solid", "border-top-color" to "#ffffff")),
        )
        compose.setContent {
            kilnUiMount {
                listOf(
                    kilnUiNode(
                        tag = "FocusGroup",
                        rules = rules,
                        classes = emptyList(),
                        id = "rail",
                        kind = "rail",
                        targets = listOf("rail-0", "rail-1"),
                        right = "row-r0",
                        children = listOf(
                            kilnUiNode("Button", rules, listOf("btn"), emptyList(), id = "rail-0", onFocus = { focusedLog.add("rail-0") }),
                            kilnUiNode("Button", rules, listOf("btn"), emptyList(), id = "rail-1", onFocus = { focusedLog.add("rail-1") }),
                        ),
                    ),
                    kilnUiNode(
                        tag = "FocusGroup",
                        rules = rules,
                        classes = emptyList(),
                        id = "row-r0",
                        kind = "shelf",
                        targets = listOf("r0i0", "r0i1"),
                        left = "rail",
                        down = "row-r1",
                        initialFocus = "r0i0",
                        children = listOf(
                            kilnUiNode("Button", rules, listOf("btn"), emptyList(), id = "r0i0", onFocus = { focusedLog.add("r0i0") }),
                            kilnUiNode("Button", rules, listOf("btn"), emptyList(), id = "r0i1", onFocus = { focusedLog.add("r0i1") }),
                        ),
                    ),
                    kilnUiNode(
                        tag = "FocusGroup",
                        rules = rules,
                        classes = emptyList(),
                        id = "row-r1",
                        kind = "shelf",
                        targets = listOf("r1i0", "r1i1"),
                        left = "rail",
                        up = "row-r0",
                        children = listOf(
                            kilnUiNode("Button", rules, listOf("btn"), emptyList(), id = "r1i0", onFocus = { focusedLog.add("r1i0") }),
                            kilnUiNode("Button", rules, listOf("btn"), emptyList(), id = "r1i1", onFocus = { focusedLog.add("r1i1") }),
                        ),
                    ),
                )
            }
        }
        compose.waitForIdle()
        assertEquals("r0i0", focusedLog.lastOrNull())

        compose.onRoot().performKeyInput { pressKey(Key.DirectionRight) }
        compose.waitForIdle()
        assertEquals("r0i1", focusedLog.last())

        compose.onRoot().performKeyInput { pressKey(Key.DirectionDown) }
        compose.waitForIdle()
        assertEquals("r1i0", focusedLog.last())

        compose.onRoot().performKeyInput { pressKey(Key.DirectionUp) }
        compose.waitForIdle()
        assertEquals("r0i1", focusedLog.last())

        compose.onRoot().performKeyInput { pressKey(Key.DirectionLeft) }
        compose.waitForIdle()
        assertEquals("r0i0", focusedLog.last())

        compose.onRoot().performKeyInput { pressKey(Key.DirectionLeft) }
        compose.waitForIdle()
        assertEquals("rail-0", focusedLog.last())

        compose.onRoot().performKeyInput { pressKey(Key.DirectionRight) }
        compose.waitForIdle()
        assertEquals("r0i0", focusedLog.last())
    }
}
