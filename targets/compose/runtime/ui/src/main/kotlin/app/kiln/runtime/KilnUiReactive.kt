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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshots.Snapshot
import app.kiln.logic.KilnAbortController
import app.kiln.logic.KilnAbortSignal
import app.kiln.logic.KilnTimers
import app.kiln.logic.kilnWithOwnerScope
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.reflect.KProperty
import kotlinx.coroutines.CancellationException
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

/** What a `compute` of an effect or a memo read, directly or through memos. */
private class Deps {
    val all = linkedSetOf<Any>()
    /** Signals read by itself, not through a memo. */
    val direct = hashSetOf<Any>()
    /** 0 without memos, else one more than the deepest memo read: the height of Solid. */
    var height = 0

    fun signal(dep: Any) {
        all.add(dep)
        direct.add(dep)
    }
}
private val depCollector = ThreadLocal<Deps?>()
/** The signals and memos an effect reads itself: each tells whether it still gives what it gave. */
private val readCollector = ThreadLocal<MutableList<() -> Boolean>?>()

private fun <T> recordRead(value: T, read: () -> T): T {
    readCollector.get()?.add { same(read(), value) }
    return value
}

/**
 * KILN-70: true while the graph runs — a memo computes, effects and queued updaters run. A memo which
 * throws is thrown to such a reader, as in Solid, also when the run began inside composition.
 */
private val inGraph = ThreadLocal<Boolean>()

private inline fun <T> graph(block: () -> T): T {
    val saved = inGraph.get()
    inGraph.set(true)
    return try {
        block()
    } finally {
        inGraph.set(saved)
    }
}

/**
 * Composition, measure and draw run in a snapshot; a handler, a timer, a coroutine and a background
 * thread run outside one. `untrack` in the markup stays a read of the markup.
 */
private fun rendering() = inGraph.get() != true && Snapshot.isInSnapshot

/** KILN-70: true while the markup evaluates ahead what it may read on a condition. */
private val probing = ThreadLocal<Boolean>()

/** A read of the markup met a memo which has never had a value. */
private class MemoMissing : RuntimeException(null, null, false, false)

private val effectCleanup = ThreadLocal<MutableList<() -> Any?>?>()
@PublishedApi internal val activeOwner = ThreadLocal<KilnUiOwner?>()

/**
 * Synchronous UI signal and effect scheduler per decision 2026-12-22 (F1, F2, F3):
 * - Queued writes commit in a Compose snapshot transaction on flush().
 * - KILN-69, as in Solid 2: a round runs `compute` of every woken effect, then the `onCleanup`s of
 *   their previous runs, then cleanup and `apply` one effect after another. What an `apply` writes
 *   wakes the next round.
 * - What composition brings — first runs, changed props, rechecks — is collected and run as one
 *   round by the first `SideEffect` of that composition: no later than the composition itself.
 * - Branch mount/unmount (Show/Switch/For) happens on the next Compose commit.
 */
private class UiWrites {
    val queue = ArrayDeque<() -> Any?>()
    val effects = linkedSetOf<EffectNode<*>>()
    /** Sources which changed, in the order of the changes. */
    val changed = linkedSetOf<Any>()
    /** Effects which appeared and have not run. */
    val due = linkedSetOf<EffectNode<*>>()
    /** Effects whose component composed again. */
    val rechecks = linkedSetOf<EffectNode<*>>()
    var flushing = false

    fun flush() = run(commit = true)

    /** Runs what composition or a notification brought; queued writes keep waiting for their flush. */
    fun drain() = run(commit = false)

    private fun run(commit: Boolean) {
        if (flushing) return
        flushing = true
        val wasGraph = inGraph.get()
        inGraph.set(true)
        try {
            var rounds = 0
            while (true) {
                if (commit && queue.isNotEmpty()) {
                    Snapshot.withMutableSnapshot {
                        while (queue.isNotEmpty()) {
                            queue.removeFirst().invoke()?.let(changed::add)
                        }
                    }
                }
                if (changed.isEmpty() && due.isEmpty() && rechecks.isEmpty()) break
                // The limit of Solid, so a cycle of writes does not hang the main thread.
                check(++rounds < 100_000) { "Potential infinite loop detected." }
                round()
            }
        } catch (error: Throwable) {
            queue.clear()
            changed.clear()
            due.clear()
            rechecks.clear()
            throw error
        } finally {
            flushing = false
            inGraph.set(wasGraph)
        }
        // Nothing posted them: they were written while this ran.
        if (!commit && queue.isNotEmpty()) mainThread.post { flush() }
    }

    private fun round() {
        val woken = linkedSetOf<EffectNode<*>>()
        due.filterTo(woken) { it in effects }
        due.clear()
        if (changed.isNotEmpty()) {
            val order = changed.withIndex().associate { it.value to it.index }
            // Solid runs by height, and within one height the readers of a signal before those of a memo.
            effects.filter { effect -> effect.deps.any { it in order } && effect.stale() }
                .sortedWith(compareBy<EffectNode<*>>({ it.height }, { effect ->
                    effect.direct.minOfOrNull { order[it] ?: Int.MAX_VALUE } ?: Int.MAX_VALUE
                }))
                .forEach(woken::add)
            changed.clear()
        }
        if (rechecks.isNotEmpty()) {
            val again = rechecks.toList()
            rechecks.clear()
            for (effect in again) {
                if (effect in effects && effect !in woken && effect.recheck()) woken.add(effect)
            }
        }
        for (effect in woken) effect.compute()
        for (effect in woken) effect.release()
        for (effect in woken) effect.commit()
    }
}
private val writes = ThreadLocal.withInitial(::UiWrites)

fun <T> kilnUiTrackDep(dep: Any, read: () -> T): T {
    depCollector.get()?.signal(dep)
    return recordRead(read(), read)
}

fun kilnUiNotifyDep(dep: Any) {
    val main = Looper.getMainLooper()
    if (main != null && Looper.myLooper() != main) {
        mainThread.post { kilnUiNotifyDep(dep) }
        return
    }
    val batch = writes.get() ?: return
    batch.changed.add(dep)
    batch.drain()
}

internal fun kilnUiMarkDepChanged(dep: Any) {
    val batch = writes.get() ?: return
    batch.changed.add(dep)
}

internal fun kilnUiDrainDeps() {
    writes.get()?.drain()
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
        depCollector.get()?.signal(state)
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
    val batch = requireNotNull(writes.get())
    // Told here, run by the first `SideEffect`: all sources of one composition make one round.
    // Effects run after the composition: what it removed is disposed by then.
    if (!same(told[0], value)) batch.changed.add(state)
    SideEffect {
        told[0] = value
        batch.drain()
    }
    return remember { signalOf(state).first }
}

/**
 * KILN-99: a prop of a component as its setup reads it. One slot holds both the latest read function of
 * the caller, which is state so that whoever read through the old one hears of the new one, and the
 * getter which memos and effects keep.
 */
class KilnProp<T> @PublishedApi internal constructor(read: () -> T) : () -> T {
    @PublishedApi internal var read: () -> T by mutableStateOf(read)
    override fun invoke(): T = read()
}

@Composable
inline fun <T> kilnProp(noinline read: () -> T): () -> T = remember { KilnProp(read) }.also { it.read = read }

/** A function property: the getter gives the latest handler, it does not call it. */
class KilnHandlerProp<T> @PublishedApi internal constructor(handler: T) : () -> T {
    @PublishedApi internal var handler: T by mutableStateOf(handler)
    override fun invoke(): T = handler
}

@Composable
inline fun <T> kilnHandlerProp(handler: T): () -> T =
    remember { KilnHandlerProp(handler) }.also { it.handler = handler }

/** What a memo gave the last time: a failure is kept like a value until what was read changes. */
private sealed interface Computed<out T>
private data class Value<T>(val value: T) : Computed<T>
private class Failure(val error: Exception) : Computed<Nothing> {
    /** The markup has read it: one failure is one report, however many read it and however often. */
    val reported = AtomicBoolean()
}

/** An error of Compose itself is not one of the screen. */
private fun fromCompose(error: Exception) =
    error.stackTrace.firstOrNull()?.className?.startsWith("androidx.compose.") == true

/**
 * A memo and what it read the last time, which readers depend on.
 *
 * KILN-70: the markup gets the last value of a memo which throws, and the error goes to [boundary] —
 * that of the component which made the memo — or to the log. Every other reader gets the error.
 */
private fun <T> memoOf(boundary: KilnErrorBoundaryState?, compute: () -> () -> T): KilnMemo<T> {
    // A memo of a module may be read by a background thread while the main one computes it.
    val deps = AtomicReference(Deps())
    // Lives as long as the memo: nothing holds it after the component.
    val last = AtomicReference<Value<T>?>()
    // It never throws: Compose itself reads a derived state when it decides what to recompose.
    val memo = derivedStateOf<Computed<T>> {
        val captured = Deps()
        val saved = depCollector.get()
        val savedReads = readCollector.get()
        depCollector.set(captured)
        readCollector.set(null)
        try {
            graph { Value(compute()()).also(last::set) }
        } catch (error: Exception) {
            if (error is CancellationException || fromCompose(error)) throw error
            Failure(error)
        } finally {
            depCollector.set(saved)
            readCollector.set(savedReads)
            deps.set(captured)
        }
    }
    fun current(): T = when (val computed = memo.value) {
        is Value -> computed.value
        is Failure -> throw computed.error
    }
    fun read(): T {
        val computed = memo.value
        // Also of a failed memo, so that a change which mends it wakes its reader.
        depCollector.get()?.let { reader ->
            val own = deps.get()
            reader.all.addAll(own.all)
            reader.height = maxOf(reader.height, own.height + 1)
        }
        return when (computed) {
            is Value -> recordRead(computed.value, ::current)
            is Failure -> {
                val previous = last.get()
                if (previous == null && probing.get() == true && rendering()) {
                    if (computed.reported.compareAndSet(false, true)) report(boundary, computed.error)
                    throw MemoMissing()
                }
                if (previous == null || !rendering()) {
                    // A read which failed has nothing to compare with: it counts as changed.
                    readCollector.get()?.add { false }
                    throw computed.error
                }
                if (computed.reported.compareAndSet(false, true)) report(boundary, computed.error)
                previous.value
            }
        }
    }
    return KilnMemo(::read, { last.get() != null }) {
        // Nothing is read once there was a value: what asks does not follow the memo.
        if (last.get() != null || Snapshot.withoutReadObservation { memo.value } is Value) true
        else when (val computed = memo.value) {
            is Value -> true
            is Failure -> {
                if (computed.reported.compareAndSet(false, true)) report(boundary, computed.error)
                false
            }
        }
    }
}

private class KilnMemo<T>(private val read: () -> T, val hadValue: () -> Boolean, val ready: () -> Boolean) : () -> T {
    override fun invoke(): T = read()
}

/**
 * KILN-70: whether each memo which the markup is about to read has ever given a value. Until then there
 * is nothing to show, so that part of the markup is not composed, as without a required context; the
 * error goes where a failed read of the markup sends it.
 */
fun kilnUiMemosReady(vararg memos: () -> Any?): Boolean {
    var ready = true
    for (memo in memos) if (memo is KilnMemo<*> && !memo.ready()) ready = false
    return ready
}

/** Not now: composition writes no state which it may have read. */
private fun report(boundary: KilnErrorBoundaryState?, error: Exception) {
    mainThread.post {
        if (boundary != null) boundary.reportMemo(error.message ?: error.toString())
        else android.util.Log.e("Kiln", "Error in createMemo read by the markup", error)
    }
}

fun <T> kilnModule_createMemo(compute: () -> T): () -> T = memoOf(null) { compute }

/** KILN-70: whether each of these memos has had a value; none is computed to tell. */
fun kilnUiMemosHadValue(vararg memos: () -> Any?): Boolean = memos.all { it !is KilnMemo<*> || it.hadValue() }

/**
 * KILN-70: evaluates what the markup reads on a condition: false if it read a memo which has never had
 * a value, and then that part is not composed. A memo which the condition leaves unread is not computed.
 */
fun kilnUiProbe(compute: () -> Unit): Boolean {
    val saved = probing.get()
    probing.set(true)
    return try {
        compute()
        true
    } catch (missing: MemoMissing) {
        false
    } finally {
        probing.set(saved)
    }
}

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
    // A handler has no snapshot, and the one which stops the observation would make it look like markup.
    return try {
        if (Snapshot.isInSnapshot) Snapshot.withoutReadObservation(compute)
        else graph { Snapshot.withoutReadObservation(compute) }
    } finally {
        depCollector.set(saved)
        readCollector.set(savedReads)
    }
}

@Composable
fun <T> kilnUi_createMemo(compute: () -> T): () -> T {
    val latest = rememberUpdatedState(compute)
    val boundary = LocalKilnErrorBoundary.current
    return remember { memoOf(boundary) { latest.value } }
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
    var source: () -> T,
    var apply: (T) -> Any?,
    var errorBoundary: KilnErrorBoundaryState? = null,
) {
    var deps: Set<Any> = emptySet()
        private set
    var direct: Set<Any> = emptySet()
        private set
    var height = 0
        private set
    /** `onCleanup` of the last `compute`, of the one before it, and what the last `apply` returned. */
    private var callbacks = mutableListOf<() -> Any?>()
    private var replaced = mutableListOf<() -> Any?>()
    private var applyCleanup: (() -> Any?)? = null
    private var disposed = false
    private var hasLastValue = false
    private var lastValue: Any? = null
    private var reads: List<() -> Boolean> = emptyList()
    /** `compute` gave a value which `apply` has not had. */
    private var pending = false
    var initialized = false

    /** As in Solid: a memo which gives the same value does not run its readers again. */
    fun stale() = reads.isEmpty() || reads.any { unchanged ->
        try {
            !unchanged()
        } catch (error: Throwable) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            // A memo which throws now: `compute` meets the same error and handles it.
            true
        }
    }

    /** The first phase. An error leaves the other effects of the round running, as in Solid. */
    fun compute() {
        if (disposed) return
        pending = false
        val registered = mutableListOf<() -> Any?>()
        track(registered) {
            val value = source()
            lastValue = value
            hasLastValue = true
            pending = true
        }
        replaced.addAll(callbacks)
        callbacks = registered
    }

    /** `source` again, outside a change of a signal: true if its value is another. */
    fun recheck(): Boolean {
        if (disposed || !hasLastValue) return false
        var other = false
        track(null) { other = !equal(Snapshot.withoutReadObservation { source() }, lastValue) }
        return other
    }

    private fun track(cleanups: MutableList<() -> Any?>?, block: () -> Unit) {
        val next = Deps()
        val nextReads = mutableListOf<() -> Boolean>()
        val prevDeps = depCollector.get()
        val prevReads = readCollector.get()
        val prevCleanup = effectCleanup.get()
        depCollector.set(next)
        readCollector.set(nextReads)
        effectCleanup.set(cleanups)
        try {
            block()
        } catch (error: Throwable) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            val sink = errorBoundary
            // Solid logs an error of `compute` which nothing takes, and goes on.
            if (sink != null) sink.report(error.message ?: error.toString())
            else android.util.Log.e("Kiln", "Error in createEffect", error)
        } finally {
            depCollector.set(prevDeps)
            readCollector.set(prevReads)
            effectCleanup.set(prevCleanup)
            // Also after an error: what was read before it wakes the effect again.
            deps = next.all
            direct = next.direct
            height = next.height
            reads = nextReads
        }
    }

    /** `onCleanup` of the previous `compute`, after every `compute` of the round. */
    fun release() {
        if (replaced.isEmpty()) return
        val active = replaced.asReversed()
        replaced = mutableListOf()
        active.forEach { it() }
    }

    /** The second phase: the cleanup of the previous `apply`, then `apply`. */
    fun commit() {
        if (!pending) return
        pending = false
        val cleanup = applyCleanup
        applyCleanup = null
        cleanup?.invoke()
        // Its own cleanup may have removed the component.
        if (disposed) return
        @Suppress("UNCHECKED_CAST")
        val value = lastValue as T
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
        // Removed by its own `apply`: nothing else runs what it returned.
        if (disposed) {
            applyCleanup?.invoke()
            applyCleanup = null
        }
    }

    fun dispose() {
        disposed = true
        // As Solid 2.0 (F2): those of `compute` in LIFO order, then the one `apply` returned.
        release()
        val active = callbacks.asReversed() + listOfNotNull(applyCleanup)
        callbacks = mutableListOf()
        applyCleanup = null
        active.forEach { it() }
        deps = emptySet()
    }
}

@Composable
fun <T> kilnUi_createEffect(compute: () -> T, apply: (T) -> Any?) {
    val errorBoundary = LocalKilnErrorBoundary.current
    val node = remember { EffectNode(compute, apply, errorBoundary) }
    node.source = compute
    node.apply = apply
    node.errorBoundary = errorBoundary
    val batch = requireNotNull(writes.get())
    // Skipped for an effect which appears: the same round runs it as due.
    batch.rechecks.add(node)
    DisposableEffect(node) {
        batch.effects.add(node)
        if (!node.initialized) {
            node.initialized = true
            batch.due.add(node)
        }
        onDispose {
            batch.effects.remove(node)
            node.dispose()
        }
    }
    // After every `DisposableEffect` of this composition: all which appeared are in one round.
    SideEffect { batch.drain() }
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
