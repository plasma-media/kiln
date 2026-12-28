package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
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

/** KILN-78: boxes sized and placed by `calc()` are where Chromium has them (`conformance/calc.mjs`). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h2400dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledCalcTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val golden by lazy {
        JSONObject(File(requireNotNull(System.getProperty("kiln.layout.fixtures")), "calc.golden.json").readText())
            .getJSONObject("Calc")
    }
    private val out = mutableListOf<String>()

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(2000)
        compose.waitForIdle()
    }

    private fun compare(state: String) {
        settle()
        val boxes = mutableMapOf<String, List<Float>>()
        fun collect(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                boxes[tag] = listOf(node.positionInRoot.x, node.positionInRoot.y,
                    node.size.width.toFloat(), node.size.height.toFloat())
            }
            node.children.forEach(::collect)
        }
        collect(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        val expected = golden.getJSONObject(state)
        for (id in expected.keys()) {
            val rect = expected.getJSONArray(id).let { a -> List(4) { a.getDouble(it).toFloat() } }
            val found = boxes[id]
            if (found == null) {
                // What Chromium lays out empty may have no node.
                if (rect[2] > 0f && rect[3] > 0f) out += "$state $id: missing, Chromium $rect"
            } else if (rect.indices.any { abs(rect[it] - found[it]) > 4f }) {
                out += "$state $id: Chromium $rect, Compose $found"
            }
        }
    }

    @Test fun everyExpressionIsWhatChromiumMakesOfIt() {
        compose.setContent { compiledCalcScreens.getValue("Calc")() }
        compare("rest")
        compose.onNodeWithTag("focused").performSemanticsAction(SemanticsActions.RequestFocus)
        compare("focus")
        for (state in listOf("on", "off")) {
            compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
            compare(state)
        }
        assertTrue("${out.size} differences:\n" + out.joinToString("\n"), out.isEmpty())
    }
}
