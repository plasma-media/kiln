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
import org.junit.Assert.assertSame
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
