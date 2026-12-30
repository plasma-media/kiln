package app.kiln.runtime

import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import java.time.Duration
import kiln.generated.m_screens.m_Reveal_2e_tsx.Screen_Reveal
import kotlin.math.abs
import kotlin.math.exp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-88: the screen of the report from TSX to the pixels. One press moves the list from where it is
 * by one spring, also to a row which is not measured yet: no jump, no stop on the way.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledKiln88Test {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    /** The top of the row [id] in pixels, or null while it is not composed. */
    private fun top(id: String): Int? {
        fun find(node: SemanticsNode): Int? =
            if (node.config.getOrNull(SemanticsProperties.ContentDescription)?.firstOrNull() == id) {
                node.positionInRoot.y.toInt()
            } else {
                node.children.firstNotNullOfOrNull(::find)
            }
        return find(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
    }

    /** Presses [key] and follows the row which gets focus: it starts one row (340) away. */
    private fun press(key: Int, id: String, from: Int) {
        // `pressKey` of the test rule holds the key for 50 ms of the clock: three frames of the move.
        compose.runOnUiThread {
            val down = SystemClock.uptimeMillis()
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                compose.activity.dispatchKeyEvent(KeyEvent(down, SystemClock.uptimeMillis(), action, key, 0))
            }
        }
        val path = listOf(from) + (0 until 40).map {
            compose.mainClock.advanceTimeByFrame()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
            top(id) ?: from
        }
        println("K88 report $id $path")
        assertEquals("$path", 0, path.last())
        // A row above is composed only once the list has moved by a pixel towards it.
        val start = path.indexOfFirst { abs(it - from) > 2 }
        val w = 6.638 / 0.275
        // The first frame after the press only starts the clock of the spring.
        for (i in start until path.size) {
            val t = (i - 1) * 0.016
            val expected = from - from * (1 - (1 + w * t) * exp(-w * t))
            assertTrue("frame $i: $path, expected $expected", abs(path[i] - expected) <= 5)
        }
    }

    @Test fun onePressDownAndUpIsOneSpringEach() {
        compose.setContent { Screen_Reveal() }
        repeat(4) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
        compose.mainClock.autoAdvance = false
        press(KeyEvent.KEYCODE_DPAD_DOWN, "r1", 340)
        press(KeyEvent.KEYCODE_DPAD_UP, "r0", -340)
    }
}
