package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.logic.m_state.m_log.lines
import kiln.generated.m_screens.m_Hooks_2e_tsx.Screen_Hooks
import kiln.generated.m_screens.m_Recompose_2e_tsx.Screen_Inline
import kiln.generated.m_screens.m_Recompose_2e_tsx.Screen_ViaHook
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** KILN-32: the project `conformance/hooks-project`, which Chromium runs in `conformance/hooks.mjs`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledHooksTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})

    @Before fun start() {
        lines.clear()
        compose.setContent { screen() }
    }

    private fun show(content: @Composable () -> Unit) {
        screen = content
        settle()
    }

    /** Queued writes are flushed by a posted message; query answers come from another thread. */
    private fun settle() {
        repeat(3) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun text(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode()
        .config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun await(tag: String, expected: String) {
        compose.waitUntil(5_000) { settle(); text(tag) == expected }
    }

    private fun click(tag: String) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    @Test fun hooksKeepStatePerCallAndBelongToTheComponent() {
        show { Screen_Hooks() }
        assertEquals("1", text("first"))
        assertEquals("10", text("second"))
        assertEquals("3 6", text("chain"))
        assertEquals("start", text("label"))
        await("title", "title 7 title 8")
        await("pages", "page 1")
        click("more")
        await("pages", "page 1, page 2")
        click("add")
        assertEquals("2", text("first"))
        assertEquals("two calls, two states", "10", text("second"))
        assertEquals("4 8", text("chain"))
        assertEquals("changed", text("label"))
        assertEquals("2", text("loads"))

        click("toggle")
        compose.waitUntil(5_000) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(120))
            compose.waitForIdle()
            text("a-ticks").toInt() >= 3 && text("b-ticks").toInt() >= 3
        }
        click("toggle")
        assertEquals(listOf("b cleanup", "a cleanup").sorted(), lines.filter { it.endsWith("cleanup") }.sorted())
        val after = lines.size
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(500))
        compose.waitForIdle()
        assertEquals("the timers of the hook died with their component", after, lines.size)
    }

    @Test fun aSignalFromAHookRecomposesWhatAnInlineSignalDoes() {
        fun counts(content: @Composable () -> Unit): Map<String, Int> {
            show {}
            lines.clear()
            show(content)
            assertEquals("1 2", text("value"))
            repeat(3) { click("add") }
            assertEquals("4 8", text("value"))
            return lines.groupingBy { it }.eachCount()
        }
        val inline = counts { Screen_Inline() }
        val hook = counts { Screen_ViaHook() }
        assertEquals(inline, hook)
    }
}
