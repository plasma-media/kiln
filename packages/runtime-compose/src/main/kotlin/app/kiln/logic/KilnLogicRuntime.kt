package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay as coroutinesDelay
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.suspendCancellableCoroutine
import java.math.BigDecimal
import java.util.Collections
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.round
import kotlin.math.truncate

/** Typed wrapper for any profile value thrown via TS `throw expr`. */
class KilnThrownException(val value: Any?) : RuntimeException(kilnErrorMessage(value))

/** Profile representation of JS `new Error(message)`. */
data class KilnError(val message: String) {
    val name: String = "Error"
    override fun toString(): String = "Error: $message"
}

/** CancellationException raised when a KilnAbortSignal aborts. */
class KilnAbortCancellationException(message: String = "Aborted") : CancellationException(message)

fun kilnWrapHostError(t: Throwable): Any {
    if (t is KilnThrownException) return t.value ?: KilnError("null")
    return KilnError(t.message ?: t::class.simpleName ?: "Error")
}

fun kilnErrorMessage(value: Any?): String = when (value) {
    is KilnError -> value.message
    is Throwable -> value.message ?: value::class.simpleName ?: "Error"
    else -> kilnToString(value)
}

fun kilnThrow(value: Any?): Nothing {
    throw KilnThrownException(value)
}

// ---------------------------------------------------------------------------
// Int (32-bit signed with overflow checks)
// ---------------------------------------------------------------------------

fun kilnInt(value: Double): Int {
    if (value.isNaN() || value.isInfinite() || value != truncate(value) ||
        value < Int.MIN_VALUE.toDouble() || value > Int.MAX_VALUE.toDouble()
    ) {
        throw KilnThrownException(KilnError("IntOverflow: ${kilnFormatNumber(value)}"))
    }
    return value.toInt()
}

fun kilnInt(value: Int): Int = value

fun kilnIntAdd(a: Int, b: Int): Int = try {
    Math.addExact(a, b)
} catch (_: ArithmeticException) {
    throw KilnThrownException(KilnError("IntOverflow: ${a.toLong() + b.toLong()}"))
}

fun kilnIntSub(a: Int, b: Int): Int = try {
    Math.subtractExact(a, b)
} catch (_: ArithmeticException) {
    throw KilnThrownException(KilnError("IntOverflow: ${a.toLong() - b.toLong()}"))
}

fun kilnIntMul(a: Int, b: Int): Int = try {
    Math.multiplyExact(a, b)
} catch (_: ArithmeticException) {
    throw KilnThrownException(KilnError("IntOverflow: ${kilnFormatNumber(a.toDouble() * b.toDouble())}"))
}

fun kilnIntDiv(a: Int, b: Int): Int {
    if (b == 0) throw KilnThrownException(KilnError("IntDivideByZero"))
    if (a == Int.MIN_VALUE && b == -1) {
        throw KilnThrownException(KilnError("IntOverflow: -2147483648 / -1"))
    }
    return a / b
}

fun kilnIntMod(a: Int, b: Int): Int {
    if (b == 0) throw KilnThrownException(KilnError("IntDivideByZero"))
    return a % b
}

fun kilnIntNeg(a: Int): Int {
    if (a == Int.MIN_VALUE) {
        throw KilnThrownException(KilnError("IntOverflow: -(-2147483648)"))
    }
    return -a
}

fun kilnIntToNumber(a: Int): Double = a.toDouble()

// ---------------------------------------------------------------------------
// JS Number formatting & equality
// ---------------------------------------------------------------------------

fun kilnFormatNumber(n: Double): String {
    if (n.isNaN()) return "NaN"
    if (n == Double.POSITIVE_INFINITY) return "Infinity"
    if (n == Double.NEGATIVE_INFINITY) return "-Infinity"
    if (n == 0.0) return "0"
    if (n < 0.0) return "-" + kilnFormatPositive(-n)
    return kilnFormatPositive(n)
}

private fun kilnFormatPositive(x: Double): String {
    val bd = BigDecimal(x.toString()).stripTrailingZeros()
    var s = bd.unscaledValue().toString()
    var e = bd.precision() - bd.scale() - 1
    if (s.length > 1) {
        val shorter = BigDecimal(s).movePointLeft(1).setScale(0, java.math.RoundingMode.HALF_EVEN)
        val candStr = "${shorter.toPlainString()}e${e - s.length + 2}"
        if (candStr.toDoubleOrNull() == x) {
            val bd2 = BigDecimal(candStr).stripTrailingZeros()
            s = bd2.unscaledValue().toString()
            e = bd2.precision() - bd2.scale() - 1
        }
    }
    return if (e in -6..20) {
        when {
            e >= s.length - 1 -> s + "0".repeat(e - s.length + 1)
            e >= 0 -> s.substring(0, e + 1) + "." + s.substring(e + 1)
            else -> "0." + "0".repeat(-e - 1) + s
        }
    } else {
        val mantissa = if (s.length == 1) s else "${s[0]}.${s.substring(1)}"
        val exp = if (e >= 0) "e+$e" else "e$e"
        mantissa + exp
    }
}

fun kilnToString(value: Any?): String = when (value) {
    null -> "null"
    is String -> value
    is Double -> kilnFormatNumber(value)
    is Int -> value.toString()
    is Boolean -> if (value) "true" else "false"
    is KilnError -> value.toString()
    is List<*> -> value.joinToString(",") { kilnToString(it) }
    else -> value.toString()
}

fun kilnStrictEq(a: Any?, b: Any?): Boolean {
    if (a is Double && b is Double) return a == b // unboxed IEEE 754: NaN != NaN, -0.0 == 0.0
    if (a is Int && b is Int) return a == b
    if (a is Int && b is Double) return a.toDouble() == b
    if (a is Double && b is Int) return a == b.toDouble()
    return a == b
}

fun kilnStrictNeq(a: Any?, b: Any?): Boolean = !kilnStrictEq(a, b)

fun kilnSameValueZero(a: Any?, b: Any?): Boolean {
    if (a is Double && b is Double) return (a.isNaN() && b.isNaN()) || a == b
    return kilnStrictEq(a, b)
}

fun <K> kilnNormalizeKey(key: K): K {
    @Suppress("UNCHECKED_CAST")
    if (key is Double && java.lang.Double.doubleToRawLongBits(key) == java.lang.Double.doubleToRawLongBits(-0.0)) {
        return 0.0 as K
    }
    return key
}

// ---------------------------------------------------------------------------
// Math & Number helpers matching JS
// ---------------------------------------------------------------------------

fun kilnNumberIsNaN(v: Double): Boolean = v.isNaN()
fun kilnNumberIsFinite(v: Double): Boolean = v.isFinite()
fun kilnNumberIsInteger(v: Double): Boolean = v.isFinite() && v == truncate(v)

fun kilnMathFloor(v: Double): Double = floor(v)
fun kilnMathCeil(v: Double): Double = ceil(v)
fun kilnMathRound(v: Double): Double {
    if (v.isNaN() || v.isInfinite() || v == 0.0) return v
    if (v >= -0.5 && v < 0.0) return -0.0
    if (v > 0.0 && v < 0.5) return 0.0
    val f = floor(v)
    if (f == v) return v
    return if (v - f >= 0.5) f + 1.0 else f
}
fun kilnMathAbs(v: Double): Double = abs(v)
fun kilnMathTrunc(v: Double): Double = truncate(v)
fun kilnMathMin(vararg values: Double): Double {
    if (values.isEmpty()) return Double.POSITIVE_INFINITY
    var acc = values[0]
    for (i in 1 until values.size) {
        val v = values[i]
        if (acc.isNaN() || v.isNaN()) return Double.NaN
        if (v < acc || (v == 0.0 && acc == 0.0 && java.lang.Double.doubleToRawLongBits(v) == java.lang.Double.doubleToRawLongBits(-0.0))) {
            acc = v
        }
    }
    return acc
}
fun kilnMathMax(vararg values: Double): Double {
    if (values.isEmpty()) return Double.NEGATIVE_INFINITY
    var acc = values[0]
    for (i in 1 until values.size) {
        val v = values[i]
        if (acc.isNaN() || v.isNaN()) return Double.NaN
        if (v > acc || (v == 0.0 && acc == 0.0 && java.lang.Double.doubleToRawLongBits(v) == 0L)) {
            acc = v
        }
    }
    return acc
}

// ---------------------------------------------------------------------------
// Clock API (injectable in tests)
// ---------------------------------------------------------------------------

interface KilnClock {
    fun now(): Double
    fun monotonicNow(): Double
}

@Volatile
private var customClock: KilnClock? = null

fun kilnSetClock(clock: KilnClock?) {
    customClock = clock
}

fun kilnResetClock() {
    customClock = null
}

fun kilnNow(): Double = customClock?.now() ?: System.currentTimeMillis().toDouble()

fun kilnMonotonicNow(): Double = customClock?.monotonicNow() ?: (System.nanoTime() / 1_000_000.0)

// ---------------------------------------------------------------------------
// Bidirectional AbortSignal / AbortController <-> Coroutine Cancellation
// ---------------------------------------------------------------------------

class KilnAbortSignal internal constructor() {
    private val abortedFlag = AtomicBoolean(false)
    @Volatile
    var reason: Any? = null
        private set
    private val listeners = CopyOnWriteArrayList<() -> Unit>()

    val aborted: Boolean
        get() = abortedFlag.get()

    internal fun triggerAbort(abortReason: Any? = null) {
        if (!abortedFlag.compareAndSet(false, true)) return
        reason = abortReason ?: "Aborted"
        for (listener in listeners) {
            listener()
        }
        listeners.clear()
    }

    fun addListener(listener: () -> Unit): () -> Unit {
        if (abortedFlag.get()) {
            listener()
            return {}
        }
        listeners.add(listener)
        if (abortedFlag.get()) {
            if (listeners.remove(listener)) listener()
            return {}
        }
        return { listeners.remove(listener) }
    }

    fun throwIfAborted() {
        if (aborted) {
            val msg = if (reason is String) reason as String else "Aborted"
            throw KilnAbortCancellationException(msg)
        }
    }
}

class KilnAbortController {
    val signal: KilnAbortSignal = KilnAbortSignal()
    fun abort(reason: Any? = null) {
        signal.triggerAbort(reason)
    }
}

suspend fun kilnDelay(ms: Double, signal: KilnAbortSignal? = null) {
    signal?.throwIfAborted()
    val millis = if (ms.isNaN() || ms <= 0.0) 0L else ms.toLong()
    if (signal == null) {
        coroutinesDelay(millis)
        return
    }
    kilnWithAbort(signal) {
        coroutinesDelay(millis)
    }
}

/**
 * Bidirectional cancellation:
 * - If [signal] aborts, the child coroutine running [block] is cancelled immediately.
 * - If the enclosing coroutine scope is cancelled, [block] is cancelled by structured concurrency.
 */
suspend fun <T> kilnWithAbort(signal: KilnAbortSignal, block: suspend () -> T): T {
    signal.throwIfAborted()
    return coroutineScope {
        val result = CompletableDeferred<T>()
        val job = launch(start = CoroutineStart.UNDISPATCHED) {
            try {
                result.complete(block())
            } catch (e: Throwable) {
                result.completeExceptionally(e)
            }
        }
        val unregister = signal.addListener {
            val msg = if (signal.reason is String) signal.reason as String else "Aborted"
            val cancelEx = KilnAbortCancellationException(msg)
            job.cancel(cancelEx)
            result.completeExceptionally(cancelEx)
        }
        try {
            result.await()
        } finally {
            unregister()
            if (job.isActive) job.cancel()
        }
    }
}

/**
 * Creates a [KilnAbortSignal] bound to the enclosing coroutine scope:
 * when the coroutine scope finishes or is cancelled, the signal is aborted.
 */
suspend fun <T> kilnWithScopeAbort(block: suspend (KilnAbortSignal) -> T): T {
    val controller = KilnAbortController()
    return try {
        coroutineScope {
            val parentJob = coroutineContext[Job]
            val handle = parentJob?.invokeOnCompletion {
                controller.abort("ScopeCancelled")
            }
            try {
                block(controller.signal)
            } finally {
                handle?.dispose()
            }
        }
    } finally {
        if (!controller.signal.aborted) {
            controller.abort()
        }
    }
}

sealed interface KilnSettledResult<out T> {
    val status: String
}

data class KilnSettledFulfilled<T>(
    val value: T,
    override val status: String = "fulfilled",
) : KilnSettledResult<T>

data class KilnSettledRejected(
    val reason: Any?,
    override val status: String = "rejected",
) : KilnSettledResult<Nothing>

suspend fun <T> kilnPromiseAll(tasks: List<suspend () -> T>): MutableList<T> {
    if (tasks.isEmpty()) return mutableListOf()
    return coroutineScope {
        val deferreds = tasks.map { task ->
            async(start = CoroutineStart.UNDISPATCHED) { task() }
        }
        try {
            deferreds.map { it.await() }.toMutableList()
        } catch (e: Throwable) {
            for (d in deferreds) {
                if (d.isActive) d.cancel()
            }
            throw e
        }
    }
}

suspend fun <T> kilnPromiseRace(tasks: List<suspend () -> T>): T {
    return coroutineScope {
        val winner = CompletableDeferred<T>()
        val jobs = tasks.map { task ->
            launch(start = CoroutineStart.UNDISPATCHED) {
                try {
                    val value = task()
                    winner.complete(value)
                } catch (e: Throwable) {
                    winner.completeExceptionally(e)
                }
            }
        }
        try {
            winner.await()
        } finally {
            for (job in jobs) {
                if (job.isActive) job.cancel()
            }
        }
    }
}

suspend fun <T> kilnPromiseAllSettled(tasks: List<suspend () -> T>): MutableList<KilnSettledResult<T>> {
    if (tasks.isEmpty()) return mutableListOf()
    return supervisorScope {
        val parentJob = coroutineContext[Job]
        val deferreds = tasks.map { task ->
            async(start = CoroutineStart.UNDISPATCHED) {
                try {
                    KilnSettledFulfilled(task())
                } catch (e: CancellationException) {
                    if (parentJob != null && !parentJob.isActive) throw e
                    KilnSettledRejected(kilnWrapHostError(e))
                } catch (e: Throwable) {
                    KilnSettledRejected(kilnWrapHostError(e))
                }
            }
        }
        deferreds.map { it.await() }.toMutableList()
    }
}

// ---------------------------------------------------------------------------
// Collections & String helpers matching JS semantics
// ---------------------------------------------------------------------------

fun <T> kilnArraySort(list: MutableList<T>, cmp: (T, T) -> Double): MutableList<T> {
    // Java Collections.sort uses TimSort (stable!)
    Collections.sort(list) { a, b ->
        val r = cmp(a, b)
        when {
            r.isNaN() || r == 0.0 -> 0
            r < 0.0 -> -1
            else -> 1
        }
    }
    return list
}

fun <T> kilnArraySlice(list: List<T>, start: Double? = null, end: Double? = null): MutableList<T> {
    val len = list.size
    val sRaw = start?.toInt() ?: 0
    val eRaw = end?.toInt() ?: len
    val from = (if (sRaw < 0) len + sRaw else sRaw).coerceIn(0, len)
    val to = (if (eRaw < 0) len + eRaw else eRaw).coerceIn(0, len)
    return if (from >= to) mutableListOf() else list.subList(from, to).toMutableList()
}

fun <T> kilnArrayJoin(list: List<T>, separator: String = ","): String =
    list.joinToString(separator) { if (it == null) "" else kilnToString(it) }

fun <K, V> kilnMapGet(map: Map<K, V>, key: K): V? = map[kilnNormalizeKey(key)]

fun <K, V> kilnMapSet(map: MutableMap<K, V>, key: K, value: V): MutableMap<K, V> {
    map[kilnNormalizeKey(key)] = value
    return map
}

fun <K, V> kilnMapHas(map: Map<K, V>, key: K): Boolean = map.containsKey(kilnNormalizeKey(key))

fun <K, V> kilnMapDelete(map: MutableMap<K, V>, key: K): Boolean {
    val k = kilnNormalizeKey(key)
    val had = map.containsKey(k)
    map.remove(k)
    return had
}

fun <T> kilnSetAdd(set: MutableSet<T>, value: T): MutableSet<T> {
    set.add(kilnNormalizeKey(value))
    return set
}

fun <T> kilnSetHas(set: Set<T>, value: T): Boolean = set.contains(kilnNormalizeKey(value))

fun <T> kilnSetDelete(set: MutableSet<T>, value: T): Boolean = set.remove(kilnNormalizeKey(value))

fun kilnStringSlice(s: String, start: Double? = null, end: Double? = null): String {
    val len = s.length
    val sRaw = start?.toInt() ?: 0
    val eRaw = end?.toInt() ?: len
    val from = (if (sRaw < 0) len + sRaw else sRaw).coerceIn(0, len)
    val to = (if (eRaw < 0) len + eRaw else eRaw).coerceIn(0, len)
    return if (from >= to) "" else s.substring(from, to)
}

fun kilnStringSplit(s: String, sep: String): MutableList<String> {
    if (sep.isEmpty()) return s.map { it.toString() }.toMutableList()
    return s.split(sep).toMutableList()
}
