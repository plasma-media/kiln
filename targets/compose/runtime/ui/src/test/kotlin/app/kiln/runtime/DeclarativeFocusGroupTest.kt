package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.unit.dp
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
        compose.setContent {
            CompositionLocalProvider(LocalKilnUiFocus provides host) {
                KilnScreenHost {
                    Column {
                        for (id in ids) CountedCard(id) { recomposed.add(id) }
                    }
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
    private fun CountedCard(id: String, onCompose: () -> Unit) {
        SideEffect(onCompose)
        var focused by remember { mutableStateOf(false) }
        val fv = kilnIsFocusVisible(focused, id)
        Box(
            Modifier
                .size(100.dp, 40.dp)
                .background(if (fv) Color.White else Color.DarkGray)
                .kilnButton(id = id, onFocusChange = { focused = it }),
        )
    }

    @Test
    fun mountedNavigationPreservesTheViewportAndOffscreenTargetsStillMaterialize() {
        val ids = (0..19).map { "card-$it" }
        lateinit var host: KilnUiFocus
        lateinit var registry: KilnVirtualListRegistry
        compose.setContent {
            KilnScreenHost {
                val currentHost = checkNotNull(LocalKilnUiFocus.current)
                val currentRegistry = checkNotNull(LocalKilnVirtualListRegistry.current)
                SideEffect {
                    host = currentHost
                    registry = currentRegistry
                }
                Column {
                    KilnFocusGroupHost(id = "row", targets = ids, initialFocus = ids[0], listId = "shelf")
                    KilnVirtualList(
                        items = ids,
                        keyed = { it },
                        direction = "horizontal",
                        id = "shelf",
                        modifier = Modifier.size(300.dp, 80.dp),
                    ) { item, _ ->
                        Box(Modifier.size(60.dp, 60.dp).kilnButton(id = item()))
                    }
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
    fun declarativeFocusGroupsDriveRailShelfMemoryAndInitialFocus() {
        val focusedLog = mutableListOf<String>()
        compose.setContent {
            KilnScreenHost {
                Column {
                    KilnFocusGroupHost(
                        id = "rail",
                        kind = "rail",
                        targets = listOf("rail-0", "rail-1"),
                        right = "row-r0",
                    )
                    Column(Modifier.kilnFocusGroup()) {
                        for (btnId in listOf("rail-0", "rail-1")) {
                            var foc by remember { mutableStateOf(false) }
                            val fv = kilnIsFocusVisible(foc, btnId)
                            Box(
                                Modifier
                                    .size(100.dp, 100.dp)
                                    .then(if (fv) Modifier.border(3.dp, Color.White) else Modifier)
                                    .kilnButton(id = btnId, onFocusChange = { foc = it }, onFocus = { focusedLog.add(btnId) }),
                            )
                        }
                    }
                    KilnFocusGroupHost(
                        id = "row-r0",
                        kind = "shelf",
                        targets = listOf("r0i0", "r0i1"),
                        left = "rail",
                        down = "row-r1",
                        initialFocus = "r0i0",
                    )
                    Column(Modifier.kilnFocusGroup()) {
                        for (btnId in listOf("r0i0", "r0i1")) {
                            Box(Modifier.size(100.dp, 100.dp).kilnButton(id = btnId, onFocus = { focusedLog.add(btnId) }))
                        }
                    }
                    KilnFocusGroupHost(
                        id = "row-r1",
                        kind = "shelf",
                        targets = listOf("r1i0", "r1i1"),
                        left = "rail",
                        up = "row-r0",
                    )
                    Column(Modifier.kilnFocusGroup()) {
                        for (btnId in listOf("r1i0", "r1i1")) {
                            Box(Modifier.size(100.dp, 100.dp).kilnButton(id = btnId, onFocus = { focusedLog.add(btnId) }))
                        }
                    }
                }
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
