package app.kiln.runtime

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.view.KeyEvent
import android.view.Window
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.KeyEvent as ComposeKeyEvent
import androidx.compose.ui.input.key.key
import androidx.compose.ui.platform.LocalView
import java.lang.ref.WeakReference
import java.util.WeakHashMap

class KilnKeyEvent internal constructor(val key: String, val repeat: Boolean) {
    internal var prevented = false
        private set
    fun preventDefault() { prevented = true }
}

private val LocalKeyDialog = compositionLocalOf<Any?> { null }

/** A combination with Ctrl, Alt or Meta belongs to the system. Media keys, and characters typed by AltGr, do not. */
private fun KeyEvent.isShortcut(kind: String?): Boolean =
    kind != "media" && (isCtrlPressed || isAltPressed || isMetaPressed) &&
        !kilnAltGr(metaState, unicodeChar, getUnicodeChar(metaState and KeyEvent.META_ALT_MASK.inv()))

/** AltGr: the right Alt alone, with which the key prints another character ([typed]) than without it ([base]). */
internal fun kilnAltGr(meta: Int, typed: Int, base: Int): Boolean =
    meta and (KeyEvent.META_CTRL_ON or KeyEvent.META_META_ON or KeyEvent.META_ALT_LEFT_ON) == 0 &&
        meta and KeyEvent.META_ALT_RIGHT_ON != 0 && typed in 33..126 && typed != base

@Composable
private fun keyWindow(): Window? {
    var context: Context = LocalView.current.context
    while (context is ContextWrapper) {
        if (context is Activity) return context.window
        context = context.baseContext
    }
    return null
}

/** Installed only while there is a key binding (or a press whose release still belongs to it).
 * The window sees media keys and keys with no Compose focus target, before Compose preview and IME.
 */
private class KeyBindings private constructor(private val window: Window) {
    /**
     * Our link in the chain of `Window.Callback`. Another library may wrap it, and then it stays where
     * it is: with nothing registered it passes everything on. Should a chain hold two of our links, the
     * outer one delivers and the inner one passes the key on.
     */
    private class Link(val bindings: KeyBindings, val next: Window.Callback) : Window.Callback by next {
        override fun onWindowFocusChanged(hasFocus: Boolean) {
            if (!hasFocus) {
                bindings.taken.clear()
                bindings.presses.clear()
                bindings.disconnect()
            }
            next.onWindowFocusChanged(hasFocus)
        }

        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            if (bindings.delivering) return next.dispatchKeyEvent(event)
            bindings.delivering = true
            return try { bindings.dispatch(event, next) } finally { bindings.delivering = false }
        }
    }

    private var link: Link? = null
    private var delivering = false

    class Hook(
        val host: KilnUiFocus,
        val dialog: Any?,
        val live: () -> Boolean,
        val depth: Int,
        val handler: (KilnKeyEvent) -> Boolean,
    )
    class Button(
        val host: KilnUiFocus?,
        val dialog: Any?,
        val handler: (Boolean, KilnKeyEvent) -> Unit,
    )
    val hooks = mutableListOf<Hook>()
    val dialogs = mutableListOf<Any>()
    var buttons = 0
    var focused: Button? = null
    private val taken = mutableMapOf<Pair<Int, Int>, Hook?>()
    /** Presses which are down: true for one which began as a combination. */
    private val presses = mutableMapOf<Pair<Int, Int>, Boolean>()

    fun connect() {
        val current = window.callback
        // Anything but what was under our link, or the activity itself, has the link inside it.
        link?.let { if (current !== it.next && current !is Activity) return }
        link = Link(this, current).also { window.callback = it }
    }

    fun disconnect() {
        if (hooks.isNotEmpty() || buttons > 0 || taken.isNotEmpty() || presses.containsValue(true)) return
        presses.clear()
        link?.let {
            if (window.callback === it) {
                window.callback = it.next
                link = null
            }
        }
        if (dialogs.isEmpty() && link == null) windows.remove(window)
    }

    private fun dispatch(native: KeyEvent, next: Window.Callback): Boolean {
        val down = native.action == KeyEvent.ACTION_DOWN
        if (!down && native.action != KeyEvent.ACTION_UP) return next.dispatchKeyEvent(native)
        val repeat = down && native.repeatCount > 0
        val physical = native.deviceId to native.keyCode
        val owned = (!down || repeat) && taken.containsKey(physical)
        val owner = taken[physical].takeIf { owned }
        if (!repeat) taken.remove(physical)
        val row = kilnAndroidKeys[native.keyCode]
        // Decided when the key goes down: a modifier pressed or released later changes nothing.
        val shortcut = presses[physical].takeIf { !down || repeat } ?: native.isShortcut(row?.second)
        if (down) presses[physical] = shortcut else presses.remove(physical)
        if (shortcut) {
            disconnect()
            return next.dispatchKeyEvent(native)
        }
        val printed = native.unicodeChar.takeIf { it in 33..126 }?.toChar()?.toString()
        val name = printed?.takeIf { row == null || row.first.length == 1 } ?: row?.first
        if (name == null) {
            disconnect()
            return owned || next.dispatchKeyEvent(native)
        }
        val dialog = dialogs.lastOrNull()
        if (owner != null) {
            if (down && owner in hooks && owner.live() && owner.dialog === dialog) owner.handler(KilnKeyEvent(name, repeat))
            disconnect()
            return true
        }
        // Let the existing hold detector finish a menu press without delivering it to a new layer.
        if (!owned && (!down || repeat) && (name == "Enter" || name == " ") &&
            (KilnMenuKey.held == ComposeKeyEvent(native).key ||
                focused?.host?.controller?.keyboardMenuDelivered == true ||
                hooks.any { it.host.controller.keyboardMenuDelivered })
        ) return next.dispatchKeyEvent(native)
        if (down) {
            for (hook in hooks.asReversed().sortedByDescending { it.depth }) {
                if (!hook.live() || hook.dialog !== dialog) continue
                if (hook.host.controller.editing && (row?.second == "editor" || printed != null)) continue
                if (!hook.handler(KilnKeyEvent(name, repeat))) continue
                taken[physical] = hook
                cancelDefault(hook.host, name)
                return true
            }
        }
        val button = focused?.takeIf { it.dialog === dialog }
        val event = button?.let { KilnKeyEvent(name, repeat).also { event -> button.handler(down, event) } }
        if (event?.prevented == true || owned) {
            if (down && (name == "Enter" || name == " ")) taken[physical] = null
            cancelDefault(button?.host, name)
            disconnect()
            return true
        }
        disconnect()
        return next.dispatchKeyEvent(native)
    }

    private fun cancelDefault(host: KilnUiFocus?, name: String) {
        val focus = host?.controller ?: return
        if (name == "Enter" || name == " ") {
            focus.ownPress?.invoke()
            focus.resetKeyboardActivation()
        }
    }

    companion object {
        // Weak also in the value, which holds its window: the chain and the effects keep it alive.
        private val windows = WeakHashMap<Window, WeakReference<KeyBindings>>()
        fun current(window: Window) = windows[window]?.get()
        fun forWindow(window: Window): KeyBindings =
            current(window) ?: KeyBindings(window).also { windows[window] = WeakReference(it) }
    }
}

@Composable
fun kilnUi_useKeyHandler(handler: (KilnKeyEvent) -> Boolean, depth: Double = 0.0) {
    val window = keyWindow() ?: return
    val host = LocalKilnUiFocus.current ?: return
    val dialog = LocalKeyDialog.current
    val router = LocalKilnRouter.current
    val route = LocalKilnRouteEntry.current ?: router?.current
    val leaving = LocalKilnLeaving.current
    val latest by rememberUpdatedState(handler)
    DisposableEffect(window, host, dialog, router, route, depth, leaving) {
        if (leaving) return@DisposableEffect onDispose {}
        val bindings = KeyBindings.forWindow(window)
        val hook = KeyBindings.Hook(host, dialog, { router == null || router.current.id == route?.id }, depth.toInt()) { latest(it) }
        bindings.hooks.add(hook)
        bindings.connect()
        onDispose {
            bindings.hooks.remove(hook)
            bindings.disconnect()
        }
    }
}

@Composable
fun KilnKeyDialog(content: @Composable () -> Unit) {
    val window = keyWindow()
    val token = remember { Any() }
    val leaving = LocalKilnLeaving.current
    DisposableEffect(window, token, leaving) {
        if (window == null || leaving) return@DisposableEffect onDispose {}
        val bindings = KeyBindings.forWindow(window)
        bindings.dialogs.add(token)
        onDispose {
            bindings.dialogs.remove(token)
            bindings.disconnect()
        }
    }
    CompositionLocalProvider(LocalKeyDialog provides token, content = content)
}

@Composable
internal fun Modifier.kilnKeyButton(
    host: KilnUiFocus?,
    onKeyDown: ((KilnKeyEvent) -> Unit)?,
    onKeyUp: ((KilnKeyEvent) -> Unit)?,
): Modifier {
    val window = keyWindow() ?: return this
    val dialog = LocalKeyDialog.current
    val latestDown by rememberUpdatedState(onKeyDown)
    val latestUp by rememberUpdatedState(onKeyUp)
    val button = remember(host, dialog) {
        KeyBindings.Button(host, dialog) { down, event ->
            (if (down) latestDown else latestUp)?.invoke(event)
        }
    }
    val focus = remember { BooleanArray(1) }
    fun clear(owner: KeyBindings?) {
        if (owner?.focused === button) owner.focused = null
    }
    DisposableEffect(window, button) {
        val current = KeyBindings.forWindow(window)
        current.buttons++
        current.connect()
        if (focus[0]) current.focused = button
        onDispose {
            clear(current)
            current.buttons--
            current.disconnect()
        }
    }
    return onFocusChanged {
        focus[0] = it.isFocused
        val owner = KeyBindings.current(window) ?: return@onFocusChanged
        if (it.isFocused) owner.focused = button else clear(owner)
    }
}
