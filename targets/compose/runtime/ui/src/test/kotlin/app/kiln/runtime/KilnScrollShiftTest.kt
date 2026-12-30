package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-92: what changes before the target of a smooth scroll does not move the target on the screen.
 * The path of the target, frame by frame, is that of the same move in a list which does not change.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnScrollShiftTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val registry = KilnVirtualListRegistry()
    private var host: KilnUiFocus? = null
    private val all = (0 until 12).map { "i$it" }
    private var items by mutableStateOf(all)
    private var sizes by mutableStateOf(emptyMap<String, Int>())
    private var scale by mutableStateOf(1f)
    private var target = 0f

    private fun size(id: String) = sizes[id] ?: 300

    private fun show(horizontal: Boolean, padding: Int = 0) {
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    host = LocalKilnUiFocus.current
                    KilnFocusGroupHost(id = "g", targets = all, listId = "l", initialFocus = "i0")
                    KilnVirtualList(
                        items = items, keyed = { it }, direction = if (horizontal) "horizontal" else "vertical",
                        overscan = 0.0, prefetch = 0.0, id = "l", smoothScroll = true,
                        scrollSnapType = if (horizontal) "x mandatory" else "y mandatory",
                        scrollPadding = PaddingValues(start = padding.dp),
                        // A transform around the list, as of a card which holds a row.
                        modifier = Modifier.width(500.dp).height(500.dp).graphicsLayer {
                            translationX = (scale - 1f) * 40f
                            translationY = (scale - 1f) * 40f
                        },
                    ) { item, _ ->
                        val extent = size(item()).dp
                        val seen = if (item() == "i2") Modifier.onGloballyPositioned {
                            // The layout place: the scale of the card is taken out.
                            target = if (horizontal) it.positionInRoot().x else it.positionInRoot().y
                        } else Modifier
                        Box(Modifier.kilnSnapArea(KilnSnapAlign.Start)) {
                            Box(
                                seen.then(if (horizontal) Modifier.size(extent, 100.dp) else Modifier.size(100.dp, extent))
                                    .graphicsLayer {
                                        if (item() == "i2") {
                                            scaleX = scale
                                            scaleY = scale
                                            translationX = (scale - 1f) * 80f
                                            translationY = (scale - 1f) * 80f
                                        }
                                    }
                                    .kilnRevealResized()
                                    .kilnButton(id = item(), title = item()),
                            )
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = true
        compose.runOnUiThread { host!!.controller.request("i1") }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
    }

    private val runs get() = registry.lists.getValue("l").scroller()!!.runs

    /** The place of the target after each frame of the move from `i1` to `i2`; [at] changes the list. */
    private fun path(at: Map<Int, () -> Unit> = emptyMap(), count: Int = 45): List<Float> {
        compose.runOnUiThread { host!!.controller.request("i2") }
        return (1..count).map { frame ->
            at[frame]?.let { change -> compose.runOnUiThread { change() } }
            compose.mainClock.advanceTimeByFrame()
            compose.runOnIdle { target }
        }
    }

    private fun reset() {
        compose.mainClock.autoAdvance = true
        items = all
        sizes = emptyMap()
        scale = 1f
        compose.runOnUiThread { host!!.controller.request("i1") }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
    }

    private fun same(horizontal: Boolean) {
        show(horizontal)
        val control = path()
        assertEquals("arrives: $control", 0f, control.last(), 1f)
        val failures = mutableListOf<String>()
        val changes = mapOf<String, (Int) -> Map<Int, () -> Unit>>(
            "shrinks" to { n -> mapOf(n to { sizes = mapOf("i1" to 112) }) },
            "grows" to { n -> mapOf(n to { sizes = mapOf("i1" to 420) }) },
            "shrinks over frames" to { n -> (0..10).associate { n + it to { sizes = mapOf("i1" to 300 - 17 * it) } } },
            "insertion" to { n -> mapOf(n to { items = all.toMutableList().also { it.add(2, "new") } }) },
            "removal" to { n -> mapOf(n to { items = all - "i1" }) },
            "scale of the target" to { n -> (0..10).associate { n + it to { scale = 1f + it / 40f } } },
        )
        // The start, the middle and the last pixel of the move.
        for (frame in listOf(2, 8, control.indexOfFirst { abs(it) <= 1f } + 1)) for ((name, change) in changes) {
            reset()
            val before = runs
            val seen = path(change(frame))
            val from = seen.indices.firstOrNull { abs(seen[it] - control[it]) > 1f }
            // A scaled card draws its corner elsewhere: only what the layout does is compared.
            if (from != null && name != "scale of the target") failures += "$name at frame $frame: $seen, not $control"
            if (name == "scale of the target" && abs(seen.last() - control.last()) > 60f) failures += "$name: $seen"
            if (runs != before + 1) failures += "$name at frame $frame: ${runs - before} moves"
            compose.mainClock.autoAdvance = true
            compose.waitForIdle()
            compose.mainClock.autoAdvance = false
        }
        assertEquals(emptyList<String>(), failures)
    }

    @Test fun aRowKeepsTheWayOfItsTarget() = same(true)

    @Test fun aColumnKeepsTheWayOfItsTarget() = same(false)

    /**
     * A neighbour which never stops changing does not keep the move going past its limit of 1200 ms
     * from the press: neither does the target which grows and asks to be seen again (KILN-98).
     */
    private fun ends(grows: Boolean) {
        // The neighbour stays in sight before the target, so each of its changes moves the target.
        show(true, padding = 200)
        val scroller = registry.lists.getValue("l").scroller()!!
        val before = runs
        compose.runOnUiThread { host!!.controller.request("i2") }
        // Frames of 16 ms: the 76th after the first of the move is the limit.
        repeat(80) {
            compose.runOnUiThread {
                sizes = mapOf("i1" to 200 + it % 2 * 60) + if (grows) mapOf("i2" to 300 + minOf(it, 70)) else emptyMap()
            }
            compose.mainClock.advanceTimeByFrame()
            if (it == 60) compose.runOnIdle { assertTrue("kept moving by the layout", scroller.moving) }
        }
        compose.runOnIdle {
            assertTrue(!scroller.moving)
            assertEquals(before + 1, runs)
        }
    }

    @Test fun aMoveEnds() = ends(grows = false)

    @Test fun aMoveWithAGrowingTargetEnds() = ends(grows = true)
}
