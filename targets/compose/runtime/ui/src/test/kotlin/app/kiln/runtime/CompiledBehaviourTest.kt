package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

internal class BehaviourState {
    var src by mutableStateOf("a")
    var shown by mutableStateOf(true)
    var mode by mutableStateOf("auto")
    val seen = mutableStateListOf<String>()
    val items = MutableList(20) { "i$it" }
    val rows = MutableList(8) { "r$it" }
}

/**
 * KILN-24: the screen describes how it moves, the runtime adds nothing. The screens of
 * `conformance/scripts/behaviour-screens.mjs`, which Chromium runs in `conformance/behaviour.mjs`.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledBehaviourTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val goals = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "scroll.cases.json").readText())
        .getJSONObject("behavior").getJSONObject("goals")
    private val state = BehaviourState()
    private var screen by mutableStateOf("")
    private val registry = KilnVirtualListRegistry()

    private fun show(name: String, mode: String = "auto") {
        state.mode = mode
        val first = screen.isEmpty()
        screen = name
        if (first) {
            compose.setContent {
                CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                    key(screen) { compiledBehaviourScreens.getValue(screen)(state) }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun x(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().positionInRoot.x
    private fun exists(tag: String) = compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty()
    private fun focus(tag: String) = compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.RequestFocus)

    /** How far the row is scrolled, by the place of a card which keeps its width. */
    private fun scrolled(anchor: Int = 4) = anchor * 120f - x("i$anchor")

    private fun frames(count: Int, read: () -> Float): List<Float> = List(count) {
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()
        read()
    }

    private fun autoIsInstant(name: String, mode: String) {
        show(name, mode)
        compose.mainClock.autoAdvance = false
        focus("i4")
        val seen = frames(20) { scrolled() }
        assertEquals("$name: the place of the first frame: $seen", goals.getDouble("i4").toFloat(), seen.first(), 1f)
        assertTrue("$name stays: $seen", seen.all { abs(it - seen.first()) <= 1f })
    }

    private fun smoothAnimates(name: String, mode: String) {
        show(name, mode)
        compose.mainClock.autoAdvance = false
        val goal = goals.getDouble("i4").toFloat()
        focus("i4")
        val seen = frames(90) { scrolled() }
        assertTrue("$name animates: $seen", seen.first() < goal / 2)
        assertEquals(goal, seen.last(), 1f)
        assertTrue("$name is monotonic: $seen", seen.zipWithNext().all { (a, b) -> b >= a - 1f })
    }

    @Test fun autoRowIsInstant() = autoIsInstant("Row", "auto")
    @Test fun autoScrollIsInstant() = autoIsInstant("Strip", "auto")
    @Test fun smoothRowAnimates() = smoothAnimates("Row", "smooth")
    @Test fun smoothScrollAnimates() = smoothAnimates("Strip", "smooth")
    @Test fun smoothByMediaQuery() = smoothAnimates("Row", "media")

    @Config(qualifiers = "w600dp-h540dp-mdpi")
    @Test fun autoByMediaQuery() = autoIsInstant("Row", "media")

    @Test fun quickPressesEndAtTheLastGoal() {
        show("Row", "smooth")
        compose.mainClock.autoAdvance = false
        focus("i2")
        frames(5) { 0f }
        focus("i4")
        val seen = frames(90) { x("i4") }
        assertEquals(0f, seen.last(), 1f)
        assertTrue("one way: $seen", seen.zipWithNext().all { (a, b) -> b <= a + 1f })
    }

    /** Back restoration under `smooth`: every frame shows the old or the restored place. */
    @Test fun backRestorationIsInstant() {
        show("Rows")
        compose.mainClock.autoAdvance = false
        val scope = MainScope()
        var restored = false
        compose.runOnUiThread { scope.launch { restored = registry.restoreRowBack("outer", "r4", "r4", "i6", targetId = "r4i6") } }
        val places = mutableListOf<Float>()
        repeat(60) {
            compose.mainClock.advanceTimeByFrame()
            compose.waitForIdle()
            if (exists("r4i6")) places += x("r4i6")
        }
        scope.cancel()
        assertTrue("restored", restored)
        assertTrue("moved by frames: ${places.distinct()}", places.isNotEmpty() && places.distinct().size == 1)
        assertEquals(0f, places.last(), 1f)
    }
}
