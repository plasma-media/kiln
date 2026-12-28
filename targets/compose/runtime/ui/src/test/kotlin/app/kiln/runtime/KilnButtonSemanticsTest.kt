package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** KILN-79: every branch of `kilnButton` keeps what it says about itself and drops only the content. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class KilnButtonSemanticsTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private var title by mutableStateOf<String?>("Name")
    private val clicks = mutableListOf<String>()
    private val menus = mutableListOf<String>()
    private val tokens = mutableMapOf<String, Any>()

    private val ids = listOf("group", "groupMenu", "plain", "plainMenu", "disabled", "leaving")

    private fun settle() = repeat(4) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    private fun show() {
        val targets = listOf("group", "groupMenu")
        val host = KilnUiFocus(
            mapOf("row" to FocusGroup("home", "page", FocusKind.Shelf, targets)),
            targets.map { FocusTarget(it, "row") },
            "home",
            registry = KilnVirtualListRegistry(),
        ) {}
        compose.setContent {
            CompositionLocalProvider(LocalKilnUiFocus provides host) {
                KilnScreenHost {
                    Column {
                        Button("group")
                        Button("groupMenu", menu = true)
                        Button("plain")
                        Button("plainMenu", menu = true)
                        Button("disabled", disabled = true)
                        CompositionLocalProvider(LocalKilnLeaving provides true) { Button("leaving") }
                    }
                }
            }
        }
        settle()
    }

    @androidx.compose.runtime.Composable
    private fun Button(id: String, menu: Boolean = false, disabled: Boolean = false) {
        Box(
            Modifier.kilnButton(
                id = id,
                title = title,
                disabled = disabled,
                onClick = { clicks.add(id) },
                onContextMenu = if (menu) ({ menus.add(id) }) else null,
            ).size(80.dp, 30.dp),
        ) {
            val token = remember { Any() }
            SideEffect { tokens.getOrPut(id) { token }.let { assertSame(id, it, token) } }
            BasicText("content")
        }
    }

    private fun interaction(id: String) = compose.onNode(hasTestTag(id), useUnmergedTree = true)

    private fun walked(node: SemanticsNode): Int =
        1 + if (node.config.isClearingSemantics) 0 else node.children.sumOf(::walked)

    /** Everything a button says about itself but its name. */
    private fun said(id: String): Map<String, String> = interaction(id).fetchSemanticsNode().config
        .filter { it.key != SemanticsProperties.ContentDescription }
        .associate { (key, value) ->
            key.name to if (value is Boolean || value is Role || value is String || value is Unit) value.toString() else "set"
        }

    @Test
    fun aNameTakesAwayTheContentAndNothingElse() {
        title = null
        show()
        val unnamed = ids.associateWith(::said)
        ids.forEach { assertEquals(it, 2, walked(interaction(it).fetchSemanticsNode())) }
        title = "Name"
        settle()
        for (id in ids) {
            val node = interaction(id).fetchSemanticsNode()
            assertEquals(id, unnamed[id], said(id))
            assertEquals(id, listOf("Name"), node.config.getOrNull(SemanticsProperties.ContentDescription))
            assertEquals(id, 1, walked(node))
        }
        // The merged node, which a screen reader reads, has no text of the content.
        for (id in ids) {
            assertNull(id, compose.onNode(hasTestTag(id)).fetchSemanticsNode().config.getOrNull(SemanticsProperties.Text))
        }
    }

    @Test
    fun theActionsOfANamedButtonWork() {
        show()
        for (id in listOf("group", "groupMenu", "plain", "plainMenu")) {
            interaction(id).performSemanticsAction(SemanticsActions.RequestFocus)
            settle()
            interaction(id).assertIsFocused()
            val config = interaction(id).fetchSemanticsNode().config
            assertEquals(id, Role.Button, config.getOrNull(SemanticsProperties.Role))
            interaction(id).performSemanticsAction(SemanticsActions.OnClick)
        }
        for (id in listOf("groupMenu", "plainMenu")) {
            interaction(id).performSemanticsAction(SemanticsActions.OnLongClick)
        }
        settle()
        assertEquals(listOf("group", "groupMenu", "plain", "plainMenu"), clicks)
        assertEquals(listOf("groupMenu", "plainMenu"), menus)
        assertNotNull(interaction("disabled").fetchSemanticsNode().config.getOrNull(SemanticsProperties.Disabled))
    }

    /** The content is checked for being the same one by every recomposition of it, see `Button`. */
    @Test
    fun aNewNameKeepsTheFocusAndTheContent() {
        show()
        for (id in listOf("group", "groupMenu", "plain", "plainMenu")) {
            interaction(id).performSemanticsAction(SemanticsActions.RequestFocus)
            settle()
            for (next in listOf(null, "Other", null, "Name")) {
                title = next
                settle()
                interaction(id).assertIsFocused()
            }
        }
    }

    /** What Chromium takes for a name, though Kotlin calls it blank. */
    @Test
    fun aNoBreakOrAnIdeographicSpaceIsAName() {
        title = null
        show()
        for (space in listOf("\u00a0", "\u3000")) {
            title = space
            settle()
            val node = interaction("plain").fetchSemanticsNode()
            assertEquals(listOf(space), node.config.getOrNull(SemanticsProperties.ContentDescription))
            assertEquals(1, walked(node))
        }
    }

    @Test
    fun aBlankNameIsNoName() {
        title = null
        show()
        for (blank in listOf("", "   ", "\t\n")) {
            title = blank
            settle()
            for (id in ids) {
                val node = interaction(id).fetchSemanticsNode()
                assertNull(id, node.config.getOrNull(SemanticsProperties.ContentDescription))
                assertEquals(id, 2, walked(node))
            }
        }
    }
}
