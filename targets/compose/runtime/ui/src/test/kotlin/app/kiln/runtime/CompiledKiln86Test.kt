package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.m_screens.m_Kiln86Main_2e_tsx.Screen_Kiln86Main
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** KILN-86: `keyed` by function name (and other value forms) in For and VirtualList. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h800dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln86Test {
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

    private fun collectText(node: SemanticsNode): String = buildString {
        node.config.getOrNull(SemanticsProperties.Text)?.forEach { append(it.text) }
        node.children.forEach { append(collectText(it)) }
    }

    private fun textOf(id: String): String =
        collectText(compose.onNode(hasTestTag(id), useUnmergedTree = true).fetchSemanticsNode())

    private fun click(id: String) {
        compose.onNode(hasTestTag(id), useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    private fun focus(id: String) {
        compose.onNode(hasTestTag(id), useUnmergedTree = true).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
    }

    @Test
    fun keyedByFunctionNameAndRowPreservation() {
        show { Screen_Kiln86Main() }

        assertEquals("A:0@0", textOf("row-a"))
        assertEquals("B:0@1", textOf("row-b"))
        assertEquals("A:0@0", textOf("lrow-a"))
        assertEquals("B:0@1", textOf("lrow-b"))
        assertEquals("A:0@0", textOf("vrow-a"))
        assertEquals("B:0@1", textOf("vrow-b"))

        assertEquals("A@0", textOf("mod-arrow-a"))
        assertEquals("A@0", textOf("mod-num-10"))
        assertEquals("A@0", textOf("loc-arrow-a"))
        assertEquals("A@0", textOf("imp-fn-a"))
        assertEquals("A@0", textOf("imp-arrow-a"))
        assertEquals("A@0", textOf("re-fn-a"))
        assertEquals("A@0", textOf("re-alias-a"))
        assertEquals("A@0", textOf("re-arrow-a"))
        assertEquals("A@0", textOf("re-opt-a"))
        assertEquals("A@0", textOf("re-opt-idx-a"))
        assertEquals("A@0", textOf("untyped-a"))
        assertEquals("Single@0", textOf("zero-arg"))
        assertEquals("A@0", textOf("prop-for-a"))
        assertEquals("A@0", textOf("prop-vl-a"))
        assertEquals("A@0", textOf("vl-lfn-a"))
        assertEquals("A@0", textOf("vl-larrow-a"))
        assertEquals("A@0", textOf("vl-opt-a"))
        assertEquals("A@0", textOf("vl-num-10"))
        assertEquals("A@0", textOf("vl-untyped-a"))

        assertEquals("Single@0", textOf("mode-true"))
        assertEquals("Single@0", textOf("mode-bare"))
        assertEquals("Single@0", textOf("mode-omit"))
        assertEquals("Single@0", textOf("mode-const-true"))
        assertEquals("Single@0", textOf("mode-false"))
        assertEquals("Single@0", textOf("mode-const-false"))
        assertEquals("X@0", textOf("nested-g1-x"))
        assertEquals("Y@1", textOf("nested-g1-y"))
        assertEquals("empty-for", textOf("fb-for"))
        assertEquals("Single", textOf("in-show"))
        assertEquals("Single", textOf("in-slot"))

        // Increment per-row signals and focus row-a
        click("row-a")
        click("row-a")
        click("row-b")
        click("lrow-a")
        click("vrow-a")
        assertEquals("A:2@0", textOf("row-a"))
        assertEquals("B:1@1", textOf("row-b"))
        assertEquals("A:1@0", textOf("lrow-a"))
        assertEquals("A:1@0", textOf("vrow-a"))

        focus("row-a")
        compose.onNode(hasTestTag("row-a"), useUnmergedTree = true).assertIsFocused()

        // Reorder [b, a]: row signals and focus preserved, indices updated
        click("act-reorder")
        assertEquals("B:1@0", textOf("row-b"))
        assertEquals("A:2@1", textOf("row-a"))
        assertEquals("A:1@1", textOf("lrow-a"))
        assertEquals("A:1@1", textOf("vrow-a"))
        compose.onNode(hasTestTag("row-a"), useUnmergedTree = true).assertIsFocused()

        // Prepend [c, b, a]: row signals and focus preserved, indices updated
        click("act-prepend")
        assertEquals("C:0@0", textOf("row-c"))
        assertEquals("B:1@1", textOf("row-b"))
        assertEquals("A:2@2", textOf("row-a"))
        assertEquals("A:1@2", textOf("lrow-a"))
        assertEquals("A:1@2", textOf("vrow-a"))
        compose.onNode(hasTestTag("row-a"), useUnmergedTree = true).assertIsFocused()

        // Replace item with same key ("a"): title updates to A2, signal & focus preserved
        click("act-replace")
        assertEquals("A2:2@2", textOf("row-a"))
        assertEquals("A2:1@2", textOf("lrow-a"))
        assertEquals("A2:1@2", textOf("vrow-a"))
        assertEquals("A2@2", textOf("prop-for-a"))
        assertEquals("A2@2", textOf("prop-vl-a"))
        compose.onNode(hasTestTag("row-a"), useUnmergedTree = true).assertIsFocused()

        // Duplicate key shows fallback
        click("act-dup")
        assertEquals("empty-for", textOf("fb-for"))

        // Toggle Show off and back on
        click("act-toggle-show")
        compose.onNode(hasTestTag("in-show"), useUnmergedTree = true).assertDoesNotExist()
        click("act-toggle-show")
        assertEquals("Single", textOf("in-show"))
    }
}
