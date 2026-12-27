package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import java.time.Duration
import kiln.generated.kiln48.m_SheetFlex_2e_tsx.Screen_SheetFlex
import kiln.generated.kiln48.m_SheetCaps_2e_tsx.Screen_SheetCaps
import kiln.generated.kiln48.m_Pad_2e_tsx.Screen_Pad
import kiln.generated.kiln48.m_DpadShelves_2e_tsx.Screen_DpadShelves
import kiln.generated.kiln48.m_DpadColumnAuto_2e_tsx.Screen_DpadColumnAuto
import kiln.generated.kiln48.m_DpadColumn_2e_tsx.Screen_DpadColumn
import kiln.generated.kiln48.m_DpadAuto_2e_tsx.Screen_DpadAuto
import kiln.generated.kiln48.m_DpadEnd_2e_tsx.Screen_DpadEnd
import kiln.generated.kiln48.m_DpadCenter_2e_tsx.Screen_DpadCenter
import kiln.generated.kiln48.m_DpadStart_2e_tsx.Screen_DpadStart
import kiln.generated.kiln48.m_DpadNone_2e_tsx.Screen_DpadNone
import kiln.generated.kiln48.m_PadPercent_2e_tsx.Screen_PadPercent
import kiln.generated.kiln48.m_Auto_2e_tsx.Screen_Auto
import kiln.generated.kiln48.m_Border_2e_tsx.Screen_Border
import kiln.generated.kiln48.m_Changing_2e_tsx.Screen_Changing
import kiln.generated.kiln48.m_Radius_2e_tsx.Screen_Radius
import kiln.generated.kiln48.m_RadiusPlain_2e_tsx.Screen_RadiusPlain
import kiln.generated.kiln48.m_Cross_2e_tsx.Screen_Cross
import kiln.generated.kiln48.m_Cond_2e_tsx.Screen_Cond
import kiln.generated.kiln48.m_Media_2e_tsx.Screen_Media
import kiln.generated.kiln48.m_Rootless_2e_tsx.Screen_Rootless
import kiln.generated.kiln48.m_Short_2e_tsx.Screen_Short
import kiln.generated.kiln48.m_Footer_2e_tsx.Screen_Footer
import kiln.generated.kiln48.m_Percent_2e_tsx.Screen_Percent
import kiln.generated.kiln48.m_Absolute_2e_tsx.Screen_Absolute
import kiln.generated.kiln48.m_Horizontal_2e_tsx.Screen_Horizontal
import kiln.generated.kiln48.m_HorizontalTall_2e_tsx.Screen_HorizontalTall
import kiln.generated.kiln48.m_Hidden_2e_tsx.Screen_Hidden
import kiln.generated.kiln48.m_SnapNone_2e_tsx.Screen_SnapNone
import kiln.generated.kiln48.m_SnapStart_2e_tsx.Screen_SnapStart
import kiln.generated.kiln48.m_SnapCenter_2e_tsx.Screen_SnapCenter
import kiln.generated.kiln48.m_SnapEnd_2e_tsx.Screen_SnapEnd
import kiln.generated.kiln48.m_ListPad_2e_tsx.Screen_ListPad
import kiln.generated.kiln48.m_ListPadX_2e_tsx.Screen_ListPadX
import kiln.generated.kiln48.m_Wide_2e_tsx.Screen_Wide
import kiln.generated.kiln48.m_WideGap_2e_tsx.Screen_WideGap
import kiln.generated.kiln48.m_Tall_2e_tsx.Screen_Tall
import kiln.generated.kiln48.m_TallGap_2e_tsx.Screen_TallGap
import kiln.generated.kiln48.m_Parts_2e_tsx.Screen_Parts
import kiln.generated.kiln48.m_PanelPct_2e_tsx.Screen_PanelPct
import kiln.generated.kiln48.m_ScrollGrow_2e_tsx.Screen_ScrollGrow
import kiln.generated.kiln48.m_ScrollGrowMore_2e_tsx.Screen_ScrollGrowMore
import kiln.generated.kiln48.m_Shelf_2e_tsx.Screen_Shelf
import kiln.generated.kiln48.m_KeysNone_2e_tsx.Screen_KeysNone
import kiln.generated.kiln48.m_KeysStart_2e_tsx.Screen_KeysStart
import kiln.generated.kiln48.m_KeysCenter_2e_tsx.Screen_KeysCenter
import kiln.generated.kiln48.m_KeysEnd_2e_tsx.Screen_KeysEnd
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-48: scroll containers with padding and lists with `itemSize`. After the same scrolling and the
 * same focus moves as in `conformance/kiln48.mjs`, every element is where Chromium has it and the
 * screen has its colour every ten pixels, so the edge of each clip is the same.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln48Test {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<Pair<String, @Composable () -> Unit>>("" to {})

    private val screens = mapOf<String, @Composable () -> Unit>(
        "Changing" to { Screen_Changing() },
        "Auto" to { Screen_Auto() },
        "Rootless" to { Screen_Rootless() },
        "SheetFlex" to { Screen_SheetFlex() },
        "SheetCaps" to { Screen_SheetCaps() },
        "Pad" to { Screen_Pad() },
        "PadPercent" to { Screen_PadPercent() },
        "Border" to { Screen_Border() },
        "Radius" to { Screen_Radius() },
        "RadiusPlain" to { Screen_RadiusPlain() },
        "Cross" to { Screen_Cross() },
        "Cond" to { Screen_Cond() },
        "Media" to { Screen_Media() },
        "Short" to { Screen_Short() },
        "Footer" to { Screen_Footer() },
        "Percent" to { Screen_Percent() },
        "Absolute" to { Screen_Absolute() },
        "Horizontal" to { Screen_Horizontal() },
        "HorizontalTall" to { Screen_HorizontalTall() },
        "Hidden" to { Screen_Hidden() },
        "SnapNone" to { Screen_SnapNone() },
        "SnapStart" to { Screen_SnapStart() },
        "SnapCenter" to { Screen_SnapCenter() },
        "SnapEnd" to { Screen_SnapEnd() },
        "ListPad" to { Screen_ListPad() },
        "ListPadX" to { Screen_ListPadX() },
        "Wide" to { Screen_Wide() },
        "WideGap" to { Screen_WideGap() },
        "Tall" to { Screen_Tall() },
        "TallGap" to { Screen_TallGap() },
        "Parts" to { Screen_Parts() },
        "Shelf" to { Screen_Shelf() },
        "KeysNone" to { Screen_KeysNone() },
        "KeysStart" to { Screen_KeysStart() },
        "KeysCenter" to { Screen_KeysCenter() },
        "KeysEnd" to { Screen_KeysEnd() },
        "DpadShelves" to { Screen_DpadShelves() },
        "DpadColumnAuto" to { Screen_DpadColumnAuto() },
        "DpadColumn" to { Screen_DpadColumn() },
        "DpadAuto" to { Screen_DpadAuto() },
        "DpadEnd" to { Screen_DpadEnd() },
        "DpadCenter" to { Screen_DpadCenter() },
        "DpadStart" to { Screen_DpadStart() },
        "DpadNone" to { Screen_DpadNone() },
        "PanelPct" to { Screen_PanelPct() },
        "ScrollGrow" to { Screen_ScrollGrow() },
        "ScrollGrowMore" to { Screen_ScrollGrowMore() },
    )

    private fun settle() {
        repeat(12) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun node(id: String) = compose.onNodeWithTag(id, useUnmergedTree = true)

    private fun found(id: String) = compose.onAllNodes(androidx.compose.ui.test.hasTestTag(id), useUnmergedTree = true)
        // A lazy list keeps composed what it does not place.
        .fetchSemanticsNodes().firstOrNull { it.layoutInfo.isPlaced }

    private fun grid(): List<String> {
        val view = compose.activity.window.decorView
        val picture = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(picture)) }
        val letters = mapOf(
            "000" to 'k', "333" to '-', "0f0" to 'g', "00f" to 'b', "f00" to 'r', "fff" to 'w', "0ff" to 'c', "f0f" to 'm',
        )
        return (5 until 540 step 10).map { y ->
            (5 until 960 step 10).map { x ->
                val color = picture.getPixel(x, y)
                val key = listOf(16, 8, 0).map { (color shr it) and 255 }.joinToString("") {
                    if (it > 224) "f" else if (it in 41..63) "3" else if (it < 24) "0" else "?"
                }
                letters[key] ?: '?'
            }.joinToString("")
        }
    }

    private fun press(name: String) {
        val code = mapOf(
            "ArrowLeft" to KeyEvent.KEYCODE_DPAD_LEFT, "ArrowRight" to KeyEvent.KEYCODE_DPAD_RIGHT,
            "ArrowUp" to KeyEvent.KEYCODE_DPAD_UP, "ArrowDown" to KeyEvent.KEYCODE_DPAD_DOWN,
        ).getValue(name)
        val down = SystemClock.uptimeMillis()
        compose.runOnUiThread {
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                compose.activity.dispatchKeyEvent(KeyEvent(down, SystemClock.uptimeMillis(), action, code, 0))
            }
        }
    }

    private fun JSONArray.strings() = (0 until length()).map { getString(it) }

    private fun extent(id: String, vertical: Boolean): Float? {
        val config = found(id)?.config ?: return null
        val range = config.getOrNull(
            if (vertical) SemanticsProperties.VerticalScrollAxisRange else SemanticsProperties.HorizontalScrollAxisRange,
        ) ?: return null
        return range.maxValue()
    }

    private fun scroll(id: String, vertical: Boolean, delta: Float) {
        node(id).performSemanticsAction(SemanticsActions.ScrollBy) { it(if (vertical) 0f else delta, if (vertical) delta else 0f) }
        settle()
    }

    /**
     * [itemSize] is set for lists whose items overflow their boxes: a lazy list drops an item once its
     * box has left the list, with whatever still shows of its overflow.
     */
    private fun compare(name: String, entry: JSONObject, expected: JSONObject, out: MutableList<String>) {
        val scroller = entry.getString("scroll")
        expected.optJSONArray("scrollExtent")?.let { wanted ->
            val actual = listOf(extent(scroller, false) ?: 0f, extent(scroller, true) ?: 0f)
            if ((0..1).any { abs(actual[it] - wanted.getInt(it)) > 1f }) {
                out.add("$name $scroller scrolls by $actual, Chromium by $wanted")
            }
        }
        val vertical = entry.optString("axis") != "x"
        val itemSize = entry.optInt("itemSize")
        // Where the lists inside the first one end; the DOM list keeps one more item mounted past it.
        val bounds = entry.optJSONArray("bounds")
        val rects = expected.getJSONObject("rects")
        val container = rects.getJSONArray(scroller)
        val low = container.getInt(if (vertical) 1 else 0)
        val high = low + container.getInt(if (vertical) 3 else 2)
        for (id in rects.keys()) {
            val rect = rects.getJSONArray(id)
            val start = rect.getInt(if (vertical) 1 else 0)
            val shown = start < high && start + rect.getInt(if (vertical) 3 else 2) > low &&
                (bounds == null || rect.getInt(0) < bounds.getInt(0) && rect.getInt(1) < bounds.getInt(1))
            val node = found(id)
            if (node == null) {
                if (shown && !(itemSize > 0 && start + itemSize <= low)) out.add("$name $id is not there")
                continue
            }
            val actual = listOf(
                node.positionInRoot.x, node.positionInRoot.y, node.size.width.toFloat(), node.size.height.toFloat(),
            )
            if ((0..3).any { abs(actual[it] - rect.getInt(it)) > 1f }) {
                out.add("$name $id at ${actual.map { it.toInt() }}, Chromium $rect")
            }
        }
        val wanted = expected.getJSONArray("grid").strings()
        val actual = grid()
        val wrong = mutableListOf<String>()
        for (row in wanted.indices) for (column in wanted[row].indices) {
            // `?` is a point on a rounded edge, which the two antialias differently.
            if (wanted[row][column] != '?' && actual[row][column] != '?' && wanted[row][column] != actual[row][column]) {
                wrong.add("(${column * 10 + 5},${row * 10 + 5}) ${actual[row][column]} for ${wanted[row][column]}")
            }
        }
        if (wrong.isNotEmpty()) out.add("$name: ${wrong.size} points differ, first ${wrong.take(4)}")
    }

    @Test fun everyScreenScrollsAndClipsAsInChromium() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(File(directory, "kiln48.cases.json").readText())
        val golden = JSONObject(File(directory, "kiln48.golden.json").readText())
        val failures = mutableListOf<String>()
        compose.setContent { key(screen.first) { screen.second() } }
        for (index in 0 until cases.length()) {
            val entry = cases.getJSONObject(index)
            val name = entry.getString("name")
            screen = name to screens.getValue(entry.optString("screen", name))
            settle()
            val scroller = entry.getString("scroll")
            val vertical = entry.optString("axis") != "x"
            val shots = golden.getJSONObject(name)
            val clicks = entry.optJSONArray("clicks")
            if (clicks != null) {
                compare("$name start", entry, shots.getJSONObject("start"), failures)
                clicks.strings().forEachIndexed { step, id ->
                    node(id).performClick()
                    settle()
                    compare("$name $step-$id", entry, shots.getJSONObject("$step-$id"), failures)
                }
                continue
            }
            val keys = entry.optJSONArray("keys")
            if (keys != null) {
                compare("$name start", entry, shots.getJSONObject("start"), failures)
                val held = entry.optBoolean("held")
                // A held key repeats with frames between, and the list has not come to rest.
                if (held) compose.mainClock.autoAdvance = false
                keys.strings().forEachIndexed { step, key ->
                    press(key)
                    if (held) {
                        compose.mainClock.advanceTimeByFrame()
                    } else {
                        settle()
                        compare("$name $step-$key", entry, shots.getJSONObject("$step-$key"), failures)
                    }
                }
                if (held) {
                    compose.mainClock.autoAdvance = true
                    settle()
                    compare("$name held", entry, shots.getJSONObject("held"), failures)
                }
                continue
            }
            val focus = entry.optJSONArray("focus")
            if (focus != null) {
                focus.strings().forEachIndexed { step, id ->
                    if (found(id) == null) {
                        failures.add("$name: $id is not there to focus")
                    } else {
                        node(id).performSemanticsAction(SemanticsActions.RequestFocus)
                        settle()
                        compare("$name $step-$id", entry, shots.getJSONObject("$step-$id"), failures)
                    }
                }
                continue
            }
            val scrolled = listOf(scroller) + (entry.optJSONArray("also")?.strings() ?: emptyList())
            val length = shots.optDouble("extent", 0.0).toFloat()
            // A lazy list does not tell its length in pixels; its places at the end do.
            if (shots.has("extent") && !entry.has("also") && !name.startsWith("List") && !name.startsWith("Shelf") && name != "Parts") {
                val android = extent(scroller, vertical)
                if (android == null || abs(android - length) > 1f) failures.add("$name scrolls by $android, Chromium by $length")
            }
            compare("$name start", entry, shots.getJSONObject("start"), failures)
            if (!entry.has("axis") || entry.isNull("axis")) continue
            var at = 0f
            for ((step, offset) in listOf("middle" to kotlin.math.floor(length / 2), "end" to 100000f)) {
                if (!shots.has(step)) continue
                for (id in scrolled) if (found(id) != null) scroll(id, vertical, offset - at)
                at = offset
                compare("$name $step", entry, shots.getJSONObject(step), failures)
            }
        }
        assertTrue("${failures.size} differences\n" + failures.joinToString("\n"), failures.isEmpty())
    }
}
