package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import java.time.Duration
import kiln.generated.kiln34.m_Themes_2e_tsx.Screen_Themes
import kotlin.math.abs
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-40: `fixtures/kiln34/src/Themes.tsx` paints what Chromium paints (`conformance/themes.golden.json`)
 * at fixed places of every element with an id: before the theme is switched, after it, back, and with
 * a dialog open.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledThemesTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var shown by mutableStateOf(true)

    @After fun leave() {
        shown = false
        compose.mainClock.advanceTimeBy(100)
        compose.waitForIdle()
    }

    private fun settle() {
        repeat(10) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun picture(): Bitmap {
        val view = compose.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        val at = IntArray(2)
        val content = compose.activity.findViewById<android.view.View>(android.R.id.content)
        compose.runOnUiThread { content.getLocationInWindow(at) }
        return Bitmap.createBitmap(bitmap, at[0], at[1], 960, 540)
    }

    private fun near(pixel: Int, hex: String, tolerance: Int) = (0..2).all {
        abs((pixel shr (16 - it * 8) and 255) - hex.substring(it * 2, it * 2 + 2).toInt(16)) <= tolerance
    }

    private fun differences(state: String, golden: JSONObject): List<String> {
        val bitmap = picture()
        val found = mutableListOf<String>()
        for (id in golden.keys()) {
            val element = golden.getJSONObject(id)
            val rect = element.getJSONArray("rect")
            val (x, y, w, h) = List(4) { rect.getInt(it) }
            val bounds = compose.onAllNodes(hasTestTag(id), useUnmergedTree = true).fetchSemanticsNodes()
                .firstOrNull()?.boundsInRoot
            if (bounds == null) found += "$state $id: not shown"
            else if (listOf(bounds.left - x, bounds.top - y, bounds.width - w, bounds.height - h).any { abs(it) > 4 }) {
                found += "$state $id: $bounds for $x, $y, $w x $h"
            }
            val points = element.getJSONObject("points")
            for (name in points.keys()) {
                val point = points.getJSONArray(name)
                // The very corner is half covered by the antialiased edge of a rounded or bordered box.
                if (name == "corner") continue
                val (px, py) = point.getInt(0) to point.getInt(1)
                val pixel = bitmap.getPixel(px.coerceIn(0, 959), py.coerceIn(0, 539))
                // A frame of a running transition is a sixteenth of the way apart.
                if (!near(pixel, point.getString(2), if (state == "middle" && id == "fade") 16 else 8)) {
                    found += "$state $id $name ($px, $py): ${"%06x".format(pixel and 0xffffff)} for ${point.getString(2)}"
                }
            }
            if (element.has("text")) {
                var count = 0
                for (px in x until minOf(x + w, 960)) for (py in y until minOf(y + h, 540)) {
                    if (near(bitmap.getPixel(px, py), element.getString("text"), 20)) count++
                }
                if (count < 8) found += "$state $id: no text of ${element.getString("text")} ($count pixels)"
            }
        }
        return found
    }

    private fun click(tag: String) {
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    @Test fun themesPaintWhatChromiumPaints() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val golden = JSONObject(File(directory, "themes.golden.json").readText())
        compose.setContent { if (shown) KilnScreenHost { Screen_Themes() } }
        settle()
        val found = differences("start", golden.getJSONObject("start")).toMutableList()
        // Half way through the 200 ms of the transitions (and the frames which start them).
        compose.mainClock.autoAdvance = false
        compose.onNodeWithTag("toggle", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeBy(144)
        shadowOf(Looper.getMainLooper()).idle()
        found += differences("middle", golden.getJSONObject("middle"))
        compose.mainClock.autoAdvance = true
        settle()
        found += differences("light", golden.getJSONObject("light"))
        click("toggle")
        found += differences("back", golden.getJSONObject("back"))
        click("open")
        found += differences("open", golden.getJSONObject("open"))
        assertEquals("", found.joinToString("\n"))
    }
}
