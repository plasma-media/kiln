package app.kiln.runtime

import android.os.Looper
import android.view.KeyEvent
import androidx.activity.OnBackPressedCallback
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.text.AnnotatedString
import java.io.File
import java.time.Duration
import kiln.generated.remote.m_Profile_2e_tsx.Screen_Profile
import kiln.generated.remote.m_screens.m_Example_2e_tsx.T_Card as Card
import kiln.generated.remote.m_screens.m_Example_2e_tsx.T_Row as Row
import kiln.generated.remote.m_screens.m_Example_2e_tsx.Screen_Example
import kiln.generated.remote.m_screens.m_Paths_2e_tsx.Screen_Paths
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-33: the focused element after every key of `conformance/remote.expected.json`. Chromium walks the
 * same screens with the same file in `conformance/remote.mjs`.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledRemoteTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})

    /** Back presses which no screen took. */
    private var system = 0

    @Before fun start() {
        compose.runOnUiThread {
            compose.activity.onBackPressedDispatcher.addCallback(object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() { system++ }
            })
        }
        compose.setContent { screen() }
    }

    /** A text field left focused stays with the input method, which outlives the test in this process. */
    @After fun leave() {
        screen = {}
        settle()
    }

    private fun settle() {
        repeat(8) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun focused() = compose.onAllNodes(isFocused(), useUnmergedTree = true).fetchSemanticsNodes()
        .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag) }.joinToString("+")

    private fun walk(name: String, content: @Composable () -> Unit) {
        screen = { KilnScreenHost(content) }
        settle()
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val steps = JSONObject(File(directory, "remote.expected.json").readText()).getJSONArray(name)
        val seen = mutableListOf<String>()
        val expected = mutableListOf<String>()
        for (index in 0 until steps.length()) {
            val step = steps.getJSONArray(index)
            val action = step.getString(0)
            when {
                action == "open" -> {}
                action.startsWith("type ") -> {
                    val (_, id, text) = action.split(" ")
                    compose.onNodeWithTag(id).performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString(text)) }
                }
                // Through the activity, as the key of a remote comes: unhandled, it reaches the system.
                action == "back" -> compose.runOnUiThread {
                    for (kind in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                        compose.activity.dispatchKeyEvent(KeyEvent(0L, 0L, kind, KeyEvent.KEYCODE_BACK, 0))
                    }
                }
                else -> compose.onRoot().performKeyInput {
                    pressKey(when (action) {
                        "left" -> Key.DirectionLeft
                        "right" -> Key.DirectionRight
                        "up" -> Key.DirectionUp
                        "down" -> Key.DirectionDown
                        "ok" -> Key.DirectionCenter
                        else -> error(action)
                    })
                }
            }
            settle()
            seen += "$action ${focused()}"
            expected += "$action ${step.getString(1)}"
        }
        assertEquals(expected.joinToString("\n"), seen.joinToString("\n"))
    }

    private val rows = "abcdef".map { row ->
        Row(id = "$row", title = "$row", cards = (1..12).map { Card(id = "$row$it", title = "$row$it") }.toMutableList())
    }.toMutableList()

    @Test fun rowsOfCards() = walk("rows") { Screen_Example(rows) }

    @Test fun aTextFieldKeepsItsCaret() {
        screen = { KilnScreenHost { Screen_Profile() } }
        settle()
        val name = compose.onNodeWithTag("profile-name")
        name.performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString("Ann")) }
        settle()
        fun caret() = name.fetchSemanticsNode().config[SemanticsProperties.TextSelectionRange].start
        val before = caret()
        compose.onRoot().performKeyInput { pressKey(Key.DirectionLeft) }
        settle()
        assertEquals(before - 1, caret())
        assertEquals("profile-name", focused())
    }

    @Test fun formAndDialog() = walk("form") { Screen_Profile() }

    @Test fun removedTargetsReplacedScreensAndBack() {
        walk("paths") { Screen_Paths() }
        // Only the Back over the dialog without a handler went past the screen.
        assertEquals(1, system)
    }
}
