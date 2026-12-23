package app.kiln.runtime

import android.content.pm.PackageManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import java.io.File
import kotlin.math.abs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-20: the positions of `scroll-snap-*` and `scroll-padding` in compiled TSX screens. The device
 * is a TV, where Compose alone keeps the focused element at 30 %. The same table is checked in
 * Chromium by conformance/scroll.mjs.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledScrollTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private class Case(
        val name: String, val pad: Boolean, val long: Boolean, val index: Int, val from: Float,
        val expected: Map<String, Float>,
    )

    private val table = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "scroll.cases.json").readText())
    private val aligns = listOf("none", "start", "center", "end")
    private val viewport = table.getInt("viewport").toFloat()
    private val count = table.getInt("count")
    private val cases = table.getJSONArray("cases").let { rows ->
        (0 until rows.length()).map { rows.getJSONArray(it) }.map { row ->
            Case(
                row.getString(0), row.getString(1) == "pad", row.getBoolean(2), row.getInt(3), row.getDouble(4).toFloat(),
                aligns.withIndex().associate { (at, align) -> align to row.getDouble(5 + at).toFloat() },
            )
        }
    }

    private fun size(case: Case, index: Int) =
        table.getInt(if (case.long && index == case.index) "longSize" else "itemSize").toFloat()
    private fun start(case: Case) = (0 until case.index).sumOf { size(case, it).toDouble() }.toFloat()

    @Before fun television() {
        shadowOf(RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature(PackageManager.FEATURE_LEANBACK, true)
    }

    @Test fun formulaFollowsTheTable() {
        for (case in cases) {
            val (paddingStart, paddingEnd) = table.getJSONObject("paddings").getJSONArray(if (case.pad) "pad" else "none")
                .let { it.getDouble(0).toFloat() to it.getDouble(1).toFloat() }
            val max = (0 until count).sumOf { size(case, it).toDouble() }.toFloat() - viewport
            for (align in aligns) {
                val distance = kilnScrollDistance(
                    start(case) - case.from, size(case, case.index), viewport, paddingStart, paddingEnd,
                    KilnSnapAlign.valueOf(align.replaceFirstChar { it.uppercase() }),
                )
                assertEquals("${case.name} pad=${case.pad} long=${case.long} $align",
                    case.expected.getValue(align), (case.from + distance).coerceIn(0f, max), 1f)
            }
        }
    }

    @Test fun visibleElementAtTheEndOfAListDoesNotChaseAnUnreachablePlace() {
        assertEquals(0f, kilnScrollDistance(360f, 120f, 500f, align = KilnSnapAlign.Start, canScrollForward = false), 0f)
        assertEquals(360f, kilnScrollDistance(360f, 120f, 500f, align = KilnSnapAlign.Start), 0f)
        // Backwards is still possible, and a clipped element still comes into view.
        assertEquals(-40f, kilnScrollDistance(60f, 120f, 500f, paddingStart = 100f, align = KilnSnapAlign.Start, canScrollForward = false), 0f)
        assertEquals(20f, kilnScrollDistance(400f, 120f, 500f, canScrollForward = false), 0f)
    }

    private data class Scene(val id: Int, val screen: String, val long: String = "", val pad: Boolean = false)

    private var scene by mutableStateOf<Scene?>(null)
    private var ids = 0
    private val items get() = MutableList(count) { "i$it" }

    private fun start() {
        compose.setContent {
            val current = scene
            if (current != null) key(current.id) {
                compiledScrollScreens[current.screen]?.invoke(items, current.long, current.pad)
                compiledScrollNested[current.screen]?.invoke(items.map { "r" + it.drop(1) }.toMutableList(), items)
            }
        }
    }

    private fun show(screen: String, long: String = "", pad: Boolean = false) {
        scene = Scene(++ids, screen, long, pad)
        compose.waitForIdle()
    }

    private fun position(tag: String): Offset = compose.onNodeWithTag(tag).fetchSemanticsNode().positionInRoot
    private fun exists(tag: String) = compose.onAllNodes(androidx.compose.ui.test.hasTestTag(tag))
        .fetchSemanticsNodes().isNotEmpty()

    private fun focus(tag: String) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.RequestFocus)
        compose.waitForIdle()
    }

    private fun scrollBy(tag: String, x: Float, y: Float) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.ScrollBy) { it(x, y) }
        compose.waitForIdle()
    }

    private fun tableIn(kind: String, vertical: Boolean) {
        start()
        val failures = mutableListOf<String>()
        for (align in aligns) for (case in cases) {
            val name = "$kind-$align ${case.name} pad=${case.pad} long=${case.long}"
            val target = "i${case.index}"
            show("$kind-$align", if (case.long) target else "", case.pad)
            if (case.from > 0f) scrollBy("c", if (vertical) 0f else case.from, if (vertical) case.from else 0f)
            // A lazy list has not composed an element far away: materialize it, as Kiln focus does.
            if (!exists(target)) {
                compose.onNodeWithTag("c").performScrollToIndex(case.index)
                compose.waitForIdle()
            }
            focus(target)
            val offset = position(target) - position("c")
            val actual = start(case) - (if (vertical) offset.y else offset.x)
            val expected = case.expected.getValue(align)
            if (abs(actual - expected) > 1f) failures += "$name: expected $expected, was $actual"
        }
        assertEquals(failures.joinToString("\n"), 0, failures.size)
    }

    @Test fun horizontalList() = tableIn("list", vertical = false)
    @Test fun verticalList() = tableIn("column", vertical = true)
    @Test fun scrollWithDirectChildren() = tableIn("scroll", vertical = false)

    private fun placeIn(screen: String, row: Int, item: Int): Offset {
        show(screen)
        focus("r${row}i$item")
        return position("r${row}i$item") - position("outer")
    }

    @Test fun rowInsideAColumnKeepsItsOwnValues() {
        start()
        // Column: centre of the row block in 100..460 gives 140. Row: start without padding gives 360.
        assertEquals(Offset(0f, 220f), placeIn("Nested", 3, 3))
        assertEquals(Offset(0f, 120f), placeIn("Nested", 1, 1))
    }

    @Test fun columnWithoutPropertiesScrollsAsLittleAsPossible() {
        start()
        // Row 4 card ends at 580: the column moves by 80. The row: 360 - 100 = 260.
        assertEquals(Offset(100f, 400f), placeIn("NestedPlain", 4, 3))
        assertEquals(Offset(100f, 120f), placeIn("NestedPlain", 1, 3))
    }

    @Test fun snappingRowsInsideASnappingColumn() {
        start()
        show("NestedSnap")
        val steps = table.getJSONObject("rowsInColumn").getJSONArray("steps")
        val failures = mutableListOf<String>()
        for (i in 0 until steps.length()) {
            val step = steps.getJSONArray(i)
            val tag = "r${step.getInt(1)}i${step.getInt(2)}"
            focus(tag)
            val actual = position(tag) - position("outer")
            val expected = Offset(step.getDouble(3).toFloat(), step.getDouble(4).toFloat())
            if (abs(actual.x - expected.x) > 1f || abs(actual.y - expected.y) > 1f) {
                failures += "${step.getString(0)} $tag: expected $expected, was $actual"
            }
        }
        assertEquals(failures.joinToString("\n"), 0, failures.size)
    }

    @Test fun cardKeepsItsPlaceWhileTheNeighbourShrinks() {
        start()
        for (align in listOf("none", "start")) {
            show("grow-$align")
            val x = { tag: String -> position(tag).x - position("c").x }
            // Visible when it gets focus, then grown over the end: from 360 with 300 it shows at 200.
            focus("i3")
            assertEquals("$align fresh", if (align == "start") 0f else 200f, x("i3"), 1f)
            show("grow-$align")
            focus("i1")
            focus("i2")
            // 300 wide after both transitions: at the start, or with its end at 500.
            assertEquals("$align forward", if (align == "start") 0f else 200f, x("i2"), 1f)
            focus("i3")
            focus("i2")
            // Back to the left the scroll is 160 without snap, so i2 (from 240) is visible at 80 and stays.
            assertEquals("$align back", if (align == "start") 0f else 80f, x("i2"), 1f)
        }
    }

    private fun swipeSettles(screen: String, vertical: Boolean, place: Float) {
        show(screen, pad = true)
        compose.onNodeWithTag("c").performTouchInput {
            if (vertical) swipe(Offset(centerX, 400f), Offset(centerX, 230f), 600)
            else swipe(Offset(400f, centerY), Offset(230f, centerY), 600)
        }
        compose.waitForIdle()
        val places = (0 until count).map { "i$it" }.filter(::exists).map {
            val offset = position(it) - position("c")
            if (vertical) offset.y else offset.x
        }
        assertTrue("$screen: no item at $place: $places", places.any { abs(it - place) <= 1f })
    }

    @Test fun touchSettlesAnItemAtItsPlace() {
        start()
        // Area 100..460: start 100, centre 280 - 60 = 220, end 460 - 120 = 340.
        for ((align, place) in listOf("start" to 100f, "center" to 220f, "end" to 340f)) {
            swipeSettles("list-$align", vertical = false, place)
            swipeSettles("column-$align", vertical = true, place)
        }
    }
}
