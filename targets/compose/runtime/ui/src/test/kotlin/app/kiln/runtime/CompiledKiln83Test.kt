package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.m_screens.m_Kiln83Main_2e_tsx.Screen_Kiln83Main
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** KILN-83: re-exported functions and custom hooks preserve optional, default, and rest parameters. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln83Test {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private fun settle() = repeat(4) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    private fun show(screen: @Composable () -> Unit) {
        compose.setContent { screen() }
        settle()
    }

    private fun textOf(id: String): String =
        compose.onNode(hasTestTag(id), useUnmergedTree = true)
            .fetchSemanticsNode()
            .config.getOrNull(SemanticsProperties.Text)
            .orEmpty()
            .joinToString("") { it.text }

    private fun click(id: String) {
        compose.onNode(hasTestTag(id), useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    @Test
    fun reexportedOptionalParamsValuesAndHooks() {
        show { Screen_Kiln83Main() }
        assertEquals("3", textOf("opt-omit"))
        assertEquals("3", textOf("opt-undef"))
        assertEquals("31", textOf("opt-full"))
        assertEquals("4", textOf("opt-alias"))
        assertEquals("5", textOf("opt-impexp"))
        assertEquals("10|19", textOf("dep-vals"))
        assertEquals("none|ok|none", textOf("cb-vals"))
        assertEquals("10|15|6", textOf("rest-vals"))
        assertEquals("5|7", textOf("arrow-vals"))
        assertEquals("7", textOf("val-opt"))
        assertEquals("6", textOf("val-arrow"))
        assertEquals("10", textOf("hook-def"))
        assertEquals("10", textOf("hook-undef"))
        assertEquals("20", textOf("hook-alias"))
        assertEquals("10", textOf("hook-impexp"))
        assertEquals("5|9", textOf("hook-arrow"))
        assertEquals("idle", textOf("async-out"))

        click("inc-btn")
        assertEquals("11", textOf("hook-def"))
        assertEquals("13", textOf("hook-undef"))
        assertEquals("25", textOf("hook-alias"))

        click("async-btn")
        assertEquals("1:-:def|2:-:z", textOf("async-out"))
    }
}
