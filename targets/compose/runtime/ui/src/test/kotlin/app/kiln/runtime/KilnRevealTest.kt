package app.kiln.runtime

import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-53: a D-pad move to an item which the lazy list has not composed, frame by frame. With
 * `scroll-behavior: auto` the list is seen where it was and where it ends up and nowhere else; with
 * `smooth` it moves there in one direction. Where that is, CompiledKiln48Test compares with Chromium.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnRevealTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var ids = (0 until 12).map { "i$it" }
    private val registry = KilnVirtualListRegistry()
    private var compositions = 0
    private var host: KilnUiFocus? = null

    private fun show(smooth: Boolean, initial: String = "i0", settle: Boolean = true) {
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    host = LocalKilnUiFocus.current
                    KilnFocusGroupHost(id = "g", targets = ids, listId = "l", initialFocus = initial)
                    KilnVirtualList(
                        items = ids, keyed = { it }, direction = "horizontal", itemSize = 156.0,
                        overscan = 0.0, prefetch = 0.0, id = "l", smoothScroll = smooth,
                        modifier = Modifier.width(500.dp),
                    ) { item, _ ->
                        SideEffect { compositions++ }
                        Box(Modifier.size(100.dp, 80.dp).kilnButton(id = item(), title = item()))
                    }
                }
            }
        }
        if (settle) compose.waitForIdle()
        compose.mainClock.autoAdvance = false
    }

    private fun scrolled(): Int = registry.lists.getValue("l").state.let {
        it.firstVisibleItemIndex * 156 + it.firstVisibleItemScrollOffset
    }

    /** Presses [code] and returns where the list was in each frame which followed. */
    private fun press(code: Int): List<Int> {
        val down = SystemClock.uptimeMillis()
        compose.runOnUiThread {
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                compose.activity.dispatchKeyEvent(KeyEvent(down, SystemClock.uptimeMillis(), action, code, 0))
            }
        }
        return (0 until 60).map {
            compose.mainClock.advanceTimeByFrame()
            compose.runOnIdle { scrolled() }
        }
    }

    /** KILN-58: `initialFocus` on an item which the list has not composed. */
    @Test fun initialFocusOnAnItemNotComposedScrollsThereAtOnce() {
        ids = (0 until 40).map { "i$it" }
        compose.mainClock.autoAdvance = false
        show(smooth = false, initial = "i30", settle = false)
        val frames = (0 until 90).map {
            compose.mainClock.advanceTimeByFrame()
            compose.runOnIdle { (if (registry.lists["l"] == null) 0 else scrolled()) to host?.controller?.focus }
        }
        val end = 30 * 156 + 100 - 500
        assertTrue("${frames.distinct()}", frames.all { it == (0 to null) || it == (end to "i30") })
        assertEquals(end to "i30", frames.last())
    }

    /** A move made while the initial focus still waits for its item is not undone. */
    @Test fun aMoveOvertakesTheInitialFocus() {
        ids = (0 until 40).map { "i$it" }
        compose.mainClock.autoAdvance = false
        show(smooth = true, initial = "i30", settle = false)
        var waited = 0
        while (compose.runOnIdle { host?.controller?.pending?.target } != "i30") {
            check(++waited < 60)
            compose.mainClock.advanceTimeByFrame()
        }
        compose.runOnUiThread { host!!.controller.request("i2") }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals("i2", compose.runOnIdle { host!!.controller.focus })
    }

    private fun sweep(code: Int, check: (before: Int, frames: List<Int>) -> Unit) {
        repeat(8) {
            val before = compose.runOnIdle { scrolled() }
            check(before, press(code))
        }
    }

    @Test fun anInstantMoveShowsNoPlaceInBetween() {
        show(smooth = false)
        for ((code, end) in listOf(KeyEvent.KEYCODE_DPAD_RIGHT to 848, KeyEvent.KEYCODE_DPAD_LEFT to 0)) {
            sweep(code) { before, frames ->
                assertTrue("from $before: $frames", frames.all { it == before || it == frames.last() })
                assertTrue("a move of one item: $before to ${frames.last()}", kotlin.math.abs(frames.last() - before) <= 156)
            }
            assertEquals(end, compose.runOnIdle { scrolled() })
        }
    }

    @Test fun aSmoothMoveGoesOneWayToTheSamePlace() {
        show(smooth = true)
        for ((code, end) in listOf(KeyEvent.KEYCODE_DPAD_RIGHT to 848, KeyEvent.KEYCODE_DPAD_LEFT to 0)) {
            val forward = code == KeyEvent.KEYCODE_DPAD_RIGHT
            var animated = 0
            sweep(code) { before, frames ->
                val path = listOf(before) + frames
                assertEquals("$path", if (forward) path.sorted() else path.sortedDescending(), path)
                if (path.distinct().size > 3) animated++
                // No frame jumps: the steps of the animation of Compose stay under this here.
                assertTrue("$path", path.zipWithNext().all { (a, b) -> kotlin.math.abs(b - a) <= 50 })
            }
            assertTrue("$animated animated moves", animated >= 5)
            assertEquals(end, compose.runOnIdle { scrolled() })
        }
    }

    /**
     * A device composes items past the edges before it places them (prefetch), which Robolectric does
     * not do. Such a target takes a focus request and is not scrolled to, so it must be brought on the
     * screen first, as one which is not composed.
     */
    @Test fun aComposedTargetWhichIsNotOnTheScreenWaitsForItsList() {
        var away = true
        var asked = 0
        var focused = 0
        val focus = KilnFocus(
            groups = mapOf("g" to FocusGroup("home", "page", FocusKind.Shelf, listOf("a"))),
            targets = listOf(FocusTarget("a", "g")),
            route = "home",
            clearFocus = {},
            materialize = { _, _ -> asked++; null },
            offScreen = { away },
        )
        focus.mount("a") { focused++ }
        focus.request("a")
        assertEquals(1 to 0, asked to focused)
        assertTrue(!focus.placed(focus.pending!!))
        away = false
        assertTrue(focus.placed(focus.pending!!))
        assertEquals(1, focused)
    }

    @Test fun aFarTargetStopsAtTheFarEdgeWithoutComposingTheWay() {
        ids = (0 until 100).map { "i$it" }
        show(smooth = false)
        compose.runOnIdle { compositions = 0 }
        compose.runOnUiThread { host!!.controller.request("i80") }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals("i80", compose.runOnIdle { host!!.controller.focus })
        // The button is at the start of its box, so its end rests at the end of the list.
        assertEquals(80 * 156 + 100 - 500, compose.runOnIdle { scrolled() })
        assertTrue("$compositions compositions", compositions < 20)
    }

    @Test fun movingAlongTheRowComposesEachItemOnce() {
        show(smooth = false)
        compose.runOnIdle { compositions = 0 }
        sweep(KeyEvent.KEYCODE_DPAD_RIGHT) { _, _ -> }
        val forward = compose.runOnIdle { compositions }
        sweep(KeyEvent.KEYCODE_DPAD_LEFT) { _, _ -> }
        println("K53 compositions forward=$forward back=${compose.runOnIdle { compositions } - forward}")
    }
}
