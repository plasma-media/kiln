package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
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
            kilnUiMount(
                listOf(
                    kilnUiNode(
                        tag = "Input",
                        rules = emptyList(),
                        classes = emptyList(),
                        children = emptyList(),
                        id = "search",
                        value = external.value,
                        onInput = { received.add(it) },
                    ),
                ),
            )
        }
        compose.waitForIdle()

        // User types "a", app has not echoed it yet.
        compose.onNode(hasSetTextAction()).performTextInput("a")
        compose.waitForIdle()
        assertEquals(listOf("a"), received)
        assertEquals("a", currentInputText())

        // User types "b" before the echo of "a" arrives.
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
            kilnUiMount(
                listOf(
                    kilnUiNode(
                        tag = "Input",
                        rules = emptyList(),
                        classes = emptyList(),
                        children = emptyList(),
                        id = "search",
                        value = external.value,
                        onInput = {
                            received.add(it)
                            external.value = it
                        },
                    ),
                ),
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("hello")
        compose.waitForIdle()
        assertEquals("hello", currentInputText())
        assertEquals(listOf("hello"), received)

        received.clear()
        // Programmatic clear back to "" after user typed.
        compose.runOnIdle { external.value = "" }
        compose.waitForIdle()
        assertEquals("", currentInputText())
        assertEquals(emptyList<String>(), received)
    }

    @Test fun transformedValueAppliedByOnInputUpdatesFieldWithoutLoop() {
        val external = mutableStateOf("")
        val received = mutableListOf<String>()
        compose.setContent {
            kilnUiMount(
                listOf(
                    kilnUiNode(
                        tag = "Input",
                        rules = emptyList(),
                        classes = emptyList(),
                        children = emptyList(),
                        id = "code",
                        value = external.value,
                        onInput = {
                            received.add(it)
                            external.value = it.uppercase()
                        },
                    ),
                ),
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
            kilnUiMount(
                listOf(
                    kilnUiNode(
                        tag = "Input",
                        rules = emptyList(),
                        classes = emptyList(),
                        children = emptyList(),
                        id = "search",
                        value = external.value,
                        onInput = { /* delayed echo: external not updated yet */ },
                        onSubmit = { submitted.add(it) },
                    ),
                ),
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
            kilnUiMount(
                listOf(
                    kilnUiNode(
                        tag = "Input",
                        rules = emptyList(),
                        classes = emptyList(),
                        children = emptyList(),
                        id = "field",
                        value = external.value,
                        onInput = { received.add(it) },
                    ),
                ),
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
            kilnUiMount(
                listOf(
                    kilnUiNode(
                        tag = "Input",
                        rules = emptyList(),
                        classes = emptyList(),
                        children = emptyList(),
                        id = "readonly-ish",
                        value = external.value,
                        onInput = { received.add(it) },
                    ),
                ),
            )
        }
        compose.waitForIdle()

        compose.onNode(hasSetTextAction()).performTextInput("x")
        compose.waitForIdle()
        assertEquals(listOf("fixedx"), received)
        // Matches Solid DOM (<input value={signal()} onInput={...} />):
        // signal did not change, so the input keeps the typed text.
        assertEquals("fixedx", currentInputText())
    }
}
