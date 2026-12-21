package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.SnapshotMutationPolicy
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import app.kiln.logic.KilnAbortController
import app.kiln.logic.KilnAbortSignal
import app.kiln.logic.kilnWithOwnerScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch

fun kilnUiTruthy(value: Any?): Boolean = when (value) {
    null -> false
    is Boolean -> value
    is Number -> value.toDouble() != 0.0 && !value.toDouble().isNaN()
    is String -> value.isNotEmpty()
    else -> true
}

private fun primitive(value: Any?) = value == null || value is String || value is Number || value is Boolean
private fun equal(left: Any?, right: Any?) = if (primitive(left) && primitive(right)) left == right else left === right

private class Identity(val value: Any?) {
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
        } catch (error: Throwable) {
            queue.clear()
            throw error
        } finally {
            flushing = false
        }
    }
}
private val writes = ThreadLocal.withInitial(::UiWrites)

@Composable
fun <T> kilnUi_createSignal(initial: T): Pair<() -> T, (Any?) -> Unit> {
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
            if (schedule) android.os.Handler(android.os.Looper.getMainLooper()).post { batch.flush() }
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

class KilnUiOwner internal constructor() {
    internal val cleanups = linkedMapOf<Int, () -> Unit>()
    internal fun dispose() {
        val callbacks = cleanups.values.toList()
        cleanups.clear()
        callbacks.forEach { it() }
    }
}

@Composable
fun kilnUiOwner(): KilnUiOwner {
    val owner = remember { KilnUiOwner() }
    DisposableEffect(owner) { onDispose(owner::dispose) }
    return owner
}

@Composable
fun KilnUiOwner.cleanup(site: Int, cleanup: () -> Unit) {
    SideEffect { cleanups[site] = cleanup }
}

private val effectCleanup = ThreadLocal<MutableList<() -> Any?>>()

fun kilnUi_onCleanup(cleanup: () -> Unit) {
    checkNotNull(effectCleanup.get()) { "onCleanup requires a UI owner" }.add(cleanup)
}

private class EffectRead<T>(val value: T, val callbacks: MutableList<() -> Any?>) {
    override fun equals(other: Any?) = other is EffectRead<*> && equal(value, other.value)
    override fun hashCode() = Identity(value).hashCode()
}

private class EffectLifetime {
    var callbacks = mutableListOf<() -> Any?>()
    fun dispose() {
        val active = callbacks
        callbacks = mutableListOf()
        active.forEach { it() }
    }
}

@Composable
fun <T> kilnUi_createEffect(compute: () -> T, apply: (T) -> Any?) {
    val latestCompute = rememberUpdatedState(compute)
    val latestApply = rememberUpdatedState(apply)
    val life = remember { EffectLifetime() }
    DisposableEffect(life) { onDispose(life::dispose) }
    LaunchedEffect(life) {
        try {
            snapshotFlow {
                val registered = mutableListOf<() -> Any?>()
                effectCleanup.set(registered)
                try { EffectRead(latestCompute.value(), registered) } finally { effectCleanup.remove() }
            }.collect { read ->
                val registered = read.callbacks
                life.dispose()
                life.callbacks = registered
                effectCleanup.set(registered)
                try {
                    val result = latestApply.value(read.value)
                    if (result is Function0<*>) registered.add(result)
                } finally {
                    effectCleanup.remove()
                }
            }
        } finally {
            life.dispose()
        }
    }
}

@Composable
fun kilnUiAsyncHandler(action: suspend (KilnAbortSignal) -> Unit): () -> Unit {
    val scope = rememberCoroutineScope()
    val latest = rememberUpdatedState(action)
    val active = remember { mutableSetOf<KilnAbortController>() }
    DisposableEffect(active) {
        onDispose { active.toList().forEach { it.abort() } }
    }
    return remember {
        {
            val controller = KilnAbortController()
            active.add(controller)
            scope.launch(start = CoroutineStart.UNDISPATCHED) {
                try {
                    kilnWithOwnerScope { latest.value(controller.signal) }
                } finally {
                    active.remove(controller)
                }
            }
        }
    }
}

@Composable
fun <T> kilnUiFor(items: List<T>, selector: (T, Double) -> Any?,
    fallback: @Composable () -> List<LayoutNode>, content: @Composable (() -> T, () -> Double) -> List<LayoutNode>): List<LayoutNode> {
    val keys = items.mapIndexed { index, item -> selector(item, index.toDouble()) }
    if (keys.toSet().size != keys.size) {
        SideEffect { android.util.Log.e("Kiln", "K201: duplicate list key") }
        return fallback()
    }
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
