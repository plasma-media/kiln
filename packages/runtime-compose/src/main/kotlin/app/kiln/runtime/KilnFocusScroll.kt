package app.kiln.runtime

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import kotlin.math.abs
import kotlinx.coroutines.launch

/** Materializes the logical index. The owner acknowledges its tagged placement separately. */
@Composable
fun rememberKilnFocusMaterializer(listFor: (String) -> LazyListState?): (FocusRequest, Int) -> (() -> Unit)? {
    val scope = rememberCoroutineScope()
    val currentList = rememberUpdatedState(listFor)
    return remember(scope) {
        { request: FocusRequest, index: Int ->
            currentList.value(request.target)?.let { list ->
                val job = scope.launch { list.scrollToItem(index) }
                ({ job.cancel() })
            }
        }
    }
}

/** Pivot used by the screen's LocalBringIntoViewSpec provider. */
@OptIn(ExperimentalFoundationApi::class)
class KilnFocusPivot(private val leadingPixels: Float) : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
        val distance = offset - leadingPixels.coerceIn(0f, (containerSize - size).coerceAtLeast(0f))
        return if (abs(distance) <= 0.5f) 0f else distance
    }
}
