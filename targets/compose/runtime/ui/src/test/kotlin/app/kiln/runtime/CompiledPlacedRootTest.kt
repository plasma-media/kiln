package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.focus.FocusManager
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.click
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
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
 * KILN-74: a component root with `position: absolute` whose geometry its own state selects is where
 * Chromium has it, in every state (`conformance/placed.mjs`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledPlacedRootTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val golden by lazy {
        JSONObject(File(requireNotNull(System.getProperty("kiln.layout.fixtures")), "placed.golden.json").readText())
    }
    private val out = mutableListOf<String>()

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        compose.waitForIdle()
    }

    private fun compare(screen: String, state: String) {
        settle()
        val boxes = mutableMapOf<String, List<Float>>()
        val texts = mutableMapOf<String, String>()
        fun collect(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                boxes[tag] = listOf(node.positionInRoot.x, node.positionInRoot.y,
                    node.size.width.toFloat(), node.size.height.toFloat())
                node.config.getOrNull(SemanticsProperties.Text)?.let { texts[tag] = it.joinToString("") }
            }
            node.children.forEach(::collect)
        }
        collect(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        val expected = golden.getJSONObject(screen).getJSONObject(state)
        for (id in expected.keys()) {
            if (id == "hits" || id == "under") {
                val wanted = expected.getString(id)
                if (texts[id] != wanted) out += "$screen $state $id: Chromium $wanted, Compose ${texts[id]}"
                continue
            }
            val rect = expected.getJSONArray(id).let { a -> List(4) { a.getDouble(it).toFloat() } }
            val found = boxes[id]
            // What Chromium does not lay out has no node, or an empty one.
            if (rect[2] == 0f && rect[3] == 0f) {
                if (found != null && found[2] > 0f && found[3] > 0f) out += "$screen $state $id: hidden in Chromium, Compose $found"
            } else if (found == null) {
                out += "$screen $state $id: missing, Chromium $rect"
            } else if (rect.indices.any { abs(rect[it] - found[it]) > 4f }) {
                out += "$screen $state $id: Chromium $rect, Compose $found"
            }
        }
    }

    private fun press(tag: String) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    private lateinit var focus: FocusManager

    private fun show(screen: String) {
        compose.setContent {
            focus = LocalFocusManager.current
            val input = LocalInputModeManager.current
            SideEffect { input.requestInputMode(InputMode.Keyboard) }
            compiledPlacedScreens.getValue(screen)()
        }
        settle()
    }

    private fun check() = assertTrue("${out.size} differences:\n" + out.joinToString("\n"), out.isEmpty())

    private fun onAndOff(screen: String) {
        show(screen)
        compare(screen, "rest")
        press("go")
        compose.mainClock.advanceTimeBy(3000)
        compare(screen, "on")
        press("go")
        compose.mainClock.advanceTimeBy(3000)
        compare(screen, "off")
    }

    @Test fun everyGeometryUnderEveryChangeOfState() {
        onAndOff("Placed")
        check()
    }

    @Test fun whateverHoldsTheRootAndWhateverItIs() {
        onAndOff("Around")
        check()
    }

    @Test fun aDialogHoldsTheRoot() {
        onAndOff("Sheet")
        check()
    }

    @Test fun aTransitionOfThePlacedRootIsHalfWayInTheMiddle() {
        show("Around")
        compose.mainClock.autoAdvance = false
        compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        repeat(3) { compose.mainClock.advanceTimeByFrame() }
        compose.mainClock.advanceTimeBy(1000)
        compare("Around", "middle")
        // Only what moves is compared half way.
        out.retainAll { " moving" in it }
        check()
    }

    @Test fun theStateComesFromTheComponentAndFromTheWorld() {
        show("Sources")
        compare("Sources", "rest")
        press("own")
        compare("Sources", "own")
        press("grouped")
        compare("Sources", "grouped")
        compose.onNodeWithTag("focused").performSemanticsAction(SemanticsActions.RequestFocus)
        compare("Sources", "focused")
        compose.onNodeWithTag("hovered").performMouseInput { enter(center) }
        compare("Sources", "hovered")
        compose.onNodeWithTag("hovered").performMouseInput { exit() }
        compose.runOnIdle { focus.clearFocus() }
        // A touch at the centre of the raised button: the cover takes it until the state raises the button.
        compose.onNodeWithTag("lift").performTouchInput { click(center) }
        compare("Sources", "covered")
        press("go")
        compare("Sources", "on")
        compose.onNodeWithTag("lift").performTouchInput { click(center) }
        compare("Sources", "raised")
        press("low")
        compare("Sources", "both")
        press("go")
        compare("Sources", "low")
        // The focused root still takes a press.
        press("focused")
        compose.onNodeWithTag("hits").assertExists()
        check()
    }
}
