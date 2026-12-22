package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue

/**
 * Error sink for `<Errored>` boundaries in Compose.
 * Child effects, handlers, or queries can report errors to the nearest boundary.
 */
class KilnErrorBoundaryState internal constructor() {
    var caughtError by mutableStateOf<String?>(null)
        internal set
    var resetEpoch by mutableIntStateOf(0)
        internal set

    fun report(message: String) {
        caughtError = message
    }

    fun reset() {
        caughtError = null
        resetEpoch++
    }
}

val LocalKilnErrorBoundary = compositionLocalOf<KilnErrorBoundaryState?> { null }
internal val activeErrorBoundary = ThreadLocal<KilnErrorBoundaryState?>()
internal val activeLeaving = ThreadLocal.withInitial { false }

@Composable
fun kilnIsLeaving(): Boolean = activeLeaving.get() == true || LocalKilnLeaving.current

/**
 * `<Loading>` boundary per architecture §6:
 * - When `whenLoading` is true and `keepPrevious` is true and content has previously loaded,
 *   retains the previous rendered subtree instead of replacing with `fallback`.
 * - When `whenLoading` is true on initial load (or `keepPrevious == false`), renders `fallback`.
 * - Releases retained state when the owner leaves composition.
 */
@Composable
fun kilnUiLoading(
    whenLoading: Boolean,
    keepPrevious: Boolean = true,
    fallback: @Composable () -> List<LayoutNode>,
    content: @Composable () -> List<LayoutNode>,
): List<LayoutNode> {
    var hasLoaded by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose {
            hasLoaded = false
        }
    }

    val showContent = !whenLoading || (keepPrevious && hasLoaded)
    return if (showContent) {
        val nodes = content()
        if (!whenLoading) hasLoaded = true
        nodes
    } else {
        fallback()
    }
}

/**
 * `<Errored>` boundary per architecture §6:
 * - Displays `fallback(error, reset)` when either an explicit `error` prop is non-null
 *   or a child reports an error to `LocalKilnErrorBoundary`.
 * - `reset()` clears the error, remounts the child subtree via `key(resetEpoch)`,
 *   and invokes `onReset`.
 * - Cancels/clears boundary state when owner leaves composition.
 */
@Composable
fun kilnUiErrored(
    error: String? = null,
    onReset: (() -> Unit)? = null,
    fallback: @Composable (String, () -> Unit) -> List<LayoutNode>,
    content: @Composable () -> List<LayoutNode>,
): List<LayoutNode> {
    val boundary = remember { KilnErrorBoundaryState() }
    var dismissedPropError by remember { mutableStateOf<String?>(null) }

    // If prop error clears or changes to a different error, allow it to surface again.
    if (error != dismissedPropError && error == null) {
        dismissedPropError = null
    }

    DisposableEffect(boundary) {
        onDispose {
            boundary.caughtError = null
        }
    }

    val effectiveError = boundary.caughtError ?: error?.takeIf { it != dismissedPropError }
    return if (effectiveError != null) {
        val reset: () -> Unit = {
            if (error != null) dismissedPropError = error
            boundary.reset()
            onReset?.invoke()
        }
        fallback(effectiveError, reset)
    } else {
        val prev = activeErrorBoundary.get()
        activeErrorBoundary.set(boundary)
        val nodes = key(boundary.resetEpoch) { content() }
        activeErrorBoundary.set(prev)
        nodes
    }
}

/**
 * Animated exit presence for `<Show>` when the screen's stylesheet defines `:leaving` rules.
 * Keeps the leaving subtree mounted in the draw tree with `LocalKilnLeaving = true`
 * (excluded from focus and pointer input) until its finite exit duration completes,
 * or disposes immediately under reduced motion / owner unmount.
 */
@Composable
fun kilnUiShowPresence(
    visible: Boolean,
    rules: List<KilnUiRule>,
    fallback: @Composable () -> List<LayoutNode>,
    content: @Composable () -> List<LayoutNode>,
): List<LayoutNode> {
    val reduced = !android.animation.ValueAnimator.areAnimatorsEnabled()
    val maxExitMs = remember(rules) {
        rules.filter { it.state == "leaving" || it.state == "base" }
            .fold(mutableMapOf<String, String>()) { acc, rule -> acc.apply { putAll(rule.values) } }
            .let(::exitDurationMs)
    }
    var keepLeaving by remember { mutableStateOf(false) }
    var wasVisible by remember { mutableStateOf(visible) }

    if (visible) {
        wasVisible = true
        keepLeaving = false
    } else if (wasVisible && !reduced && maxExitMs > 0.0) {
        wasVisible = false
        keepLeaving = true
    } else if (wasVisible) {
        wasVisible = false
        keepLeaving = false
    }

    androidx.compose.runtime.LaunchedEffect(keepLeaving, maxExitMs, reduced) {
        if (keepLeaving) {
            if (reduced || maxExitMs <= 0.0) {
                keepLeaving = false
            } else {
                kotlinx.coroutines.delay(maxExitMs.toLong().coerceAtLeast(1L))
                keepLeaving = false
            }
        }
    }

    return when {
        visible -> content()
        keepLeaving -> {
            val prev = activeLeaving.get() == true
            activeLeaving.set(true)
            val nodes = content().map { node ->
                LayoutNode(
                    node.key, node.style, node.children, node.intrinsic, node.modifier,
                    node.text, node.paint, false, node.textColor, node.content,
                )
            }
            activeLeaving.set(prev)
            nodes
        }
        else -> fallback()
    }
}
