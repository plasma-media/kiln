package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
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

    /** KILN-70: the error shown is that of a memo which the markup read. */
    private var ofMemo = false
    /** The content is tried again while the fallback stays: true until a frame has passed without an error. */
    internal var retrying by mutableStateOf(false)
        private set

    fun report(message: String) = caught(message, false)

    internal fun reportMemo(message: String) = caught(message, true)

    private fun caught(message: String, memo: Boolean) {
        caughtError = message
        ofMemo = memo
        retrying = false
    }

    fun reset() {
        // A memo which still throws says so as soon as the content is composed: the fallback, and the
        // focus in it, stay, as on the web.
        if (ofMemo && caughtError != null) retrying = true else caughtError = null
        resetEpoch++
    }

    internal fun retried() {
        if (!retrying) return
        retrying = false
        caughtError = null
    }
}

val LocalKilnErrorBoundary = compositionLocalOf<KilnErrorBoundaryState?> { null }
val LocalKilnLeaving = compositionLocalOf { false }
internal val activeLeaving = ThreadLocal.withInitial { false }

@Composable
fun kilnIsLeaving(): Boolean = activeLeaving.get() == true || LocalKilnLeaving.current
