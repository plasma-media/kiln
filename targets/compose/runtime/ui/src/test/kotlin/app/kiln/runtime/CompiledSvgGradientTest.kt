package app.kiln.runtime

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
import kiln.generated.svggradient.m_Gradients_2e_tsx.Screen_Gradients
import kotlin.math.abs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-62: `<linearGradient>`. The screen of `fixtures/svg-gradient` as the compiler emits it, against
 * the colour Chromium has every four pixels of every drawing (`conformance/svg-gradient.mjs`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledSvgGradientTest {
    @get:Rule(order = 0) val drain = object : ExternalResource() {
        override fun after() { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1)) }
    }

    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private fun settle() {
        repeat(12) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun picture(): Bitmap {
        val view = compose.activity.window.decorView
        val picture = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(picture)) }
        return picture
    }

    private fun compare(state: String, expected: JSONObject, out: MutableList<String>) {
        settle()
        val picture = picture()
        System.getenv("KILN_SHOTS")?.let { dir ->
            File(dir, "compose-$state.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        for (id in expected.keys()) {
            val cell = expected.getJSONObject(id)
            val rect = cell.getJSONArray("rect")
            val rows = cell.getJSONArray("rows")
            var worst = 0
            var bad = 0
            var total = 0
            var where = ""
            for (row in 0 until rows.length()) {
                val line = rows.getString(row)
                for (column in 0 until line.length / 6) {
                    val x = rect.getInt(0) + 2 + column * 4
                    val y = rect.getInt(1) + 2 + row * 4
                    val actual = picture.getPixel(x, y)
                    val wanted = line.substring(column * 6, column * 6 + 6).toInt(16)
                    val difference = listOf(16, 8, 0).maxOf { abs(((actual shr it) and 255) - ((wanted shr it) and 255)) }
                    total++
                    if (difference > Tolerance) bad++
                    if (difference > worst) {
                        worst = difference
                        where = "($x,$y) #%06x for #%06x".format(actual and 0xffffff, wanted)
                    }
                }
            }
            // An anti-aliased edge of a shape may take a sample or two.
            if (bad * 50 > total) out.add("$state $id: $bad of $total samples differ, worst $worst at $where")
        }
    }

    @Test fun everyDrawingLooksAsInChromium() {
        val golden = JSONObject(File("../../../../conformance/svg-gradient.golden.json").readText())
        compose.setContent { Screen_Gradients("button") }
        val out = mutableListOf<String>()
        compare("start", golden.getJSONObject("start"), out)
        compose.onNodeWithTag("theme", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        compare("night", golden.getJSONObject("night"), out)
        compose.onNodeWithTag("focus", useUnmergedTree = true).performSemanticsAction(SemanticsActions.RequestFocus)
        compare("focus", golden.getJSONObject("focus"), out)
        assertTrue(out.joinToString("\n"), out.isEmpty())
    }

    /** `transition` of the `color` of a button recolours the gradient on its way, as it does a solid fill. */
    @Test fun aGradientFollowsTheTransitionOfTheColour() {
        compose.setContent { Screen_Gradients("button") }
        settle()
        val box = compose.onNodeWithTag("focused", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        fun top() = (picture().getPixel(box.center.x.toInt(), box.top.toInt() + 1) shr 16) and 255
        val before = top()
        compose.mainClock.autoAdvance = false
        compose.onNodeWithTag("focus", useUnmergedTree = true).performSemanticsAction(SemanticsActions.RequestFocus)
        compose.mainClock.advanceTimeBy(50)
        shadowOf(Looper.getMainLooper()).idle()
        val halfway = top()
        compose.mainClock.advanceTimeBy(1000)
        shadowOf(Looper.getMainLooper()).idle()
        val after = top()
        assertTrue("$before $halfway $after", before < 30 && after > 220 && halfway in 40..215)
    }

    /** A brush is made once: again only when a colour of its stops changes. */
    @Test fun aBrushIsKeptWhileItsColoursStay() {
        val gradient = KilnSvgGradient(
            false, 0f, 0f, 1f, 0f,
            listOf(KilnSvgStop(0f, KilnSvgColor.CurrentColor), KilnSvgStop(1f, KilnSvgColor.Fixed(androidx.compose.ui.graphics.Color.Blue))),
        )
        val shape = KilnSvgShape.Rectangle(0f, 0f, 10f, 10f, 0f, 0f, KilnSvgPaint(fill = KilnSvgGradientFill(gradient)))
        lateinit var brushes: KilnSvgBrushes
        compose.setContent { brushes = rememberKilnSvgBrushes(KilnSvgIcon(0f, 0f, 10f, 10f, listOf(shape))) }
        compose.waitForIdle()
        val red = brushes.brush(shape, androidx.compose.ui.graphics.Color.Red)
        assertTrue(red === brushes.brush(shape, androidx.compose.ui.graphics.Color.Red))
        val green = brushes.brush(shape, androidx.compose.ui.graphics.Color.Green)
        assertTrue(red !== green)
        assertEquals(green, brushes.brush(shape, androidx.compose.ui.graphics.Color.Green))
    }

    private companion object {
        /** Of 255 per channel. */
        const val Tolerance = 6
    }
}
