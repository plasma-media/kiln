package app.kiln.runtime

import android.view.KeyEvent as AndroidKeyEvent
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.isPrimaryPressed
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal val okKeys = setOf(Key.DirectionCenter, Key.Enter, Key.NumPadEnter, Key.Spacebar)
private val cancelKeys = setOf(Key.DirectionLeft, Key.DirectionRight, Key.DirectionUp, Key.DirectionDown, Key.Back, Key.Escape, Key.Tab)

/** A repeat or a release which comes after the hold time: there the timer may have had no chance to run. */
internal fun KeyEvent.kilnHeldLong(timeoutMillis: Long = android.view.ViewConfiguration.getLongPressTimeout().toLong()): Boolean =
    nativeKeyEvent.eventTime - nativeKeyEvent.downTime >= timeoutMillis

/**
 * The key whose hold opened a menu from a button outside the focus groups. Its repeats and its release
 * must not press the button of the opened layer which has the focus by then.
 */
internal object KilnMenuKey {
    var held: Key? = null

    fun swallow(event: KeyEvent): Boolean {
        if (event.key != held) return false
        val up = event.type == KeyEventType.KeyUp
        val repeat = event.nativeKeyEvent.repeatCount > 0
        if (up || !repeat) held = null
        return up || repeat
    }
}

/** The menu key, Shift+F10, the right mouse button and the long click of accessibility. */
internal fun Modifier.kilnMenuActions(disabled: Boolean, menu: () -> Unit, cancel: () -> Unit): Modifier {
    if (disabled) return this
    return onPreviewKeyEvent { event ->
        val native = event.nativeKeyEvent
        if (native.keyCode != AndroidKeyEvent.KEYCODE_MENU && !(event.key == Key.F10 && event.isShiftPressed)) {
            return@onPreviewKeyEvent false
        }
        if (event.type == KeyEventType.KeyDown && native.repeatCount == 0) {
            cancel()
            menu()
        }
        true
    }.pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) {
                val event = awaitPointerEvent()
                if (event.type != PointerEventType.Press || !event.buttons.isSecondaryPressed) continue
                if (event.changes.none { it.type == PointerType.Mouse }) continue
                event.changes.forEach { it.consume() }
                menu()
            }
        }
    }.semantics { onLongClick { menu(); true } }
}

/**
 * A button of a focus group: the controller has the press, this measures how long it lasts. OK also
 * gives `:active` for the time of the press, which a long one keeps until the release.
 */
@Composable
internal fun Modifier.kilnGroupHold(focus: KilnFocus, id: String, interaction: MutableInteractionSource): Modifier {
    val press by remember(focus, id) { derivedStateOf { if (focus.active == id && focus.steady) focus.presses else 0 } }
    val timeout = LocalViewConfiguration.current.longPressTimeoutMillis
    LaunchedEffect(focus, press) {
        if (press != 0) {
            delay(timeout)
            focus.hold()
        }
    }
    DisposableEffect(focus, press) {
        val shown = if (press != 0 && focus.pressedBy == FocusModality.Dpad) PressInteraction.Press(Offset.Zero) else null
        shown?.let(interaction::tryEmit)
        onDispose { shown?.let { interaction.tryEmit(PressInteraction.Release(it)) } }
    }
    // A finger which moves is not holding; the tap itself stays as of any button.
    return pointerInput(focus, id) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            while (true) {
                val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                if (!change.pressed) break
                if ((change.position - down.position).getDistance() > viewConfiguration.touchSlop) focus.moved()
            }
        }
    }
}

private class Press {
    var job: Job? = null
    var shown: PressInteraction.Press? = null
    var key: Key? = null
    var menuGiven = false
}

/**
 * Every button outside the focus groups: while it has the focus, the host of the screen leaves OK to
 * it; [end] drops a press which it has in progress.
 */
@Composable
internal fun Modifier.kilnOwnPress(focus: KilnFocus?, end: () -> Unit): Modifier {
    val latest by rememberUpdatedState(end)
    val own = remember { { latest() } }
    val focused = remember { BooleanArray(1) }
    DisposableEffect(focus) { onDispose { if (focus?.ownPress === own) focus.ownPress = null } }
    return onFocusChanged { state ->
        if (state.isFocused == focused[0]) return@onFocusChanged
        focused[0] = state.isFocused
        if (state.isFocused) {
            focus?.ownPress = own
        } else {
            latest()
            if (focus?.ownPress === own) focus.ownPress = null
        }
    }
}

/** A button outside the focus groups with a menu, which has no controller: the whole press is here. */
@Composable
internal fun Modifier.kilnOwnHold(
    focus: KilnFocus?,
    disabled: Boolean,
    interaction: MutableInteractionSource,
    onClick: () -> Unit,
    menu: () -> Unit,
): Modifier {
    val scope = rememberCoroutineScope()
    val timeout = LocalViewConfiguration.current.longPressTimeoutMillis
    val latestClick by rememberUpdatedState(onClick)
    val latestMenu by rememberUpdatedState(menu)
    val press = remember { Press() }
    fun cancel() {
        press.job?.cancel()
        press.job = null
        press.shown?.let { interaction.tryEmit(PressInteraction.Cancel(it)) }
        press.shown = null
        press.key = null
    }
    fun fire() {
        press.job?.cancel()
        if (press.menuGiven) return
        press.menuGiven = true
        KilnMenuKey.held = press.key
        latestMenu()
    }
    fun start(key: Key?, at: Offset, hold: Boolean) {
        cancel()
        press.key = key
        press.menuGiven = false
        press.shown = PressInteraction.Press(at).also(interaction::tryEmit)
        if (hold) press.job = scope.launch {
            delay(timeout)
            fire()
        }
    }
    /** True when the press was a short one, so that it is a click. */
    fun finish(): Boolean {
        val shown = press.shown ?: return false
        press.job?.cancel()
        press.shown = null
        press.key = null
        interaction.tryEmit(PressInteraction.Release(shown))
        return !press.menuGiven
    }
    val windowFocused = LocalWindowInfo.current.isWindowFocused
    DisposableEffect(windowFocused, disabled) { onDispose(::cancel) }
    return kilnOwnPress(focus) { if (press.key != null) cancel() }.onPreviewKeyEvent { event ->
        if (event.key in cancelKeys && event.type == KeyEventType.KeyDown) cancel()
        if (event.key !in okKeys || disabled) return@onPreviewKeyEvent false
        val mine = press.shown != null && press.key == event.key
        if (event.type == KeyEventType.KeyDown) {
            if (event.nativeKeyEvent.repeatCount == 0) start(event.key, Offset.Zero, true)
            else if (mine && event.kilnHeldLong(timeout)) fire()
        } else if (mine) {
            if (event.kilnHeldLong(timeout)) fire()
            // The release reaches this button after its own menu: nothing is left to swallow.
            KilnMenuKey.held = null
            if (finish()) latestClick()
        }
        true
    }.focusable(enabled = !disabled, interactionSource = interaction)
        .pointerInput(disabled) {
            if (disabled) return@pointerInput
            awaitEachGesture {
                val down = awaitFirstDown()
                val touch = down.type != PointerType.Mouse
                if (!touch && !currentEvent.buttons.isPrimaryPressed) return@awaitEachGesture
                start(null, down.position, touch)
                while (true) {
                    val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                    if (change.changedToUp()) {
                        change.consume()
                        if (finish()) latestClick()
                        break
                    }
                    val out = change.position.x < 0 || change.position.y < 0 ||
                        change.position.x > size.width || change.position.y > size.height
                    if ((change.position - down.position).getDistance() > viewConfiguration.touchSlop) press.job?.cancel()
                    // A scroll takes the finger after the children have seen the move.
                    val taken = awaitPointerEvent(PointerEventPass.Final).changes.any { it.id == down.id && it.isConsumed }
                    if (out || change.isConsumed || taken) break
                }
                cancel()
            }
        }
        .semantics {
            role = Role.Button
            onClick { if (disabled) false else { latestClick(); true } }
        }
}
