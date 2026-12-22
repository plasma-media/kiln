package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.SnapshotMutationPolicy
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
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

private val depCollector = ThreadLocal<MutableSet<Any>?>()
private val effectCleanup = ThreadLocal<MutableList<() -> Any?>?>()
@PublishedApi internal val activeOwner = ThreadLocal<KilnUiOwner?>()

internal interface KilnScheduledEffect {
    val deps: Set<Any>
    fun run()
    fun dispose()
}

/**
 * Synchronous UI signal and effect scheduler per decision 2026-12-22 (F1, F2, F3):
 * - Queued writes commit in a Compose snapshot transaction on flush().
 * - Dependent createEffect compute/apply and their LIFO cleanups run synchronously inside flush().
 * - Branch mount/unmount (Show/Switch/For) happens on the next Compose commit.
 */
private class UiWrites {
    val queue = ArrayDeque<() -> Any?>()
    val effects = linkedSetOf<KilnScheduledEffect>()
    var flushing = false

    fun flush() {
        if (flushing) return
        flushing = true
        try {
            while (queue.isNotEmpty()) {
                val changed = linkedSetOf<Any>()
                Snapshot.withMutableSnapshot {
                    while (queue.isNotEmpty()) {
                        queue.removeFirst().invoke()?.let(changed::add)
                    }
                }
                if (changed.isNotEmpty()) {
                    val snapshot = effects.toList()
                    for (effect in snapshot) {
                        if (effect in effects && effect.deps.any { it in changed }) {
                            effect.run()
                        }
                    }
                }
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

internal fun kilnUiTrackDep(dep: Any) {
    depCollector.get()?.add(dep)
}

internal fun kilnUiNotifyDep(dep: Any) {
    val batch = writes.get() ?: return
    val snapshot = batch.effects.toList()
    for (effect in snapshot) {
        if (effect in batch.effects && dep in effect.deps) {
            effect.run()
        }
    }
}

@Composable
fun <T> kilnUi_createSignal(initial: T): Pair<() -> T, (Any?) -> Unit> {
    val state = remember {
        mutableStateOf(initial, object : SnapshotMutationPolicy<T> {
            override fun equivalent(a: T, b: T) = equal(a, b)
        })
    }
    return remember {
        val read: () -> T = {
            depCollector.get()?.add(state)
            state.value
        }
        val write: (Any?) -> Unit = { value ->
            val batch = requireNotNull(writes.get())
            val schedule = batch.queue.isEmpty() && !batch.flushing
            batch.queue.addLast {
                val previous = state.value
                @Suppress("UNCHECKED_CAST")
                val next = if (value is Function1<*, *>) (value as (T) -> T)(previous) else value as T
                state.value = next
                if (!equal(previous, next)) state else null
            }
            if (schedule) android.os.Handler(android.os.Looper.getMainLooper()).post { batch.flush() }
        }
        read to write
    }
}

fun kilnUi_flush() = requireNotNull(writes.get()).flush()

fun <T> kilnUi_untrack(compute: () -> T): T {
    val saved = depCollector.get()
    depCollector.set(null)
    return try {
        Snapshot.withoutReadObservation(compute)
    } finally {
        depCollector.set(saved)
    }
}

@Composable
fun <T> kilnUi_createMemo(compute: () -> T): () -> T {
    val latest = rememberUpdatedState(compute)
    val memoDeps = remember { linkedSetOf<Any>() }
    val memo = remember {
        derivedStateOf {
            val captured = linkedSetOf<Any>()
            val saved = depCollector.get()
            depCollector.set(captured)
            try {
                latest.value()
            } finally {
                depCollector.set(saved)
                memoDeps.clear()
                memoDeps.addAll(captured)
            }
        }
    }
    return remember {
        {
            val value = memo.value
            depCollector.get()?.addAll(memoDeps)
            value
        }
    }
}

class KilnUiOwner internal constructor() {
    internal val cleanups = mutableListOf<() -> Unit>()
    private val registeredCounts = mutableMapOf<Any, Int>()
    private val passCounts = mutableMapOf<Any, Int>()
    private var disposed = false

    internal fun register(cleanup: () -> Unit, siteKey: Any = cleanup.javaClass) {
        if (disposed) return
        val seen = (passCounts[siteKey] ?: 0) + 1
        passCounts[siteKey] = seen
        val registered = registeredCounts[siteKey] ?: 0
        if (seen > registered) {
            cleanups.add(cleanup)
            registeredCounts[siteKey] = seen
        }
    }

    internal fun endPass() {
        passCounts.clear()
    }

    fun enter(): KilnUiOwner? {
        val prev = activeOwner.get()
        if (prev !== this) passCounts.clear()
        activeOwner.set(this)
        return prev
    }

    fun leave(previous: KilnUiOwner?) {
        activeOwner.set(previous)
    }

    internal fun dispose() {
        disposed = true
        // LIFO order matches Solid 2.0 onCleanup semantics (F2).
        val callbacks = cleanups.asReversed().toList()
        cleanups.clear()
        registeredCounts.clear()
        passCounts.clear()
        callbacks.forEach { it() }
    }
}

@Composable
fun kilnUiOwner(): KilnUiOwner {
    val owner = remember { KilnUiOwner() }
    SideEffect { owner.endPass() }
    DisposableEffect(owner) { onDispose(owner::dispose) }
    return owner
}

@Composable
fun KilnUiOwner.cleanup(site: Int, cleanup: () -> Unit) {
    register(cleanup, site)
}

fun kilnUi_onCleanup(cleanup: () -> Unit) {
    val effectList = effectCleanup.get()
    if (effectList != null) {
        effectList.add(cleanup)
        return
    }
    val owner = activeOwner.get()
    if (owner != null) {
        owner.register(cleanup)
        return
    }
    // Outside a tracking owner (e.g. inside createEffect's apply callback): no-op, matching Solid 2.0 (F2).
}

private class EffectNode<T>(
    var compute: () -> T,
    var apply: (T) -> Any?,
    var errorBoundary: KilnErrorBoundaryState? = null,
) : KilnScheduledEffect {
    override var deps: Set<Any> = emptySet()
    private var callbacks = mutableListOf<() -> Any?>()
    private var disposed = false
    private var hasLastValue = false
    private var lastValue: Any? = null
    var initialized = false

    override fun run() {
        if (disposed) return
        disposeCallbacks()
        val nextDeps = linkedSetOf<Any>()
        val registered = mutableListOf<() -> Any?>()
        val prevDeps = depCollector.get()
        val prevCleanup = effectCleanup.get()
        depCollector.set(nextDeps)
        effectCleanup.set(registered)
        val value = try {
            compute()
        } catch (error: Throwable) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            val sink = errorBoundary
            if (sink != null) {
                sink.report(error.message ?: error.toString())
                return
            }
            throw error
        } finally {
            depCollector.set(prevDeps)
            effectCleanup.set(prevCleanup)
        }
        deps = nextDeps
        callbacks = registered
        lastValue = value
        hasLastValue = true
        // Apply runs untracked and without an active onCleanup owner, matching Solid 2.0 (F1, F2).
        val prevApplyDeps = depCollector.get()
        val prevApplyCleanup = effectCleanup.get()
        val prevApplyOwner = activeOwner.get()
        depCollector.set(null)
        effectCleanup.set(null)
        activeOwner.set(null)
        val returned = try {
            Snapshot.withoutReadObservation { apply(value) }
        } catch (error: Throwable) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            val sink = errorBoundary
            if (sink != null) {
                sink.report(error.message ?: error.toString())
                null
            } else throw error
        } finally {
            depCollector.set(prevApplyDeps)
            effectCleanup.set(prevApplyCleanup)
            activeOwner.set(prevApplyOwner)
        }
        if (returned is Function0<*>) registered.add(returned)
    }

    fun recheckIfChanged() {
        if (disposed || !hasLastValue) return
        val nextDeps = linkedSetOf<Any>()
        val prevDeps = depCollector.get()
        val prevCleanup = effectCleanup.get()
        depCollector.set(nextDeps)
        effectCleanup.set(null)
        val probe = try {
            Snapshot.withoutReadObservation { compute() }
        } catch (error: Throwable) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            val sink = errorBoundary
            if (sink != null) {
                sink.report(error.message ?: error.toString())
                return
            }
            throw error
        } finally {
            depCollector.set(prevDeps)
            effectCleanup.set(prevCleanup)
        }
        deps = nextDeps
        if (!equal(probe, lastValue)) run()
    }

    private fun disposeCallbacks() {
        // LIFO order matches Solid 2.0 (F2).
        val active = callbacks.asReversed().toList()
        callbacks = mutableListOf()
        active.forEach { it() }
    }

    override fun dispose() {
        disposed = true
        disposeCallbacks()
        deps = emptySet()
    }
}

@Composable
fun <T> kilnUi_createEffect(compute: () -> T, apply: (T) -> Any?) {
    val errorBoundary = activeErrorBoundary.get() ?: LocalKilnErrorBoundary.current
    val node = remember { EffectNode(compute, apply, errorBoundary) }
    node.compute = compute
    node.apply = apply
    node.errorBoundary = errorBoundary
    val batch = requireNotNull(writes.get())
    DisposableEffect(node) {
        batch.effects.add(node)
        if (!node.initialized) {
            node.initialized = true
            node.run()
        }
        onDispose {
            batch.effects.remove(node)
            node.dispose()
        }
    }
    SideEffect {
        if (node.initialized) node.recheckIfChanged()
    }
}

@Composable
fun kilnUiAsyncHandler(action: suspend (KilnAbortSignal) -> Unit): () -> Unit {
    val scope = rememberCoroutineScope()
    val latest = rememberUpdatedState(action)
    val errorBoundary = rememberUpdatedState(activeErrorBoundary.get() ?: LocalKilnErrorBoundary.current)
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
                } catch (error: Throwable) {
                    if (error is kotlinx.coroutines.CancellationException) throw error
                    val sink = errorBoundary.value
                    if (sink != null) sink.report(error.message ?: error.toString()) else throw error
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
