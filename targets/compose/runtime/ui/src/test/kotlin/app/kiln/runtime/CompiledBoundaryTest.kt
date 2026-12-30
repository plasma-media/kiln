package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import java.nio.ByteBuffer
import java.time.Duration
import java.util.zip.CRC32
import kiln.generated.logic.m_state.m_audit85.events
import kiln.generated.m_screens.m_BoundaryBehaviourAudit_2e_tsx.Screen_BoundaryBehaviourAudit
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-94: the boxes, the order of traversal, the focus, the pixels and the order of the marks after
 * every step. The expected file was recorded without boundaries, so a boundary may change none of them.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledBoundaryTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private fun settle() = repeat(3) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    /** The nodes in the order of traversal. */
    private fun nodes(): String {
        val out = mutableListOf<String>()
        fun walk(node: SemanticsNode) {
            val tag = node.config.getOrNull(SemanticsProperties.TestTag)
            val text = node.config.getOrNull(SemanticsProperties.Text)?.joinToString("") { it.text }
            val focused = node.config.getOrNull(SemanticsProperties.Focused) == true
            val at = node.positionInRoot
            out += "${tag ?: ""}/${text ?: ""}=${at.x.toInt()},${at.y.toInt()},${node.size.width}x${node.size.height}" +
                if (focused) "*" else ""
            node.children.forEach(::walk)
        }
        walk(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        return out.joinToString(" ")
    }

    private fun pixels(): String {
        val view = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as View
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        val bytes = ByteBuffer.allocate(bitmap.byteCount).also { bitmap.copyPixelsToBuffer(it) }
        return CRC32().apply { update(bytes.array()) }.value.toString(16)
    }

    @Test fun aBoundaryChangesNothing() {
        events.clear()
        compose.setContent { Screen_BoundaryBehaviourAudit() }
        settle()
        val log = StringBuilder()
        fun record(step: String) {
            settle()
            // How often a class is read is what boundaries change; the lifetime marks may not.
            val marks = events.filterNot { it.endsWith(".class") }
            events.clear()
            log.appendLine("$step marks: ${marks.joinToString(" ")}")
            log.appendLine("$step nodes: ${nodes()}")
            log.appendLine("$step pixels: ${pixels()}")
        }
        fun act(tag: String, action: androidx.compose.ui.semantics.SemanticsPropertyKey<androidx.compose.ui.semantics.AccessibilityAction<() -> Boolean>>) {
            compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(action)
            record("$tag.${action.name}")
        }
        record("mount")
        act("moved", SemanticsActions.RequestFocus)
        for (tag in listOf("next-count", "next-shape", "next-count", "next-shape", "reorder", "next-shape", "next-shape")) {
            act(tag, SemanticsActions.OnClick)
        }
        act("tile-for-c", SemanticsActions.RequestFocus)
        act("light", SemanticsActions.OnClick)
        act("tile-virtual-a", SemanticsActions.RequestFocus)
        act("light", SemanticsActions.OnClick)
        val expected = File(requireNotNull(javaClass.getResource("/kiln94-behaviour.txt")).toURI())
        val record = System.getenv("KILN_RECORD")
        if (record != null) File(record).writeText(log.toString())
        else assertEquals(expected.readText(), log.toString())
    }
}
