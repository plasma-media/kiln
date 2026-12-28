package app.kiln.runtime

import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.m_screens.m_Kiln79Card_2e_tsx.Screen_Kiln79Card
import kiln.generated.m_screens.m_Kiln79Screen_2e_tsx.Screen_Kiln79Screen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** KILN-79: the content of a `<button>` with an `aria-label` is presentational, as in WAI-ARIA. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln79Test {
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

    private fun all(): List<SemanticsNode> {
        fun walk(node: SemanticsNode): List<SemanticsNode> = listOf(node) + node.children.flatMap(::walk)
        return walk(compose.onNode(androidx.compose.ui.test.isRoot(), useUnmergedTree = true).fetchSemanticsNode())
    }

    private fun node(id: String) = compose.onNode(hasTestTag(id), useUnmergedTree = true).fetchSemanticsNode()

    /**
     * What accessibility walks from here: `SemanticsNode.replacedChildren` stops at a node which clears.
     * The unmerged tree of the tests keeps what is under it.
     */
    private fun walked(node: SemanticsNode): List<SemanticsNode> =
        listOf(node) + if (node.config.isClearingSemantics) emptyList() else node.children.flatMap(::walked)

    private fun composeView(view: View): View? = if (view.javaClass.simpleName == "AndroidComposeView") view
        else (view as? ViewGroup)?.let { group -> (0 until group.childCount).firstNotNullOfOrNull { composeView(group.getChildAt(it)) } }

    /** The children in the node which Android itself gets. */
    private fun platformChildren(node: SemanticsNode): Int = compose.runOnUiThread {
        val view = checkNotNull(composeView(compose.activity.window.decorView))
        view.accessibilityNodeProvider.createAccessibilityNodeInfo(node.id)!!.childCount
    }

    private fun name(node: SemanticsNode) = node.config.getOrNull(SemanticsProperties.ContentDescription)

    private fun texts(node: SemanticsNode) = walked(node).flatMap { it.config.getOrNull(SemanticsProperties.Text).orEmpty() }.map { it.text }

    private fun click(id: String) {
        compose.onNode(hasTestTag(id), useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    @Test
    fun theCardOfTheApplicationIsOneNode() {
        show { Screen_Kiln79Card() }
        val card = all().single { name(it) == listOf("Film") }
        assertEquals(1, walked(card).size)
        assertEquals(0, platformChildren(card))
    }

    @Test
    fun onlyAButtonWithANameHidesItsContent() {
        show { Screen_Kiln79Screen() }
        for ((id, text) in listOf("live" to "live text", "empty" to "empty text", "spaces" to "spaces text")) {
            assertEquals(id, null, name(node(id)))
            assertEquals(id, listOf(text), texts(node(id)))
            assertTrue(id, platformChildren(node(id)) > 0)
        }
        assertEquals(listOf("Content"), name(node("content")))
        assertEquals(1, walked(node("content")).size)
        assertEquals(0, platformChildren(node("content")))
        assertEquals(1, walked(node("unseen")).size)
        assertTrue(all().none { hasTag(it, "gone") })
        for (card in listOf("card a", "card b")) assertEquals(1, walked(all().single { name(it) == listOf(card) }).size)
    }

    private fun hasTag(node: SemanticsNode, tag: String) = node.config.getOrNull(SemanticsProperties.TestTag) == tag

    @Test
    fun theTreeFollowsTheName() {
        show { Screen_Kiln79Screen() }
        val before = node("liveText").id
        for (round in 0..1) {
            click("rename")
            assertEquals(listOf("Renamed"), name(node("live")))
            assertEquals(1, walked(node("live")).size)
            assertEquals(0, platformChildren(node("live")))
            assertEquals("the text is not composed again", before, node("liveText").id)
            click("rename")
            assertEquals(null, name(node("live")))
            assertEquals(listOf("live text"), texts(node("live")))
            assertTrue(platformChildren(node("live")) > 0)
            assertEquals(before, node("liveText").id)
        }
    }

    @Test
    fun aControlInsideIsNotLost() {
        show { Screen_Kiln79Screen() }
        val inside = walked(node("withControls"))
        assertTrue(inside.any { hasTag(it, "innerButton") })
        assertTrue(inside.any { it.config.getOrNull(SemanticsActions.SetText) != null })
        assertEquals(listOf("With controls"), name(node("withControls")))

        // A control which comes later, and goes.
        for (round in 0..1) {
            assertEquals(1, walked(node("late")).size)
            assertEquals(0, platformChildren(node("late")))
            click("reveal")
            assertTrue(walked(node("late")).any { hasTag(it, "lateButton") })
            assertTrue(platformChildren(node("late")) > 0)
            click("reveal")
        }
    }
}
