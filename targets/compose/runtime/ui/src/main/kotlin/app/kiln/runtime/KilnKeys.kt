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
import java.util.WeakHashMap

class KilnKeyEvent internal constructor(val key: String, val repeat: Boolean) {
    internal var prevented = false
        private set
    fun preventDefault() { prevented = true }
}

private val LocalKeyDialog = compositionLocalOf<Any?> { null }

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
private class KeyBindings private constructor(private val window: Window, private val next: Window.Callback) :
    Window.Callback by next {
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

    fun connect() {
        if (window.callback !== this) window.callback = this
    }

    fun disconnect() {
        if (hooks.isNotEmpty() || buttons > 0 || taken.isNotEmpty()) return
        if (window.callback === this) window.callback = next
        if (dialogs.isEmpty()) windows.remove(window)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        if (!hasFocus) {
            taken.clear()
            disconnect()
        }
        next.onWindowFocusChanged(hasFocus)
    }

    override fun dispatchKeyEvent(native: KeyEvent): Boolean {
        val down = native.action == KeyEvent.ACTION_DOWN
        if (!down && native.action != KeyEvent.ACTION_UP) return next.dispatchKeyEvent(native)
        val repeat = down && native.repeatCount > 0
        val physical = native.deviceId to native.keyCode
        val owned = (!down || repeat) && taken.containsKey(physical)
        val owner = taken[physical].takeIf { owned }
        if (!repeat) taken.remove(physical)
        val row = kilnAndroidKeys[native.keyCode]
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
                if (hook.host.controller.editing &&
                    (row?.second == "editor" || printed != null ||
                        row?.second != "media" && (native.isCtrlPressed || native.isAltPressed || native.isMetaPressed))) continue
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
            focus.ownHold?.invoke()
            focus.resetKeyboardActivation()
        }
    }

    companion object {
        private val windows = WeakHashMap<Window, KeyBindings>()
        fun current(window: Window) = windows[window]
        fun forWindow(window: Window): KeyBindings = windows.getOrPut(window) {
            KeyBindings(window, window.callback)
        }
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
    ungrouped: Boolean,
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
        if (owner?.focused !== button) return
        owner.focused = null
        if (ungrouped) host?.controller?.unmanagedKeyButton = false
    }
    DisposableEffect(window, button, ungrouped) {
        val current = KeyBindings.forWindow(window)
        current.buttons++
        current.connect()
        if (focus[0]) {
            current.focused = button
            if (ungrouped) host?.controller?.unmanagedKeyButton = true
        }
        onDispose {
            clear(current)
            current.buttons--
            current.disconnect()
        }
    }
    return onFocusChanged {
        focus[0] = it.isFocused
        val owner = KeyBindings.current(window) ?: return@onFocusChanged
        if (it.isFocused) {
            owner.focused = button
            if (ungrouped) host?.controller?.unmanagedKeyButton = true
        } else clear(owner)
    }
}
