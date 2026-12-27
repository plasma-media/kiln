package app.kiln.runtime

import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Window
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** KILN-58: another library wraps the `Window.Callback` of a screen with key handlers. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnKeyWindowTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var first by mutableStateOf(false)
    private var second by mutableStateOf(false)
    private val seen = mutableListOf<String>()

    private class Wrapper(private val first: Window.Callback) : Window.Callback by first {
        /** What keys go on to; a library may rearrange its chain. */
        var inner = first
        var keys = 0
        var touches = 0
        override fun dispatchKeyEvent(event: KeyEvent): Boolean { keys++; return inner.dispatchKeyEvent(event) }
        override fun dispatchTouchEvent(event: MotionEvent): Boolean { touches++; return inner.dispatchTouchEvent(event) }
    }

    private fun show() = compose.setContent {
        KilnScreenHost {
            if (first) kilnUi_useKeyHandler({ seen += "first"; false })
            if (second) kilnUi_useKeyHandler({ seen += "second"; false })
        }
    }

    private fun register(one: Boolean, two: Boolean) {
        compose.runOnUiThread { first = one; second = two }
        compose.waitForIdle()
    }

    private val window get() = compose.activity.window

    private fun wrap(): Wrapper = compose.runOnUiThread { Wrapper(window.callback).also { window.callback = it } }

    /** A key and a touch, as the framework delivers them: what [wrapper] and the handlers saw of them. */
    private fun send(wrapper: Wrapper?): String = compose.runOnUiThread {
        seen.clear()
        wrapper?.let { it.keys = 0; it.touches = 0 }
        val now = SystemClock.uptimeMillis()
        window.callback.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY, 0))
        val touch = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, 1f, 1f, 0)
        window.callback.dispatchTouchEvent(touch)
        touch.recycle()
        "keys=${wrapper?.keys} touches=${wrapper?.touches} ${seen.sorted()}"
    }

    @Test fun aWrapperStaysBetweenRegistrations() {
        show()
        register(one = true, two = false)
        val other = wrap()
        register(one = true, two = true)
        assertSame(other, window.callback)
        assertEquals("keys=1 touches=1 [first, second]", send(other))
        // Removed from the middle: transparent.
        register(one = false, two = false)
        assertSame(other, window.callback)
        assertEquals("keys=1 touches=1 []", send(other))
        register(one = true, two = false)
        assertSame(other, window.callback)
        assertEquals("keys=1 touches=1 [first]", send(other))
    }

    @Test fun theOuterLinkLeavesAndComesBack() {
        show()
        val own = compose.runOnUiThread { window.callback }
        register(one = true, two = false)
        register(one = false, two = false)
        assertSame(own, window.callback)
        register(one = false, two = true)
        assertEquals("keys=null touches=null [second]", send(null))
    }

    @Test fun aChainPutBackWithoutUsIsWrappedAgain() {
        show()
        val own = compose.runOnUiThread { window.callback }
        register(one = true, two = false)
        compose.runOnUiThread { window.callback = own }
        register(one = true, two = true)
        assertEquals("keys=null touches=null [first, second]", send(null))
        // And the activity itself, under whatever was there.
        compose.runOnUiThread { window.callback = compose.activity }
        register(one = false, two = true)
        register(one = true, two = true)
        assertEquals("keys=null touches=null [first, second]", send(null))
    }

    /** A library which was there before us, and leaves by putting the activity back. */
    @Test fun theActivityPutBackIsWrappedAgain() {
        show()
        wrap()
        register(one = true, two = false)
        compose.runOnUiThread { window.callback = compose.activity }
        register(one = true, two = true)
        assertEquals("keys=null touches=null [first, second]", send(null))
    }

    /** KILN-64. The hook here takes all it is given; `true` from the window is a key taken by Kiln. */
    private fun taking() {
        compose.setContent {
            KilnScreenHost {
                if (first) kilnUi_useKeyHandler({ seen += it.key + if (it.repeat) " repeat" else ""; true })
            }
        }
        register(one = true, two = false)
    }

    private fun sendKey(action: Int, code: Int = KeyEvent.KEYCODE_5, meta: Int = 0, repeat: Int = 0): String =
        compose.runOnUiThread {
            seen.clear()
            val now = SystemClock.uptimeMillis()
            val taken = window.callback.dispatchKeyEvent(KeyEvent(now, now, action, code, repeat, meta))
            seen.joinToString() + if (taken) " taken" else ""
        }

    private fun down(code: Int = KeyEvent.KEYCODE_5, meta: Int = 0, repeat: Int = 0) =
        sendKey(KeyEvent.ACTION_DOWN, code, meta, repeat)
    private fun up(code: Int = KeyEvent.KEYCODE_5, meta: Int = 0) = sendKey(KeyEvent.ACTION_UP, code, meta)

    private val ctrl = KeyEvent.META_CTRL_ON or KeyEvent.META_CTRL_LEFT_ON
    private val leftAlt = KeyEvent.META_ALT_ON or KeyEvent.META_ALT_LEFT_ON
    private val meta = KeyEvent.META_META_ON or KeyEvent.META_META_LEFT_ON

    @Test fun aCombinationIsNotDeliveredNorTaken() {
        taking()
        for (held in listOf(ctrl, leftAlt, meta, ctrl or leftAlt)) {
            assertEquals("", down(meta = held))
            assertEquals("", up(meta = held))
        }
        assertEquals("5 taken", down())
        assertEquals(" taken", up())
        assertEquals("MediaPlay taken", down(KeyEvent.KEYCODE_MEDIA_PLAY, ctrl))
        assertEquals(" taken", up(KeyEvent.KEYCODE_MEDIA_PLAY, ctrl))
    }

    /** Robolectric's layout types nothing with the right Alt, so the condition is checked by itself. */
    @Test fun altGrTypesACharacter() {
        val right = KeyEvent.META_ALT_ON or KeyEvent.META_ALT_RIGHT_ON
        val at = '@'.code
        val q = 'q'.code
        assertTrue(kilnAltGr(right, at, q))
        assertTrue(kilnAltGr(right or KeyEvent.META_SHIFT_ON, at, q))
        // The same character, or none: a plain Alt.
        assertFalse(kilnAltGr(right, q, q))
        assertFalse(kilnAltGr(right, 0, q))
        assertFalse(kilnAltGr(right, 'ç'.code, 'c'.code))
        assertFalse(kilnAltGr(leftAlt, at, q))
        assertFalse(kilnAltGr(right or leftAlt, at, q))
        assertFalse(kilnAltGr(right or ctrl, at, q))
        assertFalse(kilnAltGr(right or meta, at, q))
    }

    @Test fun theFirstDownDecidesForTheWholePress() {
        taking()
        assertEquals("5 taken", down())
        assertEquals("5 repeat taken", down(meta = ctrl, repeat = 1))
        assertEquals(" taken", up(meta = ctrl))
        assertEquals("", down(meta = ctrl))
        assertEquals("", down(repeat = 1))
        assertEquals("", up())
        assertEquals("5 taken", down())
        assertEquals(" taken", up())
    }

    @Test fun aHeldCombinationOutlivesTheHandlers() {
        taking()
        down(meta = ctrl)
        register(one = false, two = false)
        register(one = true, two = false)
        assertEquals("", down(repeat = 1))
        assertEquals("", up())
        register(one = false, two = false)
        // Nothing is held: the window has its own callback again.
        assertSame(compose.activity, window.callback)
    }

    @Test fun aLostReleaseIsForgottenWithTheWindowFocus() {
        taking()
        down(meta = ctrl)
        compose.runOnUiThread {
            window.callback.onWindowFocusChanged(false)
            window.callback.onWindowFocusChanged(true)
        }
        assertEquals("5 repeat taken", down(repeat = 1))
    }

    @Test fun twoLinksInOneChainDeliverOnce() {
        show()
        val before = wrap()
        register(one = true, two = false)
        val outer = compose.runOnUiThread { window.callback }
        compose.runOnUiThread { window.callback = compose.activity }
        register(one = true, two = true)
        // The library which was under the first link now passes keys to the second one.
        compose.runOnUiThread {
            before.inner = window.callback
            window.callback = outer
        }
        assertEquals("keys=1 touches=1 [first, second]", send(before))
    }
}
