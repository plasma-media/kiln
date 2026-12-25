package app.kiln.runtime

import org.junit.After
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.runtime.remember
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-39: one press of the Back key of a remote or of the three-button bar reaches `useBackHandler`
 * or the system. Compose takes an unhandled `Key.Back` as leaving the focus group, so the first
 * press only dropped focus. A real `KeyEvent` goes through the activity, as on a device.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34, 36], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnBackKeyTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var system = 0

    /** A focused field blinks its caret: a frame left pending stalls the frames of a later test class. */
    private var shown by mutableStateOf(true)

    @After fun leave() {
        shown = false
        compose.mainClock.advanceTimeBy(100)
        compose.waitForIdle()
    }

    private fun settle() {
        repeat(5) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun show(content: @Composable () -> Unit) {
        compose.runOnUiThread {
            compose.activity.onBackPressedDispatcher.addCallback(object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() { system++ }
            })
        }
        compose.setContent { if (shown) KilnScreenHost { content() } }
        settle()
    }

    private fun key(action: Int, code: Int, down: Long, repeat: Int = 0, flags: Int = 0) {
        compose.runOnUiThread {
            compose.activity.dispatchKeyEvent(KeyEvent(down, SystemClock.uptimeMillis(), action, code, repeat, 0, -1, 0, flags))
        }
    }

    private fun press(code: Int = KeyEvent.KEYCODE_BACK) {
        val down = SystemClock.uptimeMillis()
        key(KeyEvent.ACTION_DOWN, code, down)
        key(KeyEvent.ACTION_UP, code, down)
        settle()
    }

    private fun focus(tag: String) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
        compose.onNodeWithTag(tag).assert(isFocused())
    }

    @Composable
    private fun Button(id: String) {
        Box(Modifier.testTag(id).kilnButton(id = id).size(40.dp))
    }

    /** The modifiers which the compiler gives a `<dialog>`, around a `FocusGroup` of its panel. */
    @Composable
    private fun Modal(content: @Composable () -> Unit) {
        // As with a remote: in touch mode the `clickable` takes no focus and there is nothing to leave to.
        val input = LocalInputModeManager.current
        SideEffect { input.requestInputMode(InputMode.Keyboard) }
        Box(Modifier.kilnFocusGroup().clickable(remember { MutableInteractionSource() }, null) {}) {
            Box(Modifier.kilnFocusGroup()) { content() }
        }
    }

    private var open by mutableStateOf(0)

    /** Two layers of dialogs, each with a button in a focus group, closed by handlers. */
    @Composable
    private fun Layers() {
        Box(Modifier.kilnFocusGroup()) { Button("open") }
        if (open > 0) {
            kilnUi_useBackHandler({ if (open == 1) { open = 0; true } else false }, 1.0)
            Modal { Button("first") }
        }
        if (open > 1) {
            kilnUi_useBackHandler({ open = 1; true }, 2.0)
            Modal { Button("second") }
        }
    }

    @Test fun oneBackClosesOneLayer() {
        show { Layers() }
        open = 2
        settle()
        focus("second")
        press()
        assertEquals(1, open)
        focus("first")
        press()
        assertEquals(0, open)
        assertEquals(0, system)
    }

    @Test fun backWithFocusInAGroupGoesToTheSystem() {
        show { Modal { Button("a") } }
        focus("a")
        press()
        assertEquals(1, system)
    }

    @Test fun atTheRootOfRoutesBackWhichNobodyTakesGoesToTheSystem() {
        val router = KilnRouter(listOf(RouteSpec("/", null, emptyList(), emptyMap(), history = true)), Destination("/"))
        show { KilnNavDisplay(router) { Box(Modifier.kilnFocusGroup()) { Button("a") } } }
        focus("a")
        press()
        assertEquals(1, system)
    }

    @Test fun atTheRootOfRoutesAHostWhichExitsKeepsBack() {
        var exits = 0
        val router = KilnRouter(listOf(RouteSpec("/", null, emptyList(), emptyMap(), history = true)), Destination("/"), onExit = { exits++; true })
        show { KilnNavDisplay(router) { Box(Modifier.kilnFocusGroup()) { Button("a") } } }
        focus("a")
        press()
        assertEquals(1, exits)
        assertEquals(0, system)
    }

    @Test fun aHandlerWhichReturnsFalseLeavesBackToTheSystem() {
        var asked = 0
        show {
            kilnUi_useBackHandler({ asked++; false }, 0.0)
            Box(Modifier.kilnFocusGroup()) { Button("a") }
        }
        focus("a")
        press()
        assertEquals(1, asked)
        assertEquals(1, system)
    }

    @Test fun aHeldKeyClosesOneLayer() {
        show { Layers() }
        open = 2
        settle()
        focus("second")
        val down = SystemClock.uptimeMillis()
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, down)
        repeat(3) { key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, down, it + 1, if (it == 0) KeyEvent.FLAG_LONG_PRESS else 0) }
        settle()
        assertEquals(2, open)
        key(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_BACK, down)
        settle()
        assertEquals(1, open)
    }

    /** A long press opened this layer: what is left of that press must not close it. */
    @Test fun theRestOfAPressBegunElsewhereDoesNothing() {
        show { Layers() }
        open = 1
        settle()
        focus("first")
        val down = SystemClock.uptimeMillis()
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, down, repeat = 1)
        key(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_BACK, down)
        settle()
        assertEquals(1, open)
        assertEquals(0, system)
    }

    @Test fun aCanceledKeyDoesNothing() {
        show { Layers() }
        open = 1
        settle()
        focus("first")
        val down = SystemClock.uptimeMillis()
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, down)
        key(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_BACK, down, flags = KeyEvent.FLAG_CANCELED)
        settle()
        assertEquals(1, open)
        assertEquals(0, system)
    }

    @Test fun escapeIsBack() {
        show { Layers() }
        open = 1
        settle()
        focus("first")
        press(KeyEvent.KEYCODE_ESCAPE)
        assertEquals(0, open)
    }

    @Test fun backFromAFieldGoesOn() {
        var closed = 0
        show {
            kilnUi_useBackHandler({ closed++; true }, 0.0)
            Box(Modifier.kilnFocusGroup()) { KilnInput(id = "field", value = "a", onInput = {}) }
        }
        compose.onNode(hasSetTextAction()).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
        press()
        assertEquals(1, closed)
    }
}
