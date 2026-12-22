package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.pressKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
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
    fun movingWithinMountedCardsOnlyRecomposesTheTwoChangingCards() {
        val ids = listOf("a", "b", "c", "d")
        val allIds = ids + "offscreen"
        val host = KilnUiFocus(
            mapOf("row" to FocusGroup("home", "page", FocusKind.Shelf, allIds)),
            allIds.map { FocusTarget(it, "row") },
            "home",
            registry = KilnVirtualListRegistry(),
        ) {}
        val recomposed = mutableListOf<String>()
        val rules = listOf(
            KilnUiRule("card", "base", emptyMap(), mapOf("width" to "100px", "height" to "40px")),
            KilnUiRule("card", "focus-visible", emptyMap(), mapOf("color" to "#ffffff")),
        )
        compose.setContent {
            CompositionLocalProvider(LocalKilnUiFocus provides host) {
                Column {
                    for (id in ids) CountedCard(id, rules) { recomposed.add(id) }
                }
            }
        }
        compose.runOnIdle { host.controller.request("a") }
        compose.onNodeWithTag("a").assertIsFocused()
        compose.runOnIdle {
            recomposed.clear()
            host.controller.arrow(FocusDirection.Right)
        }
        compose.onNodeWithTag("b").assertIsFocused()
        compose.runOnIdle {
            assertEquals(setOf("a", "b"), recomposed.toSet())
            recomposed.clear()
            host.controller.request("offscreen")
        }
        compose.runOnIdle {
            assertEquals("offscreen", host.controller.pending?.target)
            assertEquals(emptyList<String>(), recomposed)
        }
    }

    @Composable
    private fun CountedCard(id: String, rules: List<KilnUiRule>, onCompose: () -> Unit) {
        SideEffect(onCompose)
        kilnUiMount(listOf(kilnUiNode("Button", rules, listOf("card"), emptyList(), id = id)))
    }

    @Test
    fun mountedNavigationPreservesTheViewportAndOffscreenTargetsStillMaterialize() {
        val ids = (0..19).map { "card-$it" }
        val rules = listOf(
            KilnUiRule("shelf", "base", emptyMap(), mapOf("width" to "300px", "height" to "80px")),
            KilnUiRule("card", "base", emptyMap(), mapOf("width" to "60px", "height" to "60px")),
        )
        lateinit var host: KilnUiFocus
        lateinit var registry: KilnVirtualListRegistry
        compose.setContent {
            kilnUiMount {
                val currentHost = checkNotNull(LocalKilnUiFocus.current)
                val currentRegistry = checkNotNull(LocalKilnVirtualListRegistry.current)
                SideEffect {
                    host = currentHost
                    registry = currentRegistry
                }
                listOf(
                    kilnUiNode("FocusGroup", emptyList(), emptyList(), emptyList(), id = "row",
                        targets = ids, initialFocus = ids[0], listId = "shelf"),
                ) + kilnUiVirtualList(
                    items = ids, keyed = { it }, direction = "horizontal",
                    rules = rules, classes = listOf("shelf"), id = "shelf",
                ) { item, _ ->
                    listOf(kilnUiNode("Button", rules, listOf("card"), emptyList(), id = item()))
                }
            }
        }
        compose.onNodeWithTag(ids[0]).assertIsFocused()
        compose.onRoot().performKeyInput { pressKey(Key.DirectionRight) }
        compose.onNodeWithTag(ids[1]).assertIsFocused()
        compose.runOnIdle {
            assertEquals(0, registry.lists.getValue("shelf").state.firstVisibleItemIndex)
            host.controller.request(ids[15])
        }
        compose.onNodeWithTag(ids[15]).assertIsFocused()
    }

    @Test
    fun unchangedCascadeIsReusedAndFocusStylesStillUpdate() {
        val pass = mutableIntStateOf(0)
        val results = mutableListOf<Map<String, String>>()
        val rules = listOf(
            KilnUiRule("card", "base", emptyMap(), mapOf("color" to "#111111")),
            KilnUiRule("card", "focus-visible", emptyMap(), mapOf("color" to "#ffffff")),
        )
        compose.setContent {
            val focused = pass.intValue == 2
            val styles = resolveUiStyles(
                rules, listOf("card"), disabled = false, hovered = false, pressed = false,
                focused = focused, focusVisible = focused,
            )
            SideEffect { results.add(styles) }
        }
        compose.runOnIdle { pass.intValue = 1 }
        compose.runOnIdle { pass.intValue = 2 }
        compose.runOnIdle {
            assertEquals(listOf("#111111", "#111111", "#ffffff"), results.map { it["color"] })
            assertSame(results[0], results[1])
        }
    }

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
