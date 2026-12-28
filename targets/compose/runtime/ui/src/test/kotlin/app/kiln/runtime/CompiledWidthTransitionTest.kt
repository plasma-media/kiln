package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composer
import androidx.compose.runtime.CompositionTracer
import androidx.compose.runtime.InternalComposeTracingApi
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performSemanticsAction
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
 * KILN-73: a size in motion between a length and a percentage is the size Chromium has, at the start, in
 * the middle and at the end (`conformance/width.mjs`), on an element and on a component root.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledWidthTransitionTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private fun read(): Map<String, List<Float>> {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        compose.waitForIdle()
        val found = mutableMapOf<String, List<Float>>()
        fun collect(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                found[tag] = listOf(node.positionInRoot.x, node.size.width.toFloat(), node.size.height.toFloat())
            }
            node.children.forEach(::collect)
        }
        collect(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        return found
    }

    private fun click() {
        compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        repeat(3) { compose.mainClock.advanceTimeByFrame() }
    }

    /** The clock runs ahead of a transition by the frames which start it. */
    private val START = 0L

    private fun advance(millis: Long) {
        if (millis > 0) compose.mainClock.advanceTimeBy(millis)
    }

    private val golden by lazy {
        JSONObject(File(requireNotNull(System.getProperty("kiln.layout.fixtures")), "width.golden.json").readText())
    }

    private fun compare(state: String, out: MutableList<String>) {
        val expected = golden.getJSONObject(state)
        val actual = read()
        for (id in expected.keys()) {
            // The wrapper which the DOM list adds has no node here.
            if (id.endsWith("_list")) continue
            val rect = expected.getJSONArray(id).let { a -> List(3) { a.getDouble(it).toFloat() } }
            val found = actual[id]
            val empty = rect[1] == 0f
            if (found == null) {
                if (!empty) out += "$state $id: missing, Chromium $rect"
            } else if (rect.indices.any { abs(rect[it] - found[it]) > 4f }) {
                out += "$state $id: Chromium $rect, Compose $found"
            }
        }
    }

    private fun show() {
        compose.setContent { compiledWidthScreens.getValue("Widths")() }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
    }

    @Test fun everyStateHasTheSizesOfChromium() {
        show()
        val out = mutableListOf<String>()
        compare("rest", out)
        val times = listOf(0L, 1000L, 2000L, 3000L)
        for ((from, to) in listOf(0 to 1, 1 to 2, 2 to 0)) {
            click()
            var now = 0L
            for (time in times) {
                advance(if (now == 0L && time > 0) time + START else time - now)
                now = time
                compare("$from$to@$time", out)
            }
            advance(1000)
        }
        click()
        advance(1000 + START)
        click()
        var now = 0L
        for (time in times) {
            advance(if (now == 0L && time > 0) time + START else time - now)
            now = time
            compare("turn@$time", out)
        }
        assertTrue("${out.size} differences:\n" + out.joinToString("\n"), out.isEmpty())
    }

    /** The place of an absolute component root moves although its caller holds it. */
    @Test fun keyframesMoveAnAbsoluteComponentRoot() {
        compose.mainClock.autoAdvance = false
        compose.setContent { compiledWidthScreens.getValue("Drift")() }
        advance(1000)
        val half = read().getValue("mover")
        assertTrue("$half", abs(half[0] - 100f) <= 4f && half[1] == 100f)
        advance(2000)
        val end = read().getValue("mover")
        assertTrue("$end", abs(end[0] - 200f) <= 4f && end[1] == 100f)
    }

    /** Part 2: `?? []` in a memo, in `each`, in a signal and in a handler of a screen. */
    @Test fun anEmptyListBesideAListIsOfItsType() {
        compose.setContent { compiledWidthScreens.getValue("Lists")() }
        compose.onNodeWithText("110").assertExists()
        compose.onNodeWithTag("each_b").assertExists()
        compose.onNodeWithTag("next").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        compose.onNodeWithText("001").assertExists()
        compose.onNodeWithTag("each_b").assertDoesNotExist()
    }

    /** A percentage transition composes no more than a length transition of the same component. */
    @OptIn(InternalComposeTracingApi::class)
    @Test fun aPercentageTransitionComposesAsALengthTransitionDoes() {
        val runs = mutableMapOf<String, Int>()
        Composer.setTracer(object : CompositionTracer {
            override fun traceEventStart(key: Int, dirty1: Int, dirty2: Int, info: String) {
                Regex("Ui_C_5f_(\\w+)").find(info)?.let { runs.merge(it.groupValues[1], 1, Int::plus) }
            }
            override fun traceEventEnd() {}
            override fun isTraceInProgress() = true
        })
        show()
        runs.clear()
        click()
        advance(3000)
        compose.waitForIdle()
        println("KILN-73 compositions in one transition of 2000 ms: ${runs.toSortedMap()}")
        val frames = runs.getValue("content")
        for (name in listOf("toPercent", "fromPercent", "percents")) {
            assertTrue("$name ${runs[name]}, a length $frames", runs.getValue(name) <= frames + 3)
        }
    }
}
