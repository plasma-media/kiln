package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.onRoot
import org.json.JSONObject
import org.junit.Assert.assertEquals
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
 * KILN-47: what a parent gives a component reaches its real root. Every case of the table of
 * `conformance/scripts/roots-project.mjs` is where the same markup without components is, and where
 * Chromium has it (`conformance/roots.golden.json`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledRootsTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf("")

    private fun rects(name: String): Map<String, List<Float>> {
        screen = name
        return read()
    }

    private fun read(): Map<String, List<Float>> {
        repeat(4) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
        val found = mutableMapOf<String, List<Float>>()
        fun collect(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                found[tag] = listOf(node.positionInRoot.x, node.positionInRoot.y, node.size.width.toFloat(), node.size.height.toFloat())
            }
            node.children.forEach(::collect)
        }
        collect(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        return found
    }

    private fun differ(expected: List<Float>?, actual: List<Float>?, tolerance: Float): Boolean {
        // What has no area is nowhere: Compose may leave it out of the semantics.
        val empty = { rect: List<Float>? -> rect == null || rect[2] == 0f || rect[3] == 0f }
        if (empty(expected) || empty(actual)) return empty(expected) != empty(actual)
        return expected!!.indices.any { abs(expected[it] - actual!![it]) > tolerance }
    }

    @Test fun everyCaseIsWhereThePlainMarkupAndChromiumHaveIt() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val golden = JSONObject(File(directory, "roots.golden.json").readText())
        show()
        val plain = mutableListOf<String>()
        val browser = mutableListOf<String>()
        var rectangles = 0
        val known = mutableSetOf<Int>()
        for (name in golden.keys().asSequence().filter { it.startsWith("Parts") }.toList().sorted()) {
            val expected = golden.getJSONObject(name)
            val parts = rects(name)
            val markup = rects(name.replace("Parts", "Plain"))
            for (id in (parts.keys + markup.keys + expected.keys().asSequence()).sorted()) {
                rectangles++
                if (differ(markup[id], parts[id], 0.5f)) plain += "$name $id: plain ${markup[id]}, components ${parts[id]}"
                val chromium = expected.optJSONArray(id)?.let { a -> List(4) { a.getDouble(it).toFloat() } }
                if (!differ(chromium, parts[id], TOLERANCE)) continue
                val case = Regex("c(\\d+)[a-z]\\w*").matchEntire(id)?.groupValues?.get(1)?.toInt() ?: -1
                if (case in AS_PLAIN_MARKUP) known += case
                else browser += "$name $id: Chromium $chromium, Android ${parts[id]}"
            }
        }
        System.getenv("KILN_ROOTS_REPORT")?.let { File(it).writeText((plain + browser).joinToString("\n")) }
        println("KILN-47: $rectangles rectangles, ${plain.size} differ from plain markup, ${browser.size} from Chromium")
        assertTrue((plain + browser).take(80).joinToString("\n"), plain.isEmpty() && browser.isEmpty())
        assertEquals("Cases which now match Chromium: take them off the list", AS_PLAIN_MARKUP, known)
    }

    private fun show() = compose.setContent {
        val name = screen
        if (name.isNotEmpty()) key(name) { KilnScreenHost(compiledRootsScreens.getValue(name)) }
    }

    @Test fun aSwitchingBranchKeepsTheAlignmentTheFocusAndTheState() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val golden = JSONObject(File(directory, "roots.golden.json").readText())
        show()
        val failures = mutableListOf<String>()
        fun check(step: String) {
            val found = if (step == "Switching") rects(step) else read()
            val expected = golden.getJSONObject(step)
            for (id in (found.keys + expected.keys().asSequence()).sorted()) {
                val chromium = expected.optJSONArray(id)?.let { a -> List(4) { a.getDouble(it).toFloat() } }
                if (differ(chromium, found[id], TOLERANCE)) failures += "$step $id: Chromium $chromium, Android ${found[id]}"
            }
        }
        check("Switching")
        compose.onNodeWithTag("keep", useUnmergedTree = true).performSemanticsAction(SemanticsActions.RequestFocus)
        for (step in 1..2) {
            compose.onNodeWithTag("keep", useUnmergedTree = true).performClick()
            check("Switching.$step")
            compose.onNodeWithTag("keep", useUnmergedTree = true).assertIsFocused()
            compose.onNodeWithText("$step", useUnmergedTree = true).assertExists()
        }
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    private companion object {
        const val TOLERANCE = 2f

        /**
         * Cases which differ from Chromium in the same way without components (docs/dev/compose-differences.md,
         * "Корни компонентов"): a block baseline under `align-items: baseline`, and a conditional or
         * percentage child of a content-sized `position: absolute` container.
         */
        val AS_PLAIN_MARKUP = setOf(
            10, 52, 70, 86, 156, 192, 195, 240, 248, 267, 300,
            22, 42, 57, 62, 90, 92, 96, 109, 132, 144, 146, 157, 172, 200, 217, 249, 257, 269, 290, 304, 306,
        )
    }
}
