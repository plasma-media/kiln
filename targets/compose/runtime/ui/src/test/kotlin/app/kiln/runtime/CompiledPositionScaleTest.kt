package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.pressKey
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration
import kotlin.math.abs

/**
 * KILN-80: single-value positions (`background-position`, `radial-gradient`, `transform-origin`) and `scale(0)`
 * as compiled Kotlin against Chromium (`conformance/position-scale.mjs`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h1200dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledPositionScaleTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val golden by lazy {
        JSONObject(File(requireNotNull(System.getProperty("kiln.layout.fixtures")), "position-scale.golden.json").readText())
    }

    private fun settle(advanceMs: Long = 1000) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
        if (advanceMs > 0) {
            compose.mainClock.advanceTimeBy(advanceMs)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun picture(width: Int, height: Int): Bitmap {
        val view = compose.activity.window.decorView
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        return bitmap
    }

    @Test fun backgroundPositionAndRadialCenterMatchChromiumPixels() {
        compose.setContent { compiledPositionScaleScreens.getValue("Positions")() }
        settle(0)
        val bitmap = picture(960, 540)
        val expected = golden.getJSONObject("Positions")
        val out = mutableListOf<String>()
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
                for (col in 0 until line.length / 6) {
                    val x = rect.getInt(0) + 2 + col * 4
                    val y = rect.getInt(1) + 2 + row * 4
                    val actual = bitmap.getPixel(x, y)
                    val wanted = line.substring(col * 6, col * 6 + 6).toInt(16)
                    val diff = listOf(16, 8, 0).maxOf { abs(((actual shr it) and 255) - ((wanted shr it) and 255)) }
                    total++
                    if (diff > PixelTolerance) bad++
                    if (diff > worst) {
                        worst = diff
                        where = "($x,$y) #%06x for #%06x".format(actual and 0xffffff, wanted)
                    }
                }
            }
            if (bad * 50 > total) out += "$id: $bad of $total samples differ, worst $worst at $where"
        }
        assertTrue("${out.size} pixel differences:\n" + out.joinToString("\n"), out.isEmpty())
    }

    private fun collectBounds(): Map<String, Pair<List<Float>, List<Float>>> {
        val boxes = mutableMapOf<String, Pair<List<Float>, List<Float>>>()
        fun collect(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                val b = node.boundsInRoot
                val visual = listOf(b.left, b.top, b.width, b.height)
                val layout = listOf(node.positionInRoot.x, node.positionInRoot.y,
                    node.size.width.toFloat(), node.size.height.toFloat())
                boxes[tag] = visual to layout
            }
            node.children.forEach(::collect)
        }
        collect(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        return boxes
    }

    @Test fun transformOriginAndScaleZeroMatchChromiumBounds() {
        compose.setContent { compiledPositionScaleScreens.getValue("Scales")() }
        val scales = golden.getJSONObject("Scales")
        val out = mutableListOf<String>()

        fun compare(state: String) {
            settle()
            val boxes = collectBounds()
            val bitmap = picture(960, 1200)
            val expected = scales.getJSONObject(state)
            for (id in expected.keys()) {
                val rect = expected.getJSONArray(id).let { a -> List(4) { a.getDouble(it).toFloat() } }
                val entry = boxes[id]
                if (entry == null) {
                    if (rect[2] > 0f && rect[3] > 0f) out += "$state $id: missing, Chromium $rect"
                    continue
                }
                val (found, layout) = entry
                if (rect[2] == 0f || rect[3] == 0f) {
                    // Compose returns Rect.Zero for singular graphicsLayer matrices (scaleX == 0 || scaleY == 0).
                    if (found[2] > 0f || found[3] > 0f) {
                        out += "$state $id: expected collapsed bounds (Chromium $rect), Compose $found"
                    }
                    // When both axes are 0, `positionInRoot` maps the origin to the collapsed point, matching Chromium's (x, y).
                    if (rect[2] == 0f && rect[3] == 0f &&
                        (abs(layout[0] - rect[0]) > BoundsTolerance || abs(layout[1] - rect[1]) > BoundsTolerance)) {
                        out += "$state $id: collapsed point Chromium (${rect[0]}, ${rect[1]}), Compose (${layout[0]}, ${layout[1]})"
                    }
                    // Also confirm zero element pixels (#3366cc / #cc3333) painted around the collapsed center.
                    val cx = rect[0].toInt().coerceIn(0, 959)
                    val cy = rect[1].toInt().coerceIn(0, 1199)
                    val px = bitmap.getPixel(cx, cy) and 0xffffff
                    if (px == 0x3366cc || px == 0xcc3333) {
                        out += "$state $id: scale(0) painted #%06x at ($cx, $cy)".format(px)
                    }
                } else if (rect.indices.any { abs(rect[it] - found[it]) > BoundsTolerance }) {
                    out += "$state $id: Chromium $rect, Compose $found"
                }
            }
        }

        compare("rest")
        for (state in listOf("on", "off")) {
            compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
            compare(state)
        }
        assertTrue("${out.size} bounds differences:\n" + out.joinToString("\n"), out.isEmpty())
    }

    private fun clickGoAndPump() {
        compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        repeat(3) { compose.mainClock.advanceTimeByFrame() }
    }

    @Test fun scaleZeroTransitionAndLeavingAnimateMidway() {
        compose.mainClock.autoAdvance = false
        compose.setContent { compiledPositionScaleScreens.getValue("Scales")() }
        compose.mainClock.advanceTimeBy(500)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()

        // Toggle on: sc_trans_to0 goes 1 -> 0, sc_trans_from0 goes 0 -> 1, sc_leaving goes 1 -> 0.
        clickGoAndPump()
        compose.mainClock.advanceTimeBy(60)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        compose.waitForIdle()
        val midOn = collectBounds()
        val to0MidW = midOn.getValue("sc_trans_to0").first[2]
        val from0MidW = midOn.getValue("sc_trans_from0").first[2]
        val leavingMidW = midOn["sc_leaving"]?.first?.get(2) ?: -1f
        assertTrue("sc_trans_to0 midpoint width expected ~40, got $to0MidW", to0MidW in 15f..65f)
        assertTrue("sc_trans_from0 midpoint width expected ~40, got $from0MidW", from0MidW in 15f..65f)
        assertTrue("sc_leaving midpoint width expected ~40, got $leavingMidW", leavingMidW in 15f..65f)

        // Finish transition on, then toggle off to verify reverse direction.
        compose.mainClock.advanceTimeBy(400)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
        val endOn = collectBounds()
        assertTrue("sc_trans_to0 end width expected 0, got ${endOn.getValue("sc_trans_to0").first[2]}", endOn.getValue("sc_trans_to0").first[2] < 1f)
        assertTrue("sc_trans_from0 end width expected ~80, got ${endOn.getValue("sc_trans_from0").first[2]}", abs(endOn.getValue("sc_trans_from0").first[2] - 80f) < 2f)

        clickGoAndPump()
        compose.mainClock.advanceTimeBy(60)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        compose.waitForIdle()
        val midOff = collectBounds()
        val to0RevW = midOff.getValue("sc_trans_to0").first[2]
        val from0RevW = midOff.getValue("sc_trans_from0").first[2]
        assertTrue("sc_trans_to0 reverse midpoint width expected ~40, got $to0RevW", to0RevW in 15f..65f)
        assertTrue("sc_trans_from0 reverse midpoint width expected ~40, got $from0RevW", from0RevW in 15f..65f)
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun scaleZeroButtonFocusAndClickBehaviour() {
        compose.setContent { compiledPositionScaleScreens.getValue("Scales")() }
        settle()
        fun statusText(): String = compose.onNodeWithTag("sc_status", useUnmergedTree = true)
            .fetchSemanticsNode().config.getOrNull(SemanticsProperties.Text)
            ?.joinToString("") { it.text } ?: ""
        compose.onNodeWithTag("sc_btn").performSemanticsAction(SemanticsActions.RequestFocus)
        settle(0)
        val afterFocus = statusText()
        compose.onNodeWithTag("sc_btn").performKeyInput { pressKey(Key.Enter) }
        settle(0)
        val afterEnter = statusText()
        compose.onNodeWithTag("sc_btn").performSemanticsAction(SemanticsActions.OnClick)
        settle(0)
        val afterClick = statusText()
        println("KILN-80 buttonProbe Compose: afterFocus=$afterFocus afterEnter=$afterEnter afterClick=$afterClick")
        assertTrue("expected focus on scale(0) button (status ends with 1), got $afterFocus", afterFocus.endsWith("1"))
        assertTrue("expected Enter click on scale(0) button (status 11), got $afterEnter", afterEnter == "11")
        assertTrue("expected OnClick on scale(0) button (status 21), got $afterClick", afterClick == "21")
    }

    private companion object {
        const val PixelTolerance = 8
        const val BoundsTolerance = 4f
    }
}
