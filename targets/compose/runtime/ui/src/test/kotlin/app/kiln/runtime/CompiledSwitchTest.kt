package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.pressKey
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-50: a style which switches keeps what it wraps. The screens of
 * `conformance/scripts/switch-screens.mjs`: the field of the defect, walked by the remote, and a
 * table of conditions, colours, properties and containers.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledSwitchTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var case by mutableStateOf<SwitchCase?>(null)
    private var home by mutableStateOf<String?>(null)
    private var theme by mutableStateOf("one")
    private var bits by mutableStateOf(0)
    private var made = 0
    private var gone = 0
    private var focuses = 0
    private var blurs = 0

    private var choice by mutableStateOf<ChoiceCase?>(null)
    private var chosen = ""

    private fun show() = compose.setContent {
        choice?.let { one ->
            key(one.name) { one.screen(bits and 1 != 0, bits and 2 != 0, bits and 4 != 0, { chosen = it }, { made++ }, { gone++ }) }
        }
        case?.let { one ->
            key(one.name) { one.screen(bits and 1 != 0, bits and 2 != 0, bits and 4 != 0, { made++ }, { gone++ }) }
        }
        when (home) {
            "field" -> SwitchFieldHome(theme, { focuses++ }, { blurs++ })
            "press" -> SwitchPressHome(theme, { focuses++ }, { blurs++ })
        }
    }

    /** A text field left focused stays with the input method, which outlives the test in this process. */
    @After fun leave() {
        home = null
        case = null
        choice = null
        settle()
    }

    private fun settle() {
        repeat(8) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    /** Every change from every set of conditions to every other. */
    private fun table(conditions: Int) {
        show()
        val broken = mutableListOf<String>()
        val cases = compiledSwitchCases.filter { it.conditions == conditions }
        val states = 0 until (1 shl conditions)
        for (one in cases) {
            bits = 0
            case = one
            compose.waitForIdle()
            made = 0
            gone = 0
            for (from in states) for (to in states) for (next in intArrayOf(from, to)) {
                bits = next
                compose.waitForIdle()
            }
            if (made != 0 || gone != 0) broken += "${one.name}: composed anew $made, disposed $gone"
        }
        println("KILN-50 table, $conditions conditions: ${cases.size} cases, ${broken.size} broken")
        assertEquals(emptyList<String>(), broken)
    }

    @Test fun oneConditionKeepsTheContent() = table(1)

    @Test fun twoConditionsKeepTheContent() = table(2)

    @Test fun threeConditionsKeepTheContent() = table(3)

    private fun target() = compose.onNodeWithTag("target").fetchSemanticsNode()

    /** What the node holds in this state: the function a press runs, or its label. */
    private fun held(name: String): String {
        val a = bits and 1 != 0
        val b = bits and 2 != 0
        val c = bits and 4 != 0
        fun of(both: String, onlyA: String, none: String) = if (a) (if (b) both else onlyA) else none
        return when (name) {
            "Handlers" -> of("f", "g", "h")
            "Lambdas", "Focus" -> of("1", "2", "3")
            "Prop" -> of("1", "g", "h")
            "Deeper" -> of(if (c) "1" else "2", "g", "3")
            "Label" -> of("i1", "i", "i")
            "Call" -> of("1", "2", "3")
            "And" -> if (a && b) "1" else "2"
            "OneCall", "Text" -> of("1", "2", "3")
            "OneLambda" -> of("1", "g", "h")
            "Nullish" -> if (a) "1" else "3"
            "NullishChoice" -> if (c) "1" else if (b) "2" else "3"
            "TextAnd" -> if (a && b) "1" else "2"
            else -> of("1", "2", "3")
        }
    }

    /**
     * KILN-49: the author's nested choice with lambdas. The node with the chosen attribute, and the
     * one after it, keep their content and the focus; the attribute is the one of the new state.
     */
    @Test fun theAuthorsChoiceKeepsTheContentAndTheFocus() {
        show()
        val broken = mutableListOf<String>()
        for (one in compiledChoiceCases) {
            bits = 0
            choice = one
            settle()
            compose.onNodeWithTag("target").performSemanticsAction(SemanticsActions.RequestFocus)
            settle()
            made = 0
            gone = 0
            val wrong = mutableSetOf<String>()
            for (from in 0 until 8) for (to in 0 until 8) for (next in intArrayOf(from, to)) {
                bits = next
                compose.waitForIdle()
                chosen = ""
                val focused = target().config.getOrNull(SemanticsProperties.Focused)
                if (focused != true) wrong += "focus lost"
                val now = when (one.name) {
                    "Label", "Call", "OneCall", "And", "AndNested", "Nullish", "NullishChoice" -> target().config[SemanticsProperties.ContentDescription].joinToString()
                    "Text", "TextAnd" -> target().config[SemanticsProperties.Text].joinToString { it.text }
                    "Focus" -> null
                    else -> { target().config[SemanticsActions.OnClick].action!!.invoke(); compose.waitForIdle(); chosen }
                }
                if (now != null && now != held(one.name)) wrong += "$bits holds $now instead of ${held(one.name)}"
            }
            if (made != 0 || gone != 0) wrong += "composed anew $made, disposed $gone"
            if (wrong.isNotEmpty()) broken += "${one.name}: ${wrong.take(3)}"
        }
        assertEquals(emptyList<String>(), broken)
    }

    private fun focused() = compose.onAllNodes(isFocused(), useUnmergedTree = true).fetchSemanticsNodes()
        .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag) }.joinToString("+")

    private fun press(key: Key) {
        compose.onRoot().performKeyInput { pressKey(key) }
        settle()
    }

    private fun walk(name: String) {
        home = name
        show()
        settle()
        assertEquals("a", focused())
        for (round in 1..3) {
            press(Key.DirectionDown)
            assertEquals("field $round ${round - 1}", "${focused()} $focuses $blurs")
            press(Key.DirectionUp)
            assertEquals("a $round $round", "${focused()} $focuses $blurs")
        }
    }

    @Test fun theButtonInTheWrapperKeepsTheFocus() = walk("press")

    @Test fun theFieldInTheWrapperKeepsTheFocus() = walk("field")

    private fun text() = compose.onNodeWithTag("field").fetchSemanticsNode().config[SemanticsProperties.EditableText].text

    private fun caret() = compose.onNodeWithTag("field").fetchSemanticsNode().config[SemanticsProperties.TextSelectionRange].start

    @Test fun theTextTheCaretAndTheFocusSurviveEverySwitch() {
        home = "field"
        show()
        settle()
        press(Key.DirectionDown)
        compose.onNodeWithTag("field").performTextInput("abc")
        settle()
        press(Key.DirectionLeft)
        assertEquals("abc 2", "${text()} ${caret()}")
        for (next in listOf("two", "one", "two")) {
            theme = next
            settle()
            assertEquals("field abc 2 1 0", "${focused()} ${text()} ${caret()} $focuses $blurs")
        }
        press(Key.DirectionUp)
        press(Key.DirectionDown)
        assertEquals("field abc 2 2 1", "${focused()} ${text()} ${caret()} $focuses $blurs")
    }
}
