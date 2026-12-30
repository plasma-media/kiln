package app.kiln.runtime

import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-98: a held key is one animation however long it is held. In each frame the list is where the
 * spring puts it with the speed it had and the way there still is; the limit of a move counts from
 * the last change of its goal.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnScrollHoldTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val ids = (0 until 90).map { "i$it" }
    private val registry = KilnVirtualListRegistry()
    /** The place of the first item of a `Scroll`, the way back from its start. */
    private var scrolled = 0f

    private fun showList(horizontal: Boolean) {
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    KilnFocusGroupHost(id = "g", targets = ids, listId = "l", initialFocus = "i0")
                    KilnVirtualList(
                        items = ids, keyed = { it }, direction = if (horizontal) "horizontal" else "vertical",
                        overscan = 0.0, prefetch = 0.0, id = "l", smoothScroll = true,
                        modifier = Modifier.width(500.dp).height(488.dp),
                    ) { item, _ -> Box(Modifier.size(600.dp, 544.dp).kilnButton(id = item(), title = item())) }
                }
            }
        }
    }

    private fun showScroll(horizontal: Boolean) {
        compose.setContent {
            KilnScreenHost {
                KilnFocusGroupHost(id = "g", targets = ids, initialFocus = "i0")
                KilnScrollViewport(horizontal = horizontal, smoothScroll = true) {
                    val box = Modifier.width(500.dp).height(488.dp).kilnScroll(horizontal)
                    val content = @androidx.compose.runtime.Composable {
                        for (id in ids) {
                            val seen = if (id == "i0") Modifier.onGloballyPositioned {
                                scrolled = -(if (horizontal) it.positionInRoot().x else it.positionInRoot().y)
                            } else Modifier
                            Box(seen.size(600.dp, 544.dp).kilnButton(id = id, title = id))
                        }
                    }
                    if (horizontal) Row(box) { content() } else Column(box) { content() }
                }
            }
        }
    }

    private fun hold(horizontal: Boolean, list: Boolean, every: Int) {
        if (list) showList(horizontal) else showScroll(horizontal)
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        val item = if (horizontal) 600 else 544
        fun position(): Int = if (!list) scrolled.roundToInt() else registry.lists.getValue("l").state.let {
            it.firstVisibleItemIndex * item + it.firstVisibleItemScrollOffset
        }
        // The spring of the runtime with the goal known: item `n` after `n` repeats.
        val spring = KilnScrollSpring(16_666_666L)
        var at = 0f
        var goal = 0f
        var time = 0L
        var repeats = 0
        val failures = mutableListOf<String>()
        // 4 s of a held key, then time to arrive.
        for (frame in 0 until 250 + 60) {
            if (frame < 250 && frame % every == 0) {
                val repeat = repeats++
                compose.runOnUiThread {
                    compose.activity.dispatchKeyEvent(
                        KeyEvent(0, 0, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, repeat),
                    )
                }
                goal = (repeats * item).toFloat()
            }
            compose.mainClock.advanceTimeByFrame()
            time += 16_000_000L
            val left = goal - at
            at += left - spring.step(time, left)
            val seen = compose.runOnIdle { position() }
            if (abs(seen - at) > 3f) failures += "frame $frame: $seen, not $at"
        }
        assertEquals("${failures.size} frames off, first ${failures.take(5)}", 0, failures.size)
        assertEquals(repeats * item, compose.runOnIdle { position() })
        if (list) assertEquals(1, registry.lists.getValue("l").scroller()!!.runs)
    }

    @Test fun aColumnListAt50() = hold(horizontal = false, list = true, every = 3)

    @Test fun aColumnListAt100() = hold(horizontal = false, list = true, every = 6)

    @Test fun aRowListAt50() = hold(horizontal = true, list = true, every = 3)

    @Test fun aRowListAt100() = hold(horizontal = true, list = true, every = 6)

    @Test fun aColumnScrollAt50() = hold(horizontal = false, list = false, every = 3)

    @Test fun aColumnScrollAt100() = hold(horizontal = false, list = false, every = 6)

    @Test fun aRowScrollAt50() = hold(horizontal = true, list = false, every = 3)

    @Test fun aRowScrollAt100() = hold(horizontal = true, list = false, every = 6)
}
