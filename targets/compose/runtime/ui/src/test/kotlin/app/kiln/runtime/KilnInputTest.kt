package app.kiln.runtime

import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.activity.ComponentActivity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class KilnInputTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun currentInputText(): String {
        val node = compose.onNode(hasSetTextAction()).fetchSemanticsNode()
        return node.config[SemanticsProperties.EditableText].text
    }

    @Test fun fastTypingWithDelayedEchoDoesNotDropCharacters() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "search",
                value = external.value,
                onInput = { received.add(it) },
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("a")
        compose.waitForIdle()
        assertEquals(listOf("a"), received)
        assertEquals("a", currentInputText())

        compose.onNode(hasSetTextAction()).performTextInput("b")
        compose.waitForIdle()
        assertEquals(listOf("a", "ab"), received)
        assertEquals("ab", currentInputText())

        // Delayed echo "a" arrives: must NOT overwrite "ab" back to "a".
        compose.runOnIdle { external.value = "a" }
        compose.waitForIdle()
        assertEquals("ab", currentInputText())

        // Subsequent echo "ab" arrives: field stays "ab" with no extra onInput.
        compose.runOnIdle { external.value = "ab" }
        compose.waitForIdle()
        assertEquals("ab", currentInputText())
        assertEquals(listOf("a", "ab"), received)
    }

    @Test fun programmaticClearAfterTypingReplacesTextWithoutOnInput() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "search",
                value = external.value,
                onInput = {
                    received.add(it)
                    external.value = it
                },
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("hello")
        compose.waitForIdle()
        assertEquals("hello", currentInputText())
        assertEquals(listOf("hello"), received)

        received.clear()
        compose.runOnIdle { external.value = "" }
        compose.waitForIdle()
        assertEquals("", currentInputText())
        assertEquals(emptyList<String>(), received)
    }

    @Test fun transformedValueAppliedByOnInputUpdatesFieldWithoutLoop() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "code",
                value = external.value,
                onInput = {
                    received.add(it)
                    external.value = it.uppercase()
                },
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("ab")
        compose.waitForIdle()
        assertEquals("AB", currentInputText())
        assertEquals(listOf("ab"), received)
    }

    @Test fun onSubmitReceivesLatestTextEvenBeforeEcho() {
        val external = mutableStateOf("")
        val submitted = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "search",
                value = external.value,
                onInput = { /* delayed echo */ },
                onSubmit = { submitted.add(it) },
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("plasma")
        compose.waitForIdle()
        compose.onNode(hasSetTextAction()).performImeAction()
        compose.waitForIdle()
        assertEquals(listOf("plasma"), submitted)
    }

    @Test fun programmaticValueChangeDoesNotInvokeOnInput() {
        val external = mutableStateOf("one")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "field",
                value = external.value,
                onInput = { received.add(it) },
            )
        }
        compose.waitForIdle()
        assertEquals("one", currentInputText())

        compose.runOnIdle { external.value = "two" }
        compose.waitForIdle()
        assertEquals("two", currentInputText())

        compose.runOnIdle { external.value = "" }
        compose.waitForIdle()
        assertEquals("", currentInputText())
        assertEquals(emptyList<String>(), received)
    }

    @Test fun unchangedExternalValueAfterOnInputKeepsTypedTextLikeDom() {
        val external = mutableStateOf("fixed")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "readonly-ish",
                value = external.value,
                onInput = { received.add(it) },
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("x")
        compose.waitForIdle()
        assertEquals(listOf("fixedx"), received)
        assertEquals("fixedx", currentInputText())
    }

    @Test fun rejectedValueStillAppliesOnLaterProgrammaticChange() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(
                id = "search",
                value = external.value,
                onInput = { received.add(it) },
            )
        }
        compose.waitForIdle()

        // Subcase A: user types "bad" (app rejects, external stays ""), then clears back to ""
        compose.onNode(hasSetTextAction()).performTextInput("bad")
        compose.waitForIdle()
        assertEquals("bad", currentInputText())
        compose.onNode(hasSetTextAction()).performTextClearance()
        compose.waitForIdle()
        assertEquals("", currentInputText())

        // Later programmatic change to "bad" must be applied (not swallowed as stale echo)
        received.clear()
        compose.runOnIdle { external.value = "bad" }
        compose.waitForIdle()
        assertEquals("bad", currentInputText())
        assertEquals(emptyList<String>(), received)

        // Subcase B: user replaces with "other" (app rejects, external stays "bad"), then replaces with "zzz"
        compose.onNode(hasSetTextAction()).performTextReplacement("other")
        compose.waitForIdle()
        assertEquals("other", currentInputText())
        compose.onNode(hasSetTextAction()).performTextReplacement("zzz")
        compose.waitForIdle()
        assertEquals("zzz", currentInputText())

        // Later programmatic change to "other" must be applied!
        received.clear()
        compose.runOnIdle { external.value = "other" }
        compose.waitForIdle()
        assertEquals("other", currentInputText())
        assertEquals(emptyList<String>(), received)
    }

    @Test fun placeholderColorAndOpacityRenderWithoutCrash() {
        compose.setContent {
            KilnInput(
                id = "ph",
                value = "",
                placeholder = "Search",
                textStyle = TextStyle(color = Color(0xFFFF0000)),
                placeholderColor = Color.Unspecified,
                placeholderOpacity = 0.5f,
            )
        }
        compose.waitForIdle()
        assertEquals("", currentInputText())
    }

    /** KILN-39: what `:active` and `:hover` of an `<input>` read, under a finger and a mouse. */
    @Test fun aFieldReportsPressAndHover() {
        val source = MutableInteractionSource()
        var pressed = false
        var hovered = false
        var shown by mutableStateOf(true)
        compose.setContent {
            if (!shown) return@setContent
            pressed = source.collectIsPressedAsState().value
            hovered = source.collectIsHoveredAsState().value
            KilnInput(value = "abc", modifier = Modifier.size(200.dp, 40.dp), interactionSource = source)
        }
        compose.waitForIdle()
        compose.onNode(hasSetTextAction()).performTouchInput { down(center) }
        compose.mainClock.advanceTimeBy(200)
        compose.waitForIdle()
        assertEquals(true, pressed)
        compose.onNode(hasSetTextAction()).performTouchInput { up() }
        compose.onNode(hasSetTextAction()).performMouseInput { moveTo(center) }
        compose.waitForIdle()
        assertEquals(true, hovered)
        // A focused field blinks its caret: a frame left pending stalls the frames of a later test class.
        shown = false
        compose.waitForIdle()
    }
}
