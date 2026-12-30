package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.m_screens.m_PaintStateAudit_2e_tsx.Screen_PaintAudit
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-91: what a state paints late looks as the same declarations do on an element without states, which
 * is painted by the modifiers of the composition. Each case has an element with the states, a twin with the
 * declarations of the state and a twin without them.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledStatePaintTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val failures = mutableListOf<String>()

    private val focused = listOf("fill", "square", "ring", "inset", "swap", "border", "round", "fade", "grow",
        "turn", "ink", "span", "inherited", "themed", "layered", "masked", "within", "below", "mixed", "shift",
        "sqborder", "sqring", "depth", "tv", "deep")

    private fun settle() = repeat(3) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)
    private fun focus(tag: String) { node(tag).performSemanticsAction(SemanticsActions.RequestFocus); settle() }
    private fun click(tag: String) { node(tag).performSemanticsAction(SemanticsActions.OnClick); settle() }

    private fun picture(): Bitmap {
        val view = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as View
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        return bitmap
    }

    private fun cell(picture: Bitmap, name: String, twin: String): IntArray {
        val bounds = node("cell-$name-$twin").fetchSemanticsNode().boundsInRoot
        val width = bounds.width.toInt()
        val height = bounds.height.toInt()
        return IntArray(width * height).also {
            picture.getPixels(it, 0, width, bounds.left.toInt(), bounds.top.toInt(), width, height)
        }
    }

    private fun same(step: String, name: String, twin: String) {
        val picture = picture()
        val live = cell(picture, name, "live")
        val expected = cell(picture, name, twin)
        val differ = live.indices.count { live[it] != expected[it] }
        if (differ > 0) failures += "$step: $name differs from `$twin` in $differ pixels"
    }

    @Test
    fun aStatePaintsWhatTheSameDeclarationsPaintWithoutIt() {
        compose.setContent { Screen_PaintAudit() }
        settle()

        // Focus on the first frame: the button asked for it when it appeared.
        same("first frame", "first", "on")
        // Every case shows its state, or the comparisons below say nothing.
        val start = picture()
        for (name in focused + listOf("hover", "active", "disabled")) {
            assertTrue("$name: the twins look alike", !cell(start, name, "on").contentEquals(cell(start, name, "off")))
        }
        for (name in focused + listOf("hover", "active", "disabled")) same("at rest", name, "off")

        for (name in focused) {
            focus(name)
            same("focused", name, "on")
            focus("tint")
            same("blurred", name, "off")
        }

        node("hover").performMouseInput { moveTo(center) }
        settle()
        same("hovered", "hover", "on")
        node("theme").performMouseInput { moveTo(center) }
        settle()
        same("left", "hover", "off")

        node("active").performMouseInput { moveTo(center); press() }
        settle()
        same("pressed", "active", "on")
        node("active").performMouseInput { release() }
        settle()
        same("released", "active", "off")

        click("disable")
        same("disabled", "disabled", "on")
        click("disable")
        same("enabled", "disabled", "off")

        // There and back within a few frames.
        compose.mainClock.autoAdvance = false
        for (name in listOf("fill", "ring", "fill", "ring", "fill")) {
            node(name).performSemanticsAction(SemanticsActions.RequestFocus)
            compose.mainClock.advanceTimeByFrame()
        }
        compose.mainClock.autoAdvance = true
        settle()
        same("after quick moves", "fill", "on")
        same("after quick moves", "ring", "off")

        // The theme changes under focus, and a condition of the screen on the same element.
        focus("themed")
        val dark = cell(picture(), "themed", "live")
        click("theme")
        same("light theme", "themed", "on")
        assertTrue("the theme changes the fill", !dark.contentEquals(cell(picture(), "themed", "live")))
        click("theme")
        same("dark theme", "themed", "on")

        focus("mixed")
        click("tint")
        same("tinted and focused", "mixed", "on")
        focus("tint")
        same("tinted", "mixed", "off")
        click("tint")
        same("untinted", "mixed", "off")

        // The focused element leaves, and a new one comes and takes the focus.
        focus("first")
        same("focused again", "first", "on")
        click("show")
        node("first").assertDoesNotExist()
        click("show")
        same("shown again", "first", "on")

        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }
}
