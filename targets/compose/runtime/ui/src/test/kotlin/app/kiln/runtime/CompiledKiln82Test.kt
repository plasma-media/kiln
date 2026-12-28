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
import kiln.generated.m_screens.m_Kiln82Main_2e_tsx.Screen_Kiln82Main
import kiln.generated.m_screens.m_Kiln82Rich_2e_tsx.Screen_Kiln82Rich
import kiln.generated.m_screens.m_Outer_2e_tsx.Screen_Outer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** KILN-82: optional / nullable function props whose return type is itself nullable. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln82Test {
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

    private fun exists(id: String): Boolean =
        compose.onAllNodes(hasTestTag(id), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun click(id: String) {
        compose.onNode(hasTestTag(id), useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    @Test
    fun plasmaDefectOptionalFunctionPropOmittedAndPassed() {
        show { Screen_Kiln82Main() }
        assertEquals("none", textOf("clicked"))
        // Omitted group: Show does not render span
        assertTrue(!exists("omitted-text"))
        // Passed group={() => "a"}: Show renders "a"
        assertTrue(exists("present-text"))
        assertEquals("a", textOf("present-text"))
        // Passed group={() => undefined}: Show renders "" (group !== undefined is true, group?.() ?? "" is "")
        assertTrue(exists("undef-text"))
        assertEquals("", textOf("undef-text"))

        click("omitted")
        assertEquals("omitted", textOf("clicked"))
        click("present")
        assertEquals("present", textOf("clicked"))
    }

    @Test
    fun outerScreenDirectCallWithAndWithoutGroup() {
        show { Screen_Outer(id = "direct-none") }
        assertTrue(!exists("direct-none-text"))
    }

    @Test
    fun outerScreenDirectCallWithGroupReturningValue() {
        show { Screen_Outer(id = "direct-val", group = { "hello" }) }
        assertEquals("hello", textOf("direct-val-text"))
    }

    @Test
    fun richUiSignalMemoContextHookRefAsyncFactoryAndMap() {
        show {
            Screen_Kiln82Rich(
                initial = { "init" },
                factory = { { "nested" } },
                map = linkedMapOf("k" to { "mapped" }),
                asyncGroup = { "async-ok" },
            )
        }
        assertEquals("init", textOf("sig-val"))
        assertEquals("init", textOf("memo-val"))
        assertEquals("init|init", textOf("hook-val"))
        assertEquals("init", textOf("ctx-val"))
        assertEquals("init", textOf("null-val"))
        assertEquals("nested", textOf("factory-val"))
        assertEquals("mapped", textOf("map-val"))
        assertEquals("yes", textOf("ref-val"))

        click("run-async")
        assertEquals("async-ok", textOf("async-val"))

        click("set-fn")
        assertEquals("updated", textOf("sig-val"))
        assertEquals("updated", textOf("memo-val"))
        assertEquals("init", textOf("ctx-val"))
        assertEquals("updated", textOf("null-val"))

        click("set-undef")
        assertEquals("sig-empty", textOf("sig-val"))
        assertEquals("memo-empty", textOf("memo-val"))
        assertEquals("init", textOf("ctx-val"))
        assertEquals("null-empty", textOf("null-val"))

        click("clear-fn")
        assertEquals("sig-empty", textOf("sig-val"))
        assertEquals("memo-empty", textOf("memo-val"))
        assertEquals("init", textOf("ctx-val"))
        assertEquals("null-empty", textOf("null-val"))
    }

    @Test
    fun richUiWithAllOptionalPropsOmitted() {
        show { Screen_Kiln82Rich() }
        assertEquals("sig-empty", textOf("sig-val"))
        assertEquals("memo-empty", textOf("memo-val"))
        assertEquals("hook-getter-empty|hook-empty", textOf("hook-val"))
        assertEquals("ctx-empty", textOf("ctx-val"))
        assertEquals("null-empty", textOf("null-val"))
        assertEquals("factory-empty", textOf("factory-val"))
        assertEquals("map-empty", textOf("map-val"))
        click("run-async")
        assertEquals("async-nil", textOf("async-val"))
    }
}
