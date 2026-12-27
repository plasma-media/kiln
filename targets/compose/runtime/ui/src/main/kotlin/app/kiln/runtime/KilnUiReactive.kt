package app.kiln.runtime

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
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
import app.kiln.logic.KilnTimers
import app.kiln.logic.kilnWithOwnerScope
import java.util.concurrent.atomic.AtomicReference
import kotlin.reflect.KProperty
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

/** `===` of JavaScript, by which Solid compares what a signal or a memo gives. */
private fun same(left: Any?, right: Any?) = when {
    left is Number && right is Number -> left.toDouble() == right.toDouble()
    else -> equal(left, right)
}

private class Identity(val value: Any?) {
    override fun equals(other: Any?): Boolean = other is Identity && equal(value, other.value)
    override fun hashCode(): Int = if (primitive(value)) value.hashCode() else System.identityHashCode(value)
}
fun kilnUiIdentity(value: Any?): Any = Identity(value)

private val depCollector = ThreadLocal<MutableSet<Any>?>()
/** The signals and memos an effect reads itself: each tells whether it still gives what it gave. */
private val readCollector = ThreadLocal<MutableList<() -> Boolean>?>()

private fun <T> recordRead(value: T, read: () -> T): T {
    readCollector.get()?.add { same(read(), value) }
    return value
}

private val effectCleanup = ThreadLocal<MutableList<() -> Any?>?>()
@PublishedApi internal val activeOwner = ThreadLocal<KilnUiOwner?>()

internal interface KilnScheduledEffect {
    val deps: Set<Any>
    /** As in Solid: a memo which gives the same value does not run its readers again. */
    fun stale(): Boolean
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
                        if (effect in effects && effect.deps.any { it in changed } && effect.stale()) {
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

internal fun <T> kilnUiTrackDep(dep: Any, read: () -> T): T {
    depCollector.get()?.add(dep)
    return recordRead(read(), read)
}

internal fun kilnUiNotifyDep(dep: Any) {
    val batch = writes.get() ?: return
    val snapshot = batch.effects.toList()
    for (effect in snapshot) {
        if (effect in batch.effects && dep in effect.deps && effect.stale()) {
            effect.run()
        }
    }
}

/** A function given to a setter is an updater, as in Solid: `set(v => v + 1)` and `set(() => v)`. */
@Suppress("UNCHECKED_CAST")
private fun <T> updated(previous: T, value: Any?): T = when (value) {
    is Function1<*, *> -> (value as (T) -> T)(previous)
    is Function0<*> -> (value as () -> T)()
    else -> value as T
}

private val mainThread by lazy { Handler(Looper.getMainLooper()) }

private fun <T> signalState(initial: T) = mutableStateOf(initial, object : SnapshotMutationPolicy<T> {
    override fun equivalent(a: T, b: T) = same(a, b)
})

private fun <T> signalOf(state: MutableState<T>): Pair<() -> T, (Any?) -> Unit> {
    val read: () -> T = {
        depCollector.get()?.add(state)
        recordRead(state.value) { state.value }
    }
    lateinit var write: (Any?) -> Unit
    write = { value ->
        // Writes are queued and flushed by the main thread only, in the order they were made there.
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainThread.post { write(value) }
        } else {
            val batch = requireNotNull(writes.get())
            val schedule = batch.queue.isEmpty() && !batch.flushing
            batch.queue.addLast {
                val previous = state.value
                val next = updated(previous, value)
                state.value = next
                if (!same(previous, next)) state else null
            }
            if (schedule) mainThread.post { batch.flush() }
        }
    }
    return read to write
}

@Composable
fun <T> kilnUi_createSignal(initial: T): Pair<() -> T, (Any?) -> Unit> = remember { signalOf(signalState(initial)) }

/** A signal of the top level of a module: one for the process, it outlives activities. */
fun <T> kilnModule_createSignal(initial: T): Pair<() -> T, (Any?) -> Unit> = signalOf(signalState(initial))

/**
 * KILN-68: a value which composition gives — a prop of a screen, an item of a list, the value of
 * `<Show>` — is a source like a signal: an effect or a memo which read it follows it, also when
 * nothing in the markup does.
 */
@Composable
fun <T> kilnUiSource(value: T): () -> T {
    val state = remember { signalState(value) }
    val told = remember { arrayOf<Any?>(value) }
    state.value = value
    // Effects run after the composition: what it removed is disposed by then.
    SideEffect {
        if (!same(told[0], value)) {
            told[0] = value
            kilnUiNotifyDep(state)
        }
    }
    return remember { signalOf(state).first }
}

/** A memo and what it read the last time, which readers depend on. */
private fun <T> memoOf(compute: () -> () -> T): () -> T {
    // A memo of a module may be read by a background thread while the main one computes it.
    val deps = AtomicReference<Set<Any>>(emptySet())
    val memo = derivedStateOf {
        val captured = linkedSetOf<Any>()
        val saved = depCollector.get()
        val savedReads = readCollector.get()
        depCollector.set(captured)
        readCollector.set(null)
        try {
            compute()()
        } finally {
            depCollector.set(saved)
            readCollector.set(savedReads)
            deps.set(captured)
        }
    }
    return {
        val value = memo.value
        depCollector.get()?.addAll(deps.get())
        recordRead(value) { memo.value }
    }
}

fun <T> kilnModule_createMemo(compute: () -> T): () -> T = memoOf { compute }

/** A `let` of a setup: one for the instance of the component, and not reactive, as in Solid. */
class KilnRef<T>(private var value: T) {
    operator fun getValue(thisRef: Any?, property: KProperty<*>): T = value

    operator fun setValue(thisRef: Any?, property: KProperty<*>, next: T) {
        value = next
    }
}

fun kilnUi_flush() = requireNotNull(writes.get()).flush()

/**
 * KILN-49: evaluates an expression of the screen outside composition. Compose memoizes a lambda of a
 * composable function with a group of its own, and such a group in an `if` nested in another one
 * disposes the content of the node which takes the value. Inside this call nothing is composed.
 */
fun <T> kilnPlain(compute: () -> T): T = compute()

fun <T> kilnUi_untrack(compute: () -> T): T {
    val saved = depCollector.get()
    val savedReads = readCollector.get()
    depCollector.set(null)
    readCollector.set(null)
    return try {
        Snapshot.withoutReadObservation(compute)
    } finally {
        depCollector.set(saved)
        readCollector.set(savedReads)
    }
}

@Composable
fun <T> kilnUi_createMemo(compute: () -> T): () -> T {
    val latest = rememberUpdatedState(compute)
    return remember { memoOf { latest.value } }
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
    /** `onCleanup` of the last `compute`, and what the last `apply` returned. */
    private var callbacks = mutableListOf<() -> Any?>()
    private var applyCleanup: (() -> Any?)? = null
    private var disposed = false
    private var hasLastValue = false
    private var lastValue: Any? = null
    private var reads: List<() -> Boolean> = emptyList()
    var initialized = false

    override fun stale() = reads.isEmpty() || reads.any { !it() }

    override fun run() {
        if (disposed) return
        disposeCallbacks()
        val nextDeps = linkedSetOf<Any>()
        val registered = mutableListOf<() -> Any?>()
        val nextReads = mutableListOf<() -> Boolean>()
        val prevDeps = depCollector.get()
        val prevReads = readCollector.get()
        val prevCleanup = effectCleanup.get()
        depCollector.set(nextDeps)
        readCollector.set(nextReads)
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
            readCollector.set(prevReads)
            effectCleanup.set(prevCleanup)
        }
        deps = nextDeps
        reads = nextReads
        callbacks = registered
        lastValue = value
        hasLastValue = true
        // Apply runs untracked and without an active onCleanup owner, matching Solid 2.0 (F1, F2).
        val prevApplyDeps = depCollector.get()
        val prevApplyCleanup = effectCleanup.get()
        val prevApplyOwner = activeOwner.get()
        val prevApplyReads = readCollector.get()
        readCollector.set(null)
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
            readCollector.set(prevApplyReads)
        }
        applyCleanup = returned as? Function0<*>
    }

    fun recheckIfChanged() {
        if (disposed || !hasLastValue) return
        val nextDeps = linkedSetOf<Any>()
        val nextReads = mutableListOf<() -> Boolean>()
        val prevDeps = depCollector.get()
        val prevReads = readCollector.get()
        val prevCleanup = effectCleanup.get()
        depCollector.set(nextDeps)
        readCollector.set(nextReads)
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
            readCollector.set(prevReads)
            effectCleanup.set(prevCleanup)
        }
        deps = nextDeps
        reads = nextReads
        if (!equal(probe, lastValue)) run()
    }

    private fun disposeCallbacks() {
        // As Solid 2.0 (F2): those of `compute` in LIFO order, then the one `apply` returned.
        val active = callbacks.asReversed() + listOfNotNull(applyCleanup)
        callbacks = mutableListOf()
        applyCleanup = null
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
    val errorBoundary = LocalKilnErrorBoundary.current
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
    val errorBoundary = rememberUpdatedState(LocalKilnErrorBoundary.current)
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

/**
 * Per-component-instance timer registry: timers belong to the component and are all
 * cancelled when it unmounts. Callback exceptions go to the nearest error boundary,
 * like [kilnUiAsyncHandler]; effect restart does not cancel timers (the returned cleanup does).
 */
@Composable
fun rememberKilnTimers(): KilnTimers {
    val scope = rememberCoroutineScope()
    val errorBoundary = rememberUpdatedState(LocalKilnErrorBoundary.current)
    val timers = remember {
        KilnTimers(scope) { error ->
            val sink = errorBoundary.value
            if (sink != null) sink.report(error.message ?: error.toString()) else throw error
        }
    }
    DisposableEffect(timers) {
        onDispose { timers.clearAll() }
    }
    return timers
}
