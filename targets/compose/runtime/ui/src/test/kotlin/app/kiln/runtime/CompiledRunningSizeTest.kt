package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import java.nio.ByteBuffer
import java.time.Duration
import java.util.zip.CRC32
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeChildAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeFramesAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeInkAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeListAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeParentAudit
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-93: the boxes of the elements on every frame of a transition, under a controlled clock. The
 * expected file was recorded with the sizes read while composing, so late reading may not move a pixel.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledRunningSizeTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})
    private var serial by mutableStateOf(0)
    private var reduced by mutableStateOf(false)

    private val tags = listOf("moving-width", "moving-next", "tall", "later", "padded", "pushing", "grow",
        "shrink", "basis", "beside", "ratio", "holder", "share", "base", "after", "born")

    private fun boxes() = tags.flatMap { tag ->
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().map { node ->
            val at = node.positionInRoot
            "$tag=${at.x.toInt()},${at.y.toInt()},${node.size.width}x${node.size.height}"
        }
    }.joinToString(" ")

    private fun pixels(): String {
        val view = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as View
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        val bytes = ByteBuffer.allocate(bitmap.byteCount).also { bitmap.copyPixelsToBuffer(it) }
        return CRC32().apply { update(bytes.array()) }.value.toString(16)
    }

    private fun settle() = repeat(3) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    private fun toggle() =
        compose.onNodeWithTag("motion", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)

    @Test fun everyFrameKeepsItsBoxes() {
        val screens = listOf<Pair<String, @Composable () -> Unit>>(
            "child" to { Screen_SizeChildAudit() },
            "parent" to { Screen_SizeParentAudit() },
            "list" to { Screen_SizeListAudit() },
            "ink" to { Screen_SizeInkAudit() },
            "frames" to { Screen_SizeFramesAudit() },
        )
        compose.setContent {
            CompositionLocalProvider(LocalKilnReducedMotion provides reduced) { key(serial) { screen() } }
        }
        val geometry = StringBuilder()
        val painted = StringBuilder()
        for ((name, content) in screens) for (mode in listOf("run", "reverse", "reduced")) {
            compose.mainClock.autoAdvance = true
            compose.runOnIdle { screen = content; reduced = mode == "reduced"; serial++ }
            settle()
            compose.mainClock.autoAdvance = false
            fun record(frame: Int) {
                compose.waitForIdle()
                geometry.appendLine("$name $mode $frame ${boxes()}")
                painted.appendLine("$name $mode $frame ${pixels()}")
            }
            record(0)
            toggle()
            for (frame in 1..16) {
                compose.mainClock.advanceTimeByFrame()
                record(frame)
                if (mode == "reverse" && frame == 6) toggle()
            }
        }
        val build = File("build/kiln93").apply { mkdirs() }
        File(build, "geometry.txt").writeText(geometry.toString())
        File(build, "pixels.txt").writeText(painted.toString())
        val expected = requireNotNull(javaClass.getResource("/kiln93-boxes.txt")) { "no expected boxes" }.readText()
        assertEquals(expected, geometry.toString())
    }
}
