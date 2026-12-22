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

    fun report(message: String) {
        caughtError = message
    }

    fun reset() {
        caughtError = null
        resetEpoch++
    }
}

val LocalKilnErrorBoundary = compositionLocalOf<KilnErrorBoundaryState?> { null }
val LocalKilnLeaving = compositionLocalOf { false }
internal val activeErrorBoundary = ThreadLocal<KilnErrorBoundaryState?>()
internal val activeLeaving = ThreadLocal.withInitial { false }

@Composable
fun kilnIsLeaving(): Boolean = activeLeaving.get() == true || LocalKilnLeaving.current
