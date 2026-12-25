package app.kiln.runtime

import android.graphics.Bitmap
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import kiln.generated.kiln34.m_Words_2e_tsx.Screen_Words
import kiln.generated.kiln34.m_WordsBare_2e_tsx.Screen_WordsBare
import kiln.generated.kiln34.m_WordsLater_2e_tsx.Screen_WordsLater
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-42: what a dialog shows is painted. Semantics hold a text which is not drawn, so this looks at
 * pixels. The screens run inside the navigation of routes, whose layer wrapped a screen of a dialog alone
 * to nothing; `captureToImage` draws through the hardware renderer, which then left the texts out.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class DialogPaintTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})

    private fun settle() {
        repeat(8) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    /** Names of what the tree holds and the picture does not. */
    private fun unpainted(expected: List<String>): List<String> {
        val image: Bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val nodes = compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true).fetchSemanticsNodes()
        return expected.filter { name ->
            val node = nodes.lastOrNull { node ->
                node.config.getOrElse(SemanticsProperties.TestTag) { "" } == name ||
                    node.config.getOrElse(SemanticsProperties.Text) { emptyList() }.any { it.text == name }
            } ?: return@filter true
            val bounds = node.boundsInRoot
            val colors = HashSet<Int>()
            for (x in bounds.left.toInt() until minOf(bounds.right.toInt(), image.width)) {
                for (y in bounds.top.toInt() until minOf(bounds.bottom.toInt(), image.height)) colors += image.getPixel(x, y)
            }
            // A picture of one colour over a background of its own is all red; a text has two at least.
            if (name == "pic" || name == "icon") colors.none { (it shr 16 and 255) > 200 && (it shr 8 and 255) < 80 } else colors.size < 2
        }
    }

    private fun show(content: @Composable () -> Unit) {
        screen = {}
        settle()
        screen = content
        settle()
    }

    @Test fun everythingInADialogIsPainted() {
        val routes = listOf(RouteSpec("/", null, emptyList(), emptyMap(), history = true))
        compose.setContent {
            val content = screen
            key(content) {
                val router = androidx.compose.runtime.remember { KilnRouter(routes, Destination("/")) }
                Box(Modifier.fillMaxSize()) { KilnNavDisplay(router) { content() } }
            }
        }
        val found = mutableListOf<String>()
        fun check(step: String, vararg expected: String) {
            unpainted(expected.toList()).forEach { found += "$step: $it" }
        }
        show { Screen_Words() }
        check("Words", "plain", "nested", "value", "hint", "pic", "icon", "face")
        show { Screen_WordsBare() }
        check("WordsBare", "alone")
        show { Screen_WordsLater() }
        check("closed", "open")
        compose.onNodeWithTag("open", useUnmergedTree = true).performClick()
        settle()
        check("opened", "zero", "change", "inner")
        compose.onNodeWithTag("change", useUnmergedTree = true).performClick()
        settle()
        check("changed", "more", "change", "inner")
        compose.onNodeWithTag("inner", useUnmergedTree = true).performClick()
        settle()
        check("nested", "deep")
        screen = {}
        settle()
        assertEquals(emptyList<String>(), found)
    }
}
