package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-92: a `Scroll` does not carry its move over a change of the layout before the target. It still
 * ends, and at the right place. The path is printed for the report.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnScrollNoTransferTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var host: KilnUiFocus? = null
    private var previous by mutableStateOf(309)
    private var target = 0f
    private val ids = (0 until 8).map { "i$it" }

    private fun show() {
        compose.setContent {
            KilnScreenHost {
                host = LocalKilnUiFocus.current
                KilnFocusGroupHost(id = "g", targets = ids, initialFocus = "i0")
                KilnScrollViewport(horizontal = true, smoothScroll = true, snapType = "x mandatory") {
                    Row(Modifier.width(960.dp).height(200.dp).kilnScroll(true)) {
                        for (id in ids) {
                            val seen = if (id == "i2") Modifier.onGloballyPositioned { target = it.positionInRoot().x }
                            else Modifier
                            Box(seen.kilnSnapArea(KilnSnapAlign.Start)) {
                                Box(Modifier.size(if (id == "i1") previous.dp else 309.dp, 180.dp).kilnButton(id = id, title = id))
                            }
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        compose.runOnUiThread { host!!.controller.request("i1") }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
    }

    /** The widths of the card which is left, frame by frame, as `CompiledPlasmaRowTest` shows them. */
    private val collapse = listOf(292, 237, 199, 175, 159, 147, 139, 132, 128, 125, 123, 122)

    private fun path(shrinksAt: Int?): List<Int> {
        compose.runOnUiThread { host!!.controller.request("i2") }
        return (1..60).map { frame ->
            if (shrinksAt != null) collapse.getOrNull(frame - shrinksAt)?.let { compose.runOnUiThread { previous = it } }
            compose.mainClock.advanceTimeByFrame()
            compose.runOnIdle { target.toInt() }
        }
    }

    @Test fun aShrinkingNeighbourEndsAtTheRightPlace() {
        show()
        // The 300 ms of Android and the start of a transition.
        val seen = path(shrinksAt = 23)
        println("K92 scroll $seen")
        assertEquals("$seen", 0, seen.last())
        assertEquals("the move has ended", 1, seen.takeLast(10).distinct().size)
    }

    /** The neighbour shrinks while the list is in the middle of its way. */
    @Test fun aNeighbourWhichShrinksInTheMiddleEndsAtTheRightPlace() {
        show()
        val seen = path(shrinksAt = 8)
        println("K92 scroll middle $seen")
        assertEquals("$seen", 0, seen.last())
    }

    @Test fun aMoveWithoutAChange() {
        show()
        val seen = path(shrinksAt = null)
        println("K92 scroll still $seen")
        assertEquals("$seen", 0, seen.last())
    }

    @Test fun aNeighbourWhichNeverStopsDoesNotKeepTheMoveForever() {
        show()
        compose.runOnUiThread { host!!.controller.request("i2") }
        repeat(120) {
            compose.runOnUiThread { previous = 200 + it % 2 * 60 }
            compose.mainClock.advanceTimeByFrame()
        }
        previous = 122
        repeat(90) { compose.mainClock.advanceTimeByFrame() }
        // Idle only when no animation waits for frames.
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
    }

    /** Why there is no transfer: what the public API gives includes the `graphicsLayer` around. */
    @Test fun aPlaceWithoutTheMotionFrameStillHasTheLayerAround() {
        var outer: LayoutCoordinates? = null
        var inner: LayoutCoordinates? = null
        compose.setContent {
            Box(Modifier.size(300.dp).onGloballyPositioned { outer = it }) {
                Box(Modifier.graphicsLayer { translationX = 40f }) {
                    Box(Modifier.size(100.dp).onGloballyPositioned { inner = it })
                }
            }
        }
        compose.runOnIdle {
            assertEquals(40f, outer!!.localPositionOf(inner!!, Offset.Zero, includeMotionFrameOfReference = false).x, 0.5f)
        }
    }
}
