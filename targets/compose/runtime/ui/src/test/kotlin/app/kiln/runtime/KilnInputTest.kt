package app.kiln.runtime

import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.test.performClick
import androidx.compose.ui.platform.LocalView
import android.view.inputmethod.EditorInfo
import android.view.View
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

    /** The screen composes "a" after "b" has been typed: the old `value` must not take it back. */
    @Test fun fastTypingBeforeRecompositionDropsNothing() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(id = "search", value = external.value, onInput = { received.add(it); external.value = it })
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        var typed = ""
        for (char in "abcdefgh") {
            compose.onNode(hasSetTextAction()).performTextInput(char.toString())
            typed += char
            compose.mainClock.advanceTimeByFrame()
            assertEquals(typed, currentInputText())
        }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(typed, currentInputText())
        assertEquals(typed, external.value)
        assertEquals(typed.length, received.size)
    }

    /** The item of a lazy list gets `value` from its list, which composes it after the screen. */
    @Test fun aFieldOfALazyItemKeepsWhatTheScreenAccepts() {
        val external = mutableStateOf("")
        compose.setContent {
            val value = external.value
            LazyColumn { item { KilnInput(id = "f", value = value, onInput = { external.value = it.take(3) }) } }
        }
        compose.waitForIdle()
        compose.onNode(hasSetTextAction()).performTextInput("ab")
        compose.waitForIdle()
        assertEquals("ab", currentInputText())
        compose.onNode(hasSetTextAction()).performTextInput("cd")
        compose.waitForIdle()
        assertEquals("abc", currentInputText())
    }

    /** A keyboard underlines the word it composes: a rejected letter ends it, an accepted one does not. */
    @Test fun aComposedWordIsCutOnlyWhenRejected() {
        val external = mutableStateOf("")
        val submitted = mutableListOf<String>()
        lateinit var view: View
        compose.setContent {
            view = LocalView.current
            KilnInput(id = "f", value = external.value, onInput = { external.value = it.take(3) }, onSubmit = { submitted.add(it) })
        }
        compose.onNode(hasSetTextAction()).performClick()
        compose.waitForIdle()
        val keyboard = compose.runOnUiThread { view.onCreateInputConnection(EditorInfo())!! }
        fun composeWord(word: String) {
            compose.runOnUiThread { keyboard.setComposingText(word, 1) }
            compose.waitForIdle()
        }
        composeWord("ab")
        // Accepted: the word is still composed, so the next text of the keyboard replaces it.
        composeWord("abc")
        assertEquals("abc", currentInputText())
        composeWord("abcd")
        assertEquals("abc", currentInputText())
        // The word has ended: what the keyboard composes now is new, and is rejected alone.
        composeWord("e")
        assertEquals("abc", currentInputText())

        compose.runOnUiThread { external.value = "" }
        compose.waitForIdle()
        composeWord("uv")
        compose.onNode(hasSetTextAction()).performImeAction()
        compose.waitForIdle()
        assertEquals(listOf("uv"), submitted)

        // A change from outside does not wait for the word.
        composeWord("z")
        compose.runOnUiThread { external.value = "other" }
        compose.waitForIdle()
        assertEquals("other", currentInputText())
    }

    /** A lazy item comes back with the text it saved: the newer `value` wins, without `onInput`. */
    @Test fun aRestoredFieldShowsTheValueOfNow() {
        val external = mutableStateOf("")
        var shown by mutableStateOf(true)
        val received = mutableListOf<String>()
        compose.setContent {
            val holder = rememberSaveableStateHolder()
            if (shown) holder.SaveableStateProvider("field") {
                KilnInput(id = "f", value = external.value, onInput = { received.add(it); external.value = it })
            }
        }
        compose.onNode(hasSetTextAction()).performTextInput("old")
        compose.waitForIdle()
        compose.runOnUiThread { shown = false }
        compose.waitForIdle()
        compose.runOnUiThread { external.value = "new"; received.clear() }
        compose.runOnUiThread { shown = true }
        compose.waitForIdle()
        assertEquals("new", currentInputText())
        assertEquals(emptyList<String>(), received)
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

    @Test fun onSubmitReceivesWhatTheFieldShows() {
        val submitted = mutableListOf<String>()
        compose.setContent {
            KilnInput(id = "search", value = "", onInput = {}, onSubmit = { submitted.add(it) })
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        compose.onNode(hasSetTextAction()).performTextInput("plasma")
        // Before the field has taken `value` back.
        compose.onNode(hasSetTextAction()).performImeAction()
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(listOf(""), submitted)
        assertEquals("", currentInputText())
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

    @Test fun unchangedValueAfterOnInputTakesTheTypedTextBack() {
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(id = "readonly-ish", value = "fixed", onInput = { received.add(it) })
        }
        compose.waitForIdle()
        compose.onNode(hasSetTextAction()).performTextInput("x")
        compose.waitForIdle()
        assertEquals(listOf("fixedx"), received)
        assertEquals("fixed", currentInputText())
    }

    @Test fun aRejectedTextAppliesWhenTheScreenSetsItLater() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            KilnInput(id = "search", value = external.value, onInput = { received.add(it) })
        }
        compose.waitForIdle()
        compose.onNode(hasSetTextAction()).performTextInput("bad")
        compose.waitForIdle()
        assertEquals("", currentInputText())
        received.clear()
        compose.runOnIdle { external.value = "bad" }
        compose.waitForIdle()
        assertEquals("bad", currentInputText())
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
