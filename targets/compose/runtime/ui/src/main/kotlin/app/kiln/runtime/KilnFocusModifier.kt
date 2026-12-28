package app.kiln.runtime

import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.structuralEqualityPolicy
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.isPrimaryPressed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalWindowInfo

fun Modifier.kilnFocusGroup(): Modifier = focusRestorer().focusGroup()

/** A spatial group finds the next target by where targets are; other groups go by their order. */
internal fun Modifier.kilnFocusPlace(host: KilnUiFocus, id: String): Modifier {
    val zone = host.targets[id]?.zone
    if (host.controller.groups[zone]?.kind != FocusKind.Spatial) return this
    return onGloballyPositioned { coordinates ->
        // Not `boundsInRoot()`: it is cut by the ancestors which scroll or clip, so a hidden target
        // had its centre at (0, 0). The web measures with `getBoundingClientRect`, which is not cut.
        val center = coordinates.findRootCoordinates().localBoundingBoxOf(coordinates, clipBounds = false).center
        host.change(id) { it.copy(centerX = center.x.toDouble(), centerY = center.y.toDouble()) }
    }
}

/** What a single-line editor needs itself: the caret, typing a space and submitting. */
private val editorKeys = setOf(Key.DirectionLeft, Key.DirectionRight, Key.Enter, Key.NumPadEnter, Key.Spacebar, Key.DirectionCenter)

/**
 * A text field: it takes focus by itself, so it only tells the controller about it. [id] is its target
 * in a group, or null for a field outside every group.
 */
@Composable
internal fun Modifier.kilnFocusEditor(focus: KilnFocus, id: String?): Modifier {
    val requester = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    DisposableEffect(focus) { onDispose { if (focused) focus.editing = false } }
    if (id != null) {
        DisposableEffect(focus, id) {
            val unmount = focus.mount(id) { runCatching { requester.requestFocus() } }
            // The field was focused before it became a target: no event follows (see `kilnButton`).
            if (focused) focus.confirm(id)
            onDispose(unmount)
        }
    }
    return onFocusChanged { state ->
        if (state.hasFocus != focused) {
            focused = state.hasFocus
            focus.editing = focused
        }
        if (id != null) {
            if (state.hasFocus) focus.confirm(id) else if (focus.focus == id) focus.confirm(null)
        }
    }.focusRequester(requester)
}

fun Modifier.kilnFocusKeys(
    focus: KilnFocus,
    back: () -> Boolean = { focus.back() },
    ownsKey: (KeyEvent) -> Boolean = { false },
    longOk: (String) -> Boolean = { false },
): Modifier = onPreviewKeyEvent { event ->
    if (ownsKey(event) || focus.editing && event.key in editorKeys) return@onPreviewKeyEvent false
    val down = event.type == KeyEventType.KeyDown
    val repeat = event.nativeKeyEvent.repeatCount > 0
    val direction = when (event.key) {
        Key.DirectionLeft -> FocusDirection.Left
        Key.DirectionRight -> FocusDirection.Right
        Key.DirectionUp -> FocusDirection.Up
        Key.DirectionDown -> FocusDirection.Down
        else -> null
    }
    if (down && (direction != null || event.key == Key.Back || event.key == Key.Escape || event.key == Key.Tab)) {
        focus.ownPress?.invoke()
    }
    when {
        direction != null -> {
            if (down) focus.arrow(direction, repeat) else focus.arrowUp(direction)
            true
        }
        event.key == Key.DirectionCenter || event.key == Key.Enter || event.key == Key.Spacebar -> {
            if (focus.ownPress != null) {
                // A press which began on a target of a group ends here without delivery.
                if (!down) focus.resetKeyboardActivation()
                return@onPreviewKeyEvent false
            }
            if ((repeat || !down) && event.kilnHeldLong()) focus.hold()
            if (down) focus.okDown(repeat, focus.focus?.let(longOk) == true) else focus.okUp()
            true
        }
        event.key == Key.Back || event.key == Key.Escape -> {
            // Whoever takes Back, it ends a hold.
            if (down) focus.dropHold()
            down && back()
        }
        event.key == Key.Tab -> {
            if (down) focus.changeModality(FocusModality.Dpad)
            false
        }
        else -> false
    }
}

@Composable
fun Modifier.kilnFocusHost(
    focus: KilnFocus,
    back: () -> Boolean = { focus.back() },
    ownsKey: (KeyEvent) -> Boolean = { false },
    longOk: (String) -> Boolean = { false },
): Modifier {
    val windowFocused = LocalWindowInfo.current.isWindowFocused
    LaunchedEffect(focus, windowFocused) {
        if (!windowFocused) focus.resetInput()
    }
    return kilnFocusKeys(focus, back, ownsKey, longOk).kilnSystemBack()
}

/**
 * A `Key.Back` or `Key.Escape` which nothing inside took is one press of Back for the handlers and
 * the system. Left alone, Compose takes it as leaving the focus group: the first press only dropped
 * the focus and the second reached `useBackHandler`.
 */
@Composable
private fun Modifier.kilnSystemBack(): Modifier {
    val dispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher ?: return this
    // Whether this press went down here: a release left over from another window is not one.
    val pressed = remember { booleanArrayOf(false) }
    return onKeyEvent { event ->
        if (event.key != Key.Back && event.key != Key.Escape) return@onKeyEvent false
        if (event.type == KeyEventType.KeyDown) {
            if (event.nativeKeyEvent.repeatCount == 0) pressed[0] = true
        } else {
            val whole = pressed[0] && !event.nativeKeyEvent.isCanceled
            pressed[0] = false
            if (whole) dispatcher.onBackPressed()
        }
        true
    }
}

@Composable
fun Modifier.kilnFocusTarget(focus: KilnFocus, id: String): Modifier =
    kilnFocusTarget(focus, id, remember(focus, id) { FocusRequester() })

@Composable
internal fun Modifier.kilnFocusTarget(focus: KilnFocus, id: String, requester: FocusRequester): Modifier {
    DisposableEffect(focus, id, requester) {
        val unmount = focus.mount(id) {
            if (focus.restoring) kilnInstantly { runCatching { requester.requestFocus() } }
            else runCatching { requester.requestFocus() }
        }
        onDispose(unmount)
    }
    if (focus.autoPlace) {
        val request = remember(focus, id) {
            derivedStateOf(structuralEqualityPolicy()) { focus.pending?.takeIf { it.target == id } }
        }.value
        if (request != null) {
            LaunchedEffect(focus, requester, request) {
                repeat(10) {
                    if (focus.pending != request) return@LaunchedEffect
                    withFrameNanos { }
                    focus.placed(request)
                }
            }
        }
    }
    return onFocusChanged { state ->
        if (state.isFocused) focus.confirm(id)
        else if (focus.focus == id) focus.confirm(null)
    }
        .focusRequester(requester)
        .focusProperties { canFocus = focus.usable(id) }
        .focusable()
        .pointerInput(focus, id) {
            awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent()
                    if (event.type == PointerEventType.Exit) focus.pointerMove(null)
                    if (event.changes.any {
                            it.type == PointerType.Mouse &&
                                (event.type == PointerEventType.Enter ||
                                    (event.type == PointerEventType.Move && it.position != it.previousPosition))
                        }
                    ) focus.pointerMove(id)
                }
            }
        }
        .pointerInput(focus, id) {
            awaitEachGesture {
                val down = awaitFirstDown()
                val isPrimaryPointer = currentEvent.changes.firstOrNull()?.id == down.id
                val isPrimaryButton = down.type == PointerType.Touch || currentEvent.buttons.isPrimaryPressed
                if (!isPrimaryPointer || !isPrimaryButton) return@awaitEachGesture
                val source = if (down.type == PointerType.Touch) FocusModality.Touch else FocusModality.Pointer
                focus.press(id, source)
                val up = waitForUpOrCancellation()
                focus.release(id.takeIf { up != null }, source)
            }
        }
}
