package app.kiln.runtime

import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The system can put the focus on a button before its `FocusGroup` is registered: Android does so on
 * the first frame of a screen which is not in touch mode. The button then becomes a target of the
 * group while it already holds the focus, and the controller has to learn of it (KILN-71).
 * Here the order is made by hand: `ref.focus()` while there is no group, then the group.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class EarlyFocusTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var grouped by mutableStateOf(false)
    private var shown by mutableStateOf(true)
    private var ref: KilnElementRef? = null
    private var controller: KilnFocus? = null
    private val clicks = mutableListOf<String>()

    /** A focused text field which outlives its test breaks focus tests later in the same process (KILN-33). */
    @After fun leave() {
        shown = false
        compose.mainClock.advanceTimeBy(100)
        compose.waitForIdle()
    }

    private fun content(screen: @Composable () -> Unit) =
        compose.setContent { if (shown) KilnScreenHost(screen) }

    @Composable
    private fun Button(id: String, menu: Boolean = false, keys: Boolean = false, initial: Boolean = false) {
        Box(
            Modifier.kilnButton(
                id = id,
                ref = if (initial) ({ ref = it }) else null,
                onClick = { clicks += id },
                onContextMenu = if (menu) ({ clicks += "menu $id" }) else null,
                onKeyDown = if (keys) ({ clicks += "down $id" }) else null,
                onKeyUp = if (keys) ({ clicks += "up $id" }) else null,
            ).size(100.dp),
        )
    }

    private fun screen(initialFocus: String?, first: String = "one", menu: Boolean = false, keys: Boolean = false) {
        content {
            controller = LocalKilnUiFocus.current!!.controller
            if (grouped) {
                KilnFocusGroupHost(id = "row", targets = listOf("one", "two"), initialFocus = initialFocus)
            }
            Column {
                Button("one", menu, keys, initial = first == "one")
                Button("two", menu, keys, initial = first == "two")
            }
        }
        compose.runOnIdle { ref!!.focus() }
        compose.onNodeWithTag(first).assertIsFocused()
        compose.runOnIdle { grouped = true }
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
    }

    private fun send(action: Int, code: Int, repeat: Int = 0) {
        compose.runOnUiThread {
            compose.activity.window.callback.dispatchKeyEvent(KeyEvent(0L, 0L, action, code, repeat))
        }
        compose.waitForIdle()
    }

    private fun press(code: Int = KeyEvent.KEYCODE_DPAD_CENTER) {
        send(KeyEvent.ACTION_DOWN, code)
        send(KeyEvent.ACTION_UP, code)
    }

    @Test
    fun theButtonWithTheInitialFocusAnswersTheFirstPress() {
        screen(initialFocus = "one")
        compose.onNodeWithTag("one").assertIsFocused()
        assertEquals("one", controller!!.focus)
        press()
        press(KeyEvent.KEYCODE_ENTER)
        assertEquals(listOf("one", "one"), clicks)
    }

    @Test
    fun aGroupWithoutInitialFocusLearnsOfTheFocusToo() {
        screen(initialFocus = null, first = "two")
        assertEquals("two", controller!!.focus)
        press()
        assertEquals(listOf("two"), clicks)
    }

    @Test
    fun theInitialFocusStillGoesToItsOwnTarget() {
        screen(initialFocus = "two")
        compose.onNodeWithTag("two").assertIsFocused()
        press()
        assertEquals(listOf("two"), clicks)
    }

    @Test
    fun holdingOkGivesTheContextMenuAtOnce() {
        screen(initialFocus = "one", menu = true)
        send(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        send(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER, repeat = 1)
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
        send(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_CENTER)
        assertEquals(listOf("menu one"), clicks)
    }

    @Test
    fun keyHandlersAndClickSeeTheFirstPress() {
        screen(initialFocus = "one", keys = true)
        press()
        assertEquals(listOf("down one", "up one", "one"), clicks)
    }

    @Test
    fun aPressBeforeTheGroupIsNotAClickAfterIt() {
        content {
            if (grouped) KilnFocusGroupHost(id = "row", targets = listOf("one", "two"), initialFocus = "one")
            Column {
                Button("one", initial = true)
                Button("two")
            }
        }
        compose.runOnIdle { ref!!.focus() }
        send(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        compose.runOnIdle { grouped = true }
        compose.waitForIdle()
        send(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_CENTER)
        assertEquals(emptyList<String>(), clicks)
    }

    @Test
    fun anInputWithTheFocusIsKnownToItsGroup() {
        content {
            controller = LocalKilnUiFocus.current!!.controller
            if (grouped) KilnFocusGroupHost(id = "row", targets = listOf("field"), initialFocus = "field")
            KilnInput(id = "field", ref = { ref = it }, value = "", onInput = {}, modifier = Modifier.size(200.dp, 40.dp))
        }
        compose.runOnIdle { ref!!.focus() }
        compose.runOnIdle { grouped = true }
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()
        assertEquals("field", controller!!.focus)
    }

    @Test
    fun anInputWithoutTheFocusIsNotReported() {
        content {
            controller = LocalKilnUiFocus.current!!.controller
            if (grouped) KilnFocusGroupHost(id = "row", targets = listOf("field"))
            KilnInput(id = "field", value = "", onInput = {}, modifier = Modifier.size(200.dp, 40.dp))
        }
        compose.runOnIdle { grouped = true }
        compose.waitForIdle()
        assertEquals(null, controller!!.focus)
    }
}
