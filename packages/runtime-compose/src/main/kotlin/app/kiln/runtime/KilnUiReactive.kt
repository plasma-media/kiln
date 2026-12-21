package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SnapshotMutationPolicy
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import app.kiln.logic.KilnAbortSignal
import app.kiln.logic.kilnWithScopeAbort
import kotlinx.coroutines.launch
import kotlinx.coroutines.yield

fun kilnUiTruthy(value: Any?): Boolean = when (value) {
    null -> false
    is Boolean -> value
    is Number -> value.toDouble() != 0.0 && !value.toDouble().isNaN()
    is String -> value.isNotEmpty()
    else -> true
}

private fun primitive(value: Any?) = value == null || value is String || value is Number || value is Boolean
private fun equal(left: Any?, right: Any?) = if (primitive(left) && primitive(right)) left == right else left === right

private class Identity(private val value: Any?) {
    override fun equals(other: Any?): Boolean = other is Identity && equal(value, other.value)
    override fun hashCode(): Int = if (primitive(value)) value.hashCode() else System.identityHashCode(value)
}
fun kilnUiIdentity(value: Any?): Any = Identity(value)

/** UI signals and their flush boundary run on the composition's UI thread. */
private class UiWrites {
    val queue = ArrayDeque<() -> Unit>()
    var flushing = false

    fun flush() {
        if (flushing) return
        flushing = true
        try {
            while (queue.isNotEmpty()) Snapshot.withMutableSnapshot {
                while (queue.isNotEmpty()) queue.removeFirst().invoke()
            }
        } finally {
            flushing = false
        }
    }
}
private val writes = ThreadLocal.withInitial(::UiWrites)

@Composable
fun <T> kilnUi_createSignal(initial: T): Pair<() -> T, (Any?) -> Unit> {
    val scope = rememberCoroutineScope()
    val state = remember {
        mutableStateOf(initial, object : SnapshotMutationPolicy<T> {
            override fun equivalent(a: T, b: T) = equal(a, b)
        })
    }
    return remember {
        val read = { state.value }
        val write: (Any?) -> Unit = { value ->
            val batch = requireNotNull(writes.get())
            val schedule = batch.queue.isEmpty() && !batch.flushing
            batch.queue.addLast {
                @Suppress("UNCHECKED_CAST")
                state.value = if (value is Function1<*, *>) (value as (T) -> T)(state.value) else value as T
            }
            if (schedule) scope.launch { yield(); batch.flush() }
        }
        read to write
    }
}

fun kilnUi_flush() = requireNotNull(writes.get()).flush()
fun <T> kilnUi_untrack(compute: () -> T): T = Snapshot.withoutReadObservation(compute)

@Composable
fun <T> kilnUi_createMemo(compute: () -> T): () -> T {
    val latest = rememberUpdatedState(compute)
    val memo = remember { derivedStateOf { latest.value() } }
    return remember { { memo.value } }
}

@Composable
fun <T> kilnUi_createEffect(compute: () -> T, apply: (T) -> Any?) {
    val latestCompute = rememberUpdatedState(compute)
    val latestApply = rememberUpdatedState(apply)
    LaunchedEffect(Unit) {
        var cleanup: (() -> Unit)? = null
        try {
            snapshotFlow { latestCompute.value() }.collect { value ->
                cleanup?.invoke()
                cleanup = null
                val result = latestApply.value(value)
                if (result is Function0<*>) cleanup = { result() }
            }
        } finally {
            cleanup?.invoke()
        }
    }
}

@Composable
fun kilnUi_onCleanup(cleanup: () -> Unit) {
    val latest = rememberUpdatedState(cleanup)
    DisposableEffect(Unit) { onDispose { latest.value() } }
}

@Composable
fun kilnUiAsyncHandler(action: suspend (KilnAbortSignal) -> Unit): () -> Unit {
    val scope = rememberCoroutineScope()
    val latest = rememberUpdatedState(action)
    return remember { { scope.launch { kilnWithScopeAbort { latest.value(it) } } } }
}

@Composable
fun <T> kilnUiFor(items: List<T>, selector: (T, Double) -> Any?, content: @Composable (() -> T, () -> Double) -> List<LayoutNode>): List<LayoutNode> {
    val keys = items.mapIndexed { index, item -> selector(item, index.toDouble()) }
    require(keys.toSet().size == keys.size) { "K201: duplicate list key" }
    return buildList {
        items.forEachIndexed { index, item ->
            key(keys[index]) {
                val current = rememberUpdatedState(item)
                val position = rememberUpdatedState(index.toDouble())
                addAll(content({ current.value }, { position.value }))
            }
        }
    }
}
