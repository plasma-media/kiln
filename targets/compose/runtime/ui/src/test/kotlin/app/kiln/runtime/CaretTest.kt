package app.kiln.runtime

import org.junit.After
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import java.time.Duration
import kiln.generated.kiln34.m_Caret_2e_tsx.Screen_Caret
import kotlin.math.roundToInt
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-39: the caret of a focused field of `fixtures/kiln34/src/Caret.tsx` has the colour Chromium
 * computes for `caret-color` (`conformance/kiln34.golden.json`, `Caret.fields`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CaretTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    /** A focused field blinks its caret: a frame left pending stalls the frames of a later test class. */
    private var shown by mutableStateOf(true)

    @After fun leave() {
        shown = false
        compose.mainClock.advanceTimeBy(100)
        compose.waitForIdle()
    }

    private fun settle() {
        repeat(5) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    /** The colours drawn inside the field over its black background. */
    private fun painted(tag: String): Set<Int> {
        val bounds = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot
        val view = compose.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        val at = IntArray(2)
        val content = compose.activity.findViewById<android.view.View>(android.R.id.content)
        compose.runOnUiThread { content.getLocationInWindow(at) }
        val colors = HashSet<Int>()
        for (x in bounds.left.roundToInt() until bounds.right.roundToInt()) {
            for (y in bounds.top.roundToInt() until bounds.bottom.roundToInt()) {
                val color = bitmap.getPixel(x + at[0], y + at[1]) and 0xffffff
                if (color != 0) colors += color
            }
        }
        return colors
    }

    @Test fun theCaretHasTheColourChromiumComputes() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val fields = JSONObject(File(directory, "kiln34.golden.json").readText()).getJSONArray("Caret.fields")
        compose.setContent { if (shown) KilnScreenHost { Screen_Caret() } }
        settle()
        val expected = StringBuilder()
        val actual = StringBuilder()
        for (index in 0 until fields.length()) {
            val (id, css) = fields.getJSONArray(index).let { it.getString(0) to it.getString(1) }
            val channels = Regex("[\\d.]+").findAll(css).map { it.value.toDouble().toInt() }.toList()
            val color = if (channels.size == 4 && channels[3] == 0) null
                else channels[0] shl 16 or (channels[1] shl 8) or channels[2]
            compose.onNodeWithTag(id).performSemanticsAction(SemanticsActions.RequestFocus)
            settle()
            val drawn = painted(id)
            expected.appendLine("$id ${color?.toString(16) ?: "none"}")
            // Antialiasing may add shades of the same colour; the colour itself has to be there.
            actual.appendLine("$id " + when {
                drawn.isEmpty() -> "none"
                color != null && color in drawn -> color.toString(16)
                else -> drawn.joinToString { it.toString(16) }
            })
        }
        assertEquals(expected.toString(), actual.toString())
    }
}
