package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlin.coroutines.EmptyCoroutineContext
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay as coroutinesDelay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.yield
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.ContinuationInterceptor
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.coroutineContext
import java.math.BigDecimal
import java.math.BigInteger
import java.math.RoundingMode
import java.util.Collections
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.abs
import kotlin.random.Random
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sign
import kotlin.math.sqrt
import kotlin.math.truncate

/** Typed wrapper for any profile value thrown via TS `throw expr`. */
class KilnThrownException(val value: Any?) : RuntimeException(kilnErrorMessage(value))

/** Profile representation of JS `new Error(message)`. */
data class KilnError(val message: String, val name: String = "Error") {
    override fun toString(): String = "$name: $message"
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

fun kilnFormatNumber(n: Double): String = DoubleFormatter.toString(n)

/** `a[i]`, где отсутствие проверяется: как в JS, элемента нет и при дробном индексе. */
fun <T> kilnArrayGetOrNull(list: List<T>, index: Number): T? {
    val at = index.toDouble()
    return if (at >= 0 && at < list.size && at == kotlin.math.floor(at)) list[at.toInt()] else null
}

fun kilnConsoleLog(vararg parts: String) = println(parts.joinToString(" "))

fun kilnConsoleError(vararg parts: String) = System.err.println(parts.joinToString(" "))

/** Как `String([..])` в JS: пустые элементы дают пустую строку. */
private fun kilnJoinElements(items: List<Any?>): String =
    items.joinToString(",") { if (it == null) "" else kilnToString(it) }

fun kilnToString(value: Any?): String = when (value) {
    null -> "null"
    is String -> value
    is Double -> kilnFormatNumber(value)
    is Int -> value.toString()
    is Boolean -> if (value) "true" else "false"
    is KilnError -> value.toString()
    is List<*> -> kilnJoinElements(value)
    is Pair<*, *> -> kilnJoinElements(listOf(value.first, value.second))
    is Triple<*, *, *> -> kilnJoinElements(listOf(value.first, value.second, value.third))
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
fun kilnMathSign(v: Double): Double = when {
    v.isNaN() -> Double.NaN
    v == 0.0 -> v // preserves +0.0 and -0.0
    v > 0.0 -> 1.0
    else -> -1.0
}
fun kilnMathSqrt(v: Double): Double = sqrt(v)
fun kilnMathPow(base: Double, exponent: Double): Double {
    if (exponent.isNaN()) return Double.NaN
    if (exponent == 0.0) return 1.0
    if (base.isNaN()) return Double.NaN
    if (abs(base) == 1.0 && exponent.isInfinite()) return Double.NaN
    return base.pow(exponent)
}
fun kilnMathLog(v: Double): Double = ln(v)
fun kilnMathExp(v: Double): Double = exp(v)
private fun kilnToUint32(v: Double): Long {
    if (v.isNaN() || v.isInfinite() || v == 0.0) return 0L
    val t = truncate(v)
    var r = t % 4294967296.0
    if (r < 0.0) r += 4294967296.0
    val u = r.toLong()
    return if (u == 4294967296L) 0L else u
}

private fun kilnToInt32(v: Double): Int = kilnToUint32(v).toInt()

fun kilnMathClz32(v: Double): Double {
    val u = kilnToUint32(v).toInt()
    return Integer.numberOfLeadingZeros(u).toDouble()
}

private fun isJsWhitespace(ch: Char): Boolean = when (ch) {
    '\u0009', '\u000A', '\u000B', '\u000C', '\u000D', ' ',
    '\u00A0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003',
    '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009',
    '\u200A', '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF' -> true
    else -> false
}

fun kilnParseInt(s: String, radixArg: Double? = null): Double {
    var i = 0
    val len = s.length
    while (i < len && isJsWhitespace(s[i])) i++
    if (i >= len) return Double.NaN
    var sign = 1.0
    if (s[i] == '-') {
        sign = -1.0
        i++
    } else if (s[i] == '+') {
        i++
    }
    var r = if (radixArg == null) 0 else kilnToInt32(radixArg)
    var stripPrefix = true
    if (r != 0) {
        if (r < 2 || r > 36) return Double.NaN
        if (r != 16) stripPrefix = false
    } else {
        r = 10
    }
    if (stripPrefix && i + 1 < len && s[i] == '0' && (s[i + 1] == 'x' || s[i + 1] == 'X')) {
        r = 16
        i += 2
    }
    var acc = 0.0
    var hasDigit = false
    while (i < len) {
        val c = s[i]
        val d = when (c) {
            in '0'..'9' -> c - '0'
            in 'a'..'z' -> c - 'a' + 10
            in 'A'..'Z' -> c - 'A' + 10
            else -> -1
        }
        if (d < 0 || d >= r) break
        hasDigit = true
        acc = acc * r + d
        i++
    }
    if (!hasDigit) return Double.NaN
    return if (acc == 0.0 && sign < 0.0) -0.0 else sign * acc
}

fun kilnParseFloat(s: String): Double {
    var i = 0
    val len = s.length
    while (i < len && isJsWhitespace(s[i])) i++
    if (i >= len) return Double.NaN
    val start = i
    var sign = 1.0
    if (s[i] == '-') {
        sign = -1.0
        i++
    } else if (s[i] == '+') {
        i++
    }
    if (s.startsWith("Infinity", i)) return sign * Double.POSITIVE_INFINITY
    var hasDigits = false
    while (i < len && s[i] in '0'..'9') {
        hasDigits = true
        i++
    }
    if (i < len && s[i] == '.') {
        i++
        while (i < len && s[i] in '0'..'9') {
            hasDigits = true
            i++
        }
    }
    if (!hasDigits) return Double.NaN
    var end = i
    if (i < len && (s[i] == 'e' || s[i] == 'E')) {
        var j = i + 1
        if (j < len && (s[j] == '+' || s[j] == '-')) j++
        val expStart = j
        while (j < len && s[j] in '0'..'9') j++
        if (j > expStart) end = j
    }
    val sub = s.substring(start, end)
    return sub.toDoubleOrNull() ?: Double.NaN
}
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

/** `n.toFixed(d)`: точное двоичное значение, половина — от нуля. */
fun kilnToFixed(value: Double, digits: Double = 0.0): String {
    val d = if (digits.isNaN()) 0.0 else truncate(digits)
    if (d < 0.0 || d > 100.0) {
        throw KilnThrownException(KilnError("RangeError: toFixed() digits argument must be between 0 and 100"))
    }
    if (!value.isFinite() || abs(value) >= 1e21) return kilnFormatNumber(value)
    val text = BigDecimal(abs(value)).setScale(d.toInt(), RoundingMode.HALF_UP).toPlainString()
    return if (value < 0.0) "-$text" else text
}

private val kilnRadixLiteral = Regex("0([xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)")
private val kilnDecimalLiteral = Regex("[+-]?(([0-9]+(\\.[0-9]*)?|\\.[0-9]+)([eE][+-]?[0-9]+)?|Infinity)")

/** `Number(string)` по правилам JS; `toDouble()` принимает `1f` и `1d`, поэтому сначала форма. */
fun kilnNumber(value: String): Double {
    val s = value.trim { isJsWhitespace(it) }
    if (s.isEmpty()) return 0.0
    if (kilnRadixLiteral.matches(s)) {
        val radix = when (s[1]) { 'x', 'X' -> 16; 'b', 'B' -> 2; else -> 8 }
        return BigInteger(s.substring(2), radix).toDouble()
    }
    return if (kilnDecimalLiteral.matches(s)) s.toDouble() else Double.NaN
}

fun kilnNumber(value: Double): Double = value
fun kilnNumber(value: Int): Double = value.toDouble()
fun kilnNumber(value: Boolean): Double = if (value) 1.0 else 0.0

fun kilnMathRandom(): Double = Random.nextDouble()
fun kilnMathSin(v: Double): Double = StrictMath.sin(v)
fun kilnMathCos(v: Double): Double = StrictMath.cos(v)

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
// Timers API (injectable dispatcher in tests, like KilnClock)
// ---------------------------------------------------------------------------

@Volatile
private var customTimerDispatcher: CoroutineDispatcher? = null

fun kilnSetTimerDispatcher(dispatcher: CoroutineDispatcher?) {
    customTimerDispatcher = dispatcher
}

fun kilnResetTimerDispatcher() {
    customTimerDispatcher = null
}

/** P1-3: общее правило задержки — не конечное число, отрицательное или > 2147483647 → 0; дробное усекается. */
internal fun kilnTimerMillis(ms: Double): Long {
    if (ms.isNaN() || ms.isInfinite() || ms < 0.0 || ms > 2147483647.0) return 0L
    return ms.toLong()
}

/** P2-2: один счётчик id на все экземпляры [KilnTimers], чтобы id были уникальны на весь процесс. */
private val kilnTimerIdCounter = AtomicLong(0)

/**
 * Timer registry owned by one scope (component instance or `.ts` module).
 * Callbacks run on the scope dispatcher (else [Dispatchers.Main]); `ms` NaN/negative → 0,
 * fraction truncated; callbacks are never synchronous. `clear` tolerates unknown,
 * repeated and null ids; `clearTimeout`/`clearInterval` share `clear` like the browser.
 */
class KilnTimers(
    private val scope: CoroutineScope,
    private val onError: ((Throwable) -> Unit)? = null,
) {
    private val jobs = ConcurrentHashMap<Long, Job>()

    /** Размер реестра ожидающих таймеров (диагностика/тесты). */
    internal val pendingTimers: Int get() = jobs.size

    private fun dispatcher(): CoroutineDispatcher =
        customTimerDispatcher
            ?: scope.coroutineContext[ContinuationInterceptor] as? CoroutineDispatcher
            ?: Dispatchers.Main

    fun setTimeout(callback: () -> Unit, ms: Double = 0.0): Double {
        val id = kilnTimerIdCounter.incrementAndGet()
        // P2-1: LAZY-старт гарантирует, что jobs[id] записан до начала колбэка (гонка на
        // многопоточном диспетчере исключён); сработавший таймер удаляется из реестра до вызова.
        val job = scope.launch(context = dispatcher(), start = CoroutineStart.LAZY) {
            val millis = kilnTimerMillis(ms)
            if (millis > 0L) coroutinesDelay(millis)
            jobs.remove(id)
            runCallback(callback)
        }
        jobs[id] = job
        job.start()
        return id.toDouble()
    }

    fun setInterval(callback: () -> Unit, ms: Double = 0.0): Double {
        val id = kilnTimerIdCounter.incrementAndGet()
        jobs[id] = scope.launch(dispatcher()) {
            while (isActive) {
                // P1-1: каждая итерация обязана приостанавливаться; минимальный период 4 мс,
                // иначе нулевой/NaN/отрицательный интервал голодает поток диспетчера.
                val period = kilnTimerMillis(ms).coerceAtLeast(4L)
                coroutinesDelay(period)
                runCallback(callback)
                if (!isActive) break
            }
        }
        return id.toDouble()
    }

    fun clear(id: Double?) {
        if (id == null) return
        jobs.remove(id.toLong())?.cancel()
    }

    fun clearAll() {
        jobs.values.toList().forEach { it.cancel() }
        jobs.clear()
    }

    private fun runCallback(callback: () -> Unit) {
        try {
            callback()
        } catch (error: Throwable) {
            if (error is CancellationException) throw error
            val sink = onError
            if (sink != null) sink(error) else throw error
        }
    }
}

private val sharedKilnTimers by lazy { KilnTimers(CoroutineScope(SupervisorJob())) }

fun kilnSetTimeout(callback: () -> Unit, ms: Double = 0.0): Double = sharedKilnTimers.setTimeout(callback, ms)

fun kilnSetInterval(callback: () -> Unit, ms: Double = 0.0): Double = sharedKilnTimers.setInterval(callback, ms)

fun kilnClearTimer(id: Double?) = sharedKilnTimers.clear(id)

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
        if (millis == 0L) yield() else coroutinesDelay(millis)
        return
    }
    kilnWithAbort(signal) {
        if (millis == 0L) yield() else coroutinesDelay(millis)
    }
}

/**
 * Owner coroutine scope (screen or request) used to launch stored Promises (`Deferred`)
 * so they outlive the helper function that created them and cancel with the owner.
 * Uses [supervisorScope] so a handled rejection in a stored Deferred does not cancel
 * the owner scope or sibling coroutines.
 */
class KilnOwnerScope(val scope: CoroutineScope) : AbstractCoroutineContextElement(Key) {
    companion object Key : CoroutineContext.Key<KilnOwnerScope>
}

suspend fun <T> kilnWithOwnerScope(block: suspend () -> T): T = supervisorScope {
    withContext(KilnOwnerScope(this)) {
        block()
    }
}

/**
 * An async function called from a function or a handler which is not async: as in a browser it starts
 * at once, on the main thread of Android, and nothing cancels it. A failure nobody awaits is printed.
 */
private val kilnDetached by lazy {
    // A pure JVM has no main thread; there continuations stay where the awaited work ended.
    val main = runCatching { Dispatchers.Main.immediate.also { it.isDispatchNeeded(EmptyCoroutineContext) } }
    CoroutineScope(SupervisorJob() + main.getOrDefault(Dispatchers.Unconfined))
}

fun <T> kilnLaunchDetached(block: suspend () -> T): Deferred<T> {
    val result = kilnDetached.async(start = CoroutineStart.UNDISPATCHED) { block() }
    result.invokeOnCompletion { error ->
        if (error != null && error !is kotlin.coroutines.cancellation.CancellationException) error.printStackTrace()
    }
    return result
}

suspend fun <T> kilnLaunchDeferred(block: suspend () -> T): Deferred<T> {
    val owner = coroutineContext[KilnOwnerScope]?.scope ?: CoroutineScope(coroutineContext)
    return owner.async(start = CoroutineStart.UNDISPATCHED) { block() }
}

/**
 * Bidirectional cancellation:
 * - If [signal] aborts, the child coroutine running [block] (and any unawaited deferreds launched
 *   in its owner scope) is cancelled immediately.
 * - If the enclosing coroutine scope is cancelled, [block] is cancelled by structured concurrency.
 */
suspend fun <T> kilnWithAbort(signal: KilnAbortSignal, block: suspend () -> T): T {
    signal.throwIfAborted()
    return coroutineScope {
        val result = CompletableDeferred<T>()
        val job = launch(start = CoroutineStart.UNDISPATCHED) {
            try {
                val value = supervisorScope {
                    withContext(KilnOwnerScope(this)) {
                        block()
                    }
                }
                result.complete(value)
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
        supervisorScope {
            val parentJob = coroutineContext[Job]
            val handle = parentJob?.invokeOnCompletion {
                controller.abort("ScopeCancelled")
            }
            try {
                withContext(KilnOwnerScope(this)) {
                    block(controller.signal)
                }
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

suspend fun <T> kilnPromiseAllDeferred(deferreds: List<Deferred<T>>): MutableList<T> {
    if (deferreds.isEmpty()) return mutableListOf()
    val results = arrayOfNulls<Any?>(deferreds.size)
    val firstFailure = CompletableDeferred<Throwable>()
    return try {
        coroutineScope {
            for (idx in deferreds.indices) {
                val d = deferreds[idx]
                launch(start = CoroutineStart.UNDISPATCHED) {
                    try {
                        results[idx] = d.await()
                    } catch (e: Throwable) {
                        firstFailure.complete(e)
                        throw e
                    }
                }
            }
        }
        @Suppress("UNCHECKED_CAST")
        results.map { it as T }.toMutableList()
    } catch (e: Throwable) {
        val cancelled = mutableListOf<Deferred<T>>()
        for (d in deferreds) {
            if (d.isActive) {
                d.cancel()
                cancelled.add(d)
            }
        }
        if (cancelled.isNotEmpty()) {
            withContext(NonCancellable) {
                for (d in cancelled) d.join()
            }
        }
        throw if (firstFailure.isCompleted) firstFailure.getCompleted() else e
    }
}

suspend fun <T> kilnPromiseRaceDeferred(deferreds: List<Deferred<T>>): T {
    return coroutineScope {
        val winner = CompletableDeferred<T>()
        val jobs = deferreds.map { d ->
            launch(start = CoroutineStart.UNDISPATCHED) {
                try {
                    winner.complete(d.await())
                } catch (e: Throwable) {
                    winner.completeExceptionally(e)
                }
            }
        }
        try {
            winner.await()
        } finally {
            for (job in jobs) if (job.isActive) job.cancel()
            val cancelled = mutableListOf<Deferred<T>>()
            for (d in deferreds) {
                if (d.isActive) {
                    d.cancel()
                    cancelled.add(d)
                }
            }
            if (cancelled.isNotEmpty()) {
                withContext(NonCancellable) {
                    for (d in cancelled) d.join()
                }
            }
        }
    }
}

suspend fun <T> kilnPromiseAllSettledDeferred(deferreds: List<Deferred<T>>): MutableList<KilnSettledResult<T>> {
    if (deferreds.isEmpty()) return mutableListOf()
    val parentJob = coroutineContext[Job]
    val out = ArrayList<KilnSettledResult<T>>(deferreds.size)
    for (d in deferreds) {
        val item: KilnSettledResult<T> = try {
            KilnSettledFulfilled(d.await())
        } catch (e: CancellationException) {
            if (parentJob != null && !parentJob.isActive) throw e
            KilnSettledRejected(kilnWrapHostError(e))
        } catch (e: Throwable) {
            KilnSettledRejected(kilnWrapHostError(e))
        }
        out.add(item)
    }
    return out
}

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

/** Индекс массива как в JS: NaN → 0, дробь усекается, отрицательный — от конца, выход обрезается. */
private fun kilnRelativeIndex(value: Double, size: Int): Int {
    val t = if (value.isNaN()) 0.0 else truncate(value)
    return (if (t < 0.0) maxOf(size + t, 0.0) else minOf(t, size.toDouble())).toInt()
}

/** `items` — уже новый список: чтение того же массива в аргументах происходит до записи. */
fun <T> kilnArraySplice(list: MutableList<T>, start: Double?, count: Double?, items: List<T>): MutableList<T> {
    val from = kilnRelativeIndex(start ?: 0.0, list.size)
    val wanted = if (count == null || count.isNaN()) 0.0 else truncate(count)
    val removing = wanted.coerceIn(0.0, (list.size - from).toDouble()).toInt()
    val range = list.subList(from, from + removing)
    val removed = range.toMutableList()
    range.clear()
    list.addAll(from, items)
    return removed
}

fun <T> kilnArrayUnshift(list: MutableList<T>, items: List<T>): Double {
    list.addAll(0, items)
    return list.size.toDouble()
}

fun <T> kilnArrayReverse(list: MutableList<T>): MutableList<T> {
    list.reverse()
    return list
}

fun <T> kilnArrayFill(list: MutableList<T>, value: T, start: Double? = null, end: Double? = null): MutableList<T> {
    val from = kilnRelativeIndex(start ?: 0.0, list.size)
    val to = if (end == null) list.size else kilnRelativeIndex(end, list.size)
    for (i in from until to) list[i] = value
    return list
}

/** Длина `Array.from({ length }, …)`: NaN и отрицательная → 0. Список растёт по мере вызовов. */
inline fun <T> kilnArrayFrom(length: Double, map: (Int) -> T): MutableList<T> {
    val t = if (length.isNaN() || length < 0.0) 0.0 else truncate(length)
    if (t > 4294967295.0) throw KilnThrownException(KilnError("RangeError: Invalid array length"))
    val result = ArrayList<T>()
    var i = 0
    val size = t.toLong()
    while (i < size) {
        result.add(map(i))
        i++
    }
    return result
}

// Обход с индексом, как в JS: длина берётся на входе, ранний выход без лишних вызовов.
inline fun <T> kilnArrayFindIndex(list: List<T>, test: (Int, T) -> Boolean): Int {
    val size = list.size
    var i = 0
    while (i < size && i < list.size) {
        if (test(i, list[i])) return i
        i++
    }
    return -1
}

inline fun <T> kilnArrayFindLastIndex(list: List<T>, test: (Int, T) -> Boolean): Int {
    var i = list.size - 1
    while (i >= 0) {
        if (i < list.size && test(i, list[i])) return i
        i--
    }
    return -1
}

inline fun <T> kilnArrayFind(list: List<T>, test: (Int, T) -> Boolean): T? {
    var found: T? = null
    kilnArrayFindIndex(list) { i, item -> test(i, item).also { if (it) found = item } }
    return found
}

inline fun <T> kilnArrayFindLast(list: List<T>, test: (Int, T) -> Boolean): T? {
    var found: T? = null
    kilnArrayFindLastIndex(list) { i, item -> test(i, item).also { if (it) found = item } }
    return found
}

inline fun <T> kilnArraySome(list: List<T>, test: (Int, T) -> Boolean): Boolean = kilnArrayFindIndex(list, test) >= 0

inline fun <T> kilnArrayEvery(list: List<T>, test: (Int, T) -> Boolean): Boolean =
    kilnArrayFindIndex(list) { i, item -> !test(i, item) } < 0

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

fun <K, V> kilnMapGet(map: Map<K, V>, key: K?): V? = if (key == null) null else map[kilnNormalizeKey(key)]

fun <K, V, M : MutableMap<K, V>> kilnMapSet(map: M, key: K, value: V): M {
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

fun <T, S : MutableSet<T>> kilnSetAdd(set: S, value: T): S {
    set.add(kilnNormalizeKey(value))
    return set
}

/** `new Map(pairs)`: повторный ключ остаётся на месте и получает новое значение. */
fun <K, V> kilnMapOf(pairs: Iterable<Pair<K, V>>): LinkedHashMap<K, V> =
    LinkedHashMap<K, V>().also { map -> for ((key, value) in pairs) map[kilnNormalizeKey(key)] = value }

fun <T> kilnSetOf(values: Iterable<T>): LinkedHashSet<T> =
    values.mapTo(LinkedHashSet()) { kilnNormalizeKey(it) }

/** `new Set(text)`: элементы — кодовые точки, а не единицы UTF-16. */
fun kilnSetOfString(text: String): LinkedHashSet<String> = LinkedHashSet<String>().also { set ->
    var at = 0
    while (at < text.length) {
        val size = Character.charCount(text.codePointAt(at))
        set.add(text.substring(at, at + size))
        at += size
    }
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

fun kilnStringSubstring(s: String, start: Double, end: Double? = null): String {
    val len = s.length
    val sInt = if (start.isNaN()) 0 else start.toInt().coerceIn(0, len)
    val eInt = if (end == null) len else if (end.isNaN()) 0 else end.toInt().coerceIn(0, len)
    val from = minOf(sInt, eInt)
    val to = maxOf(sInt, eInt)
    return s.substring(from, to)
}

fun kilnStringSplit(s: String, sep: String, limit: Double? = null): MutableList<String> {
    val limLong = if (limit == null) Int.MAX_VALUE.toLong() else kilnToUint32(limit)
    if (limLong == 0L) return mutableListOf()
    val lim = limLong.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    if (sep.isEmpty()) {
        val count = minOf(s.length, lim)
        val out = ArrayList<String>(count)
        for (i in 0 until count) out.add(s[i].toString())
        return out
    }
    val parts = s.split(sep)
    return if (parts.size > lim) parts.subList(0, lim).toMutableList() else parts.toMutableList()
}

fun kilnStringTrim(s: String): String {
    var start = 0
    var end = s.length
    while (start < end && isJsWhitespace(s[start])) start++
    while (end > start && isJsWhitespace(s[end - 1])) end--
    return s.substring(start, end)
}

fun kilnStringTrimStart(s: String): String {
    var start = 0
    val end = s.length
    while (start < end && isJsWhitespace(s[start])) start++
    return s.substring(start, end)
}

fun kilnStringTrimEnd(s: String): String {
    var end = s.length
    while (end > 0 && isJsWhitespace(s[end - 1])) end--
    return s.substring(0, end)
}

fun kilnStringReplace(s: String, search: String, replacement: String): String {
    if (search.isEmpty()) return replacement + s
    val idx = s.indexOf(search)
    if (idx < 0) return s
    return s.substring(0, idx) + replacement + s.substring(idx + search.length)
}

fun kilnStringReplaceAll(s: String, search: String, replacement: String): String {
    if (search.isEmpty()) {
        val sb = StringBuilder(s.length + replacement.length * (s.length + 1))
        sb.append(replacement)
        for (i in s.indices) {
            sb.append(s[i])
            sb.append(replacement)
        }
        return sb.toString()
    }
    return s.replace(search, replacement)
}

fun kilnStringStartsWith(s: String, search: String, position: Double? = null): Boolean {
    val pos = if (position == null || position.isNaN()) 0 else position.toInt().coerceIn(0, s.length)
    return s.startsWith(search, startIndex = pos)
}

fun kilnStringEndsWith(s: String, search: String, endPosition: Double? = null): Boolean {
    val end = if (endPosition == null) s.length else if (endPosition.isNaN()) 0 else endPosition.toInt().coerceIn(0, s.length)
    val start = end - search.length
    if (start < 0) return false
    return s.regionMatches(start, search, 0, search.length)
}

fun kilnStringIncludes(s: String, search: String, position: Double? = null): Boolean {
    val pos = if (position == null || position.isNaN()) 0 else position.toInt().coerceIn(0, s.length)
    return s.indexOf(search, startIndex = pos) >= 0
}

fun kilnStringIndexOf(s: String, search: String, position: Double? = null): Double {
    val pos = if (position == null || position.isNaN()) 0 else position.toInt().coerceIn(0, s.length)
    return s.indexOf(search, startIndex = pos).toDouble()
}

fun kilnStringLastIndexOf(s: String, search: String, position: Double? = null): Double {
    if (position == null || position.isNaN()) return s.lastIndexOf(search).toDouble()
    val pos = position.toInt().coerceIn(0, s.length)
    return s.lastIndexOf(search, startIndex = pos).toDouble()
}

fun kilnStringPadStart(s: String, targetLength: Double, padString: String = " "): String {
    val target = if (targetLength.isNaN() || targetLength <= s.length) return s else targetLength.toInt()
    if (padString.isEmpty()) return s
    val needed = target - s.length
    val sb = StringBuilder(target)
    while (sb.length < needed) {
        val rem = needed - sb.length
        if (rem >= padString.length) sb.append(padString) else sb.append(padString, 0, rem)
    }
    sb.append(s)
    return sb.toString()
}

fun kilnStringPadEnd(s: String, targetLength: Double, padString: String = " "): String {
    val target = if (targetLength.isNaN() || targetLength <= s.length) return s else targetLength.toInt()
    if (padString.isEmpty()) return s
    val sb = StringBuilder(target)
    sb.append(s)
    while (sb.length < target) {
        val rem = target - sb.length
        if (rem >= padString.length) sb.append(padString) else sb.append(padString, 0, rem)
    }
    return sb.toString()
}

fun kilnStringAt(s: String, index: Double): String? {
    val raw = if (index.isNaN()) 0 else index.toInt()
    val idx = if (raw < 0) s.length + raw else raw
    return if (idx in 0 until s.length) s[idx].toString() else null
}

fun kilnStringRepeat(s: String, count: Double): String {
    // Как в JS: счётчик сначала усекается (-0.5 — это ноль), в тексте ошибки — исходное число.
    val whole = if (count.isNaN()) 0.0 else truncate(count)
    if (whole < 0.0 || whole.isInfinite()) {
        throw KilnThrownException(KilnError("Invalid count value: ${kilnFormatNumber(count)}", "RangeError"))
    }
    if (s.isEmpty() || whole == 0.0) return ""
    // Предел длины строки V8.
    if (whole * s.length > 536_870_888.0) throw KilnThrownException(KilnError("Invalid string length", "RangeError"))
    return s.repeat(whole.toInt())
}

/** Индекс единицы UTF-16 как в JS; -1 — вне строки. */
private fun kilnCharIndex(s: String, index: Double): Int {
    val t = if (index.isNaN()) 0.0 else truncate(index)
    return if (t >= 0.0 && t < s.length) t.toInt() else -1
}

fun kilnStringCharAt(s: String, index: Double = 0.0): String {
    val i = kilnCharIndex(s, index)
    return if (i < 0) "" else s[i].toString()
}

fun kilnStringCharCodeAt(s: String, index: Double = 0.0): Double {
    val i = kilnCharIndex(s, index)
    return if (i < 0) Double.NaN else s[i].code.toDouble()
}

/** `String.fromCharCode`: каждое число приводится к 16 битам (ToUint16). */
fun kilnStringFromCharCode(vararg codes: Double): String =
    String(CharArray(codes.size) { (kilnToUint32(codes[it]) and 0xFFFFL).toInt().toChar() })

private fun kilnUriError(): Nothing = throw KilnThrownException(KilnError("URIError: URI malformed"))

private const val KILN_URI_UNRESERVED = "-_.!~*'()"
private const val KILN_HEX = "0123456789ABCDEF"

/** `URLEncoder` не подходит: пробел там `+` и другой набор незакодированных знаков. */
fun kilnEncodeURIComponent(value: String): String = buildString {
    var i = 0
    while (i < value.length) {
        val ch = value[i]
        if (ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' || ch in KILN_URI_UNRESERVED) {
            append(ch)
            i++
            continue
        }
        if (ch.isLowSurrogate() || (ch.isHighSurrogate() && (i + 1 >= value.length || !value[i + 1].isLowSurrogate()))) kilnUriError()
        val end = i + if (ch.isHighSurrogate()) 2 else 1
        for (byte in value.substring(i, end).toByteArray(Charsets.UTF_8)) {
            val v = byte.toInt() and 0xFF
            append('%').append(KILN_HEX[v shr 4]).append(KILN_HEX[v and 15])
        }
        i = end
    }
}

private fun kilnUriByte(s: String, at: Int): Int {
    if (at + 2 >= s.length || s[at] != '%') kilnUriError()
    fun hex(c: Char): Int = when (c) {
        in '0'..'9' -> c - '0'
        in 'a'..'f' -> c - 'a' + 10
        in 'A'..'F' -> c - 'A' + 10
        else -> kilnUriError()
    }
    return hex(s[at + 1]) * 16 + hex(s[at + 2])
}

/** `+` остаётся плюсом; неверный, избыточный или суррогатный UTF-8 — URIError. */
fun kilnDecodeURIComponent(value: String): String = buildString {
    var i = 0
    while (i < value.length) {
        if (value[i] != '%') {
            append(value[i])
            i++
            continue
        }
        val first = kilnUriByte(value, i)
        i += 3
        if (first < 0x80) {
            append(first.toChar())
            continue
        }
        val extra = when (first) {
            in 0xC2..0xDF -> 1
            in 0xE0..0xEF -> 2
            in 0xF0..0xF4 -> 3
            else -> kilnUriError()
        }
        var code = first and (0x3F shr extra)
        repeat(extra) {
            val next = kilnUriByte(value, i)
            if (next and 0xC0 != 0x80) kilnUriError()
            code = (code shl 6) or (next and 0x3F)
            i += 3
        }
        val minimum = when (extra) { 1 -> 0x80; 2 -> 0x800; else -> 0x10000 }
        if (code < minimum || code > 0x10FFFF || code in 0xD800..0xDFFF) kilnUriError()
        appendCodePoint(code)
    }
}

fun kilnStringToLowerCase(s: String): String = s.lowercase(Locale.ROOT)
fun kilnStringToUpperCase(s: String): String = s.uppercase(Locale.ROOT)

fun kilnLocaleCompare(a: String, b: String): Double {
    val al = a.lowercase(Locale.ROOT)
    val bl = b.lowercase(Locale.ROOT)
    val cmpLower = al.compareTo(bl)
    if (cmpLower != 0) return if (cmpLower < 0) -1.0 else 1.0
    val cmpExact = a.compareTo(b)
    return when {
        cmpExact < 0 -> -1.0
        cmpExact > 0 -> 1.0
        else -> 0.0
    }
}

fun <T> kilnArrayAt(list: List<T>, index: Double): T? {
    val raw = if (index.isNaN()) 0 else index.toInt()
    val idx = if (raw < 0) list.size + raw else raw
    return if (idx in 0 until list.size) list[idx] else null
}

fun <T> kilnArrayIncludes(list: List<T>, value: T, fromIndex: Double? = null): Boolean {
    val len = list.size
    val raw = if (fromIndex == null || fromIndex.isNaN()) 0 else fromIndex.toInt()
    val start = (if (raw < 0) len + raw else raw).coerceAtLeast(0)
    for (i in start until len) {
        if (kilnSameValueZero(list[i], value)) return true
    }
    return false
}

fun <T> kilnArrayIndexOf(list: List<T>, value: T, fromIndex: Double? = null): Double {
    val len = list.size
    val raw = if (fromIndex == null || fromIndex.isNaN()) 0 else fromIndex.toInt()
    val start = (if (raw < 0) len + raw else raw).coerceAtLeast(0)
    for (i in start until len) {
        if (kilnStrictEq(list[i], value)) return i.toDouble()
    }
    return -1.0
}

fun <T> kilnArrayLastIndexOf(list: List<T>, value: T, fromIndex: Double? = null): Double {
    val len = list.size
    if (len == 0) return -1.0
    val raw = if (fromIndex == null) len - 1 else if (fromIndex.isNaN()) 0 else fromIndex.toInt()
    val start = (if (raw < 0) len + raw else raw).coerceAtMost(len - 1)
    for (i in start downTo 0) {
        if (kilnStrictEq(list[i], value)) return i.toDouble()
    }
    return -1.0
}

fun <T> kilnArrayToSorted(list: List<T>, cmp: (T, T) -> Double): MutableList<T> =
    kilnArraySort(list.toMutableList(), cmp)

fun <T> kilnArrayConcat(base: List<T>, vararg others: List<T>): MutableList<T> {
    val out = base.toMutableList()
    for (other in others) out.addAll(other)
    return out
}

fun <V> kilnObjectFromEntries(entries: Iterable<Pair<String, V>>): LinkedHashMap<String, V> {
    val out = LinkedHashMap<String, V>()
    for ((k, v) in entries) out[k] = v
    return out
}

fun <V> kilnObjectFromEntries(map: Map<String, V>): LinkedHashMap<String, V> {
    val out = LinkedHashMap<String, V>()
    for ((k, v) in map) out[k] = v
    return out
}

// ---------------------------------------------------------------------------
// Typed Schema JSON Decoder / Encoder (zero external dependencies, no payload leaks)
// ---------------------------------------------------------------------------

sealed interface KilnJsonResult<out T> {
    val ok: Boolean
}

data class KilnJsonOk<T>(val value: T, override val ok: Boolean = true) : KilnJsonResult<T>
data class KilnJsonErr(val error: String, override val ok: Boolean = false) : KilnJsonResult<Nothing>

class KilnJsonValidationException(val code: String) : RuntimeException(code)

sealed interface KilnJsonValue
data object KilnJsonNull : KilnJsonValue
data class KilnJsonBool(val value: Boolean) : KilnJsonValue
data class KilnJsonNum(val value: Double) : KilnJsonValue
data class KilnJsonStr(val value: String) : KilnJsonValue
data class KilnJsonArr(val items: List<KilnJsonValue>) : KilnJsonValue
data class KilnJsonObj(val fields: LinkedHashMap<String, KilnJsonValue>) : KilnJsonValue

private class KilnJsonParser(private val text: String) {
    private var pos = 0

    fun parse(): KilnJsonValue {
        skipWs()
        val v = parseValue()
        skipWs()
        if (pos != text.length) throw KilnJsonValidationException("invalid_json")
        return v
    }

    private fun skipWs() {
        while (pos < text.length) {
            val c = text[pos]
            if (c == ' ' || c == '\t' || c == '\n' || c == '\r') pos++ else break
        }
    }

    private fun parseValue(): KilnJsonValue {
        if (pos >= text.length) throw KilnJsonValidationException("invalid_json")
        return when (text[pos]) {
            '{' -> parseObject()
            '[' -> parseArray()
            '"' -> KilnJsonStr(parseString())
            't' -> {
                if (!text.startsWith("true", pos)) throw KilnJsonValidationException("invalid_json")
                pos += 4
                KilnJsonBool(true)
            }
            'f' -> {
                if (!text.startsWith("false", pos)) throw KilnJsonValidationException("invalid_json")
                pos += 5
                KilnJsonBool(false)
            }
            'n' -> {
                if (!text.startsWith("null", pos)) throw KilnJsonValidationException("invalid_json")
                pos += 4
                KilnJsonNull
            }
            '-', in '0'..'9' -> KilnJsonNum(parseNumber())
            else -> throw KilnJsonValidationException("invalid_json")
        }
    }

    private fun parseObject(): KilnJsonObj {
        pos++ // '{'
        val map = LinkedHashMap<String, KilnJsonValue>()
        skipWs()
        if (pos < text.length && text[pos] == '}') {
            pos++
            return KilnJsonObj(map)
        }
        while (true) {
            skipWs()
            if (pos >= text.length || text[pos] != '"') throw KilnJsonValidationException("invalid_json")
            val key = parseString()
            skipWs()
            if (pos >= text.length || text[pos] != ':') throw KilnJsonValidationException("invalid_json")
            pos++
            skipWs()
            map[key] = parseValue()
            skipWs()
            if (pos >= text.length) throw KilnJsonValidationException("invalid_json")
            when (text[pos]) {
                ',' -> pos++
                '}' -> {
                    pos++
                    return KilnJsonObj(map)
                }
                else -> throw KilnJsonValidationException("invalid_json")
            }
        }
    }

    private fun parseArray(): KilnJsonArr {
        pos++ // '['
        val list = ArrayList<KilnJsonValue>()
        skipWs()
        if (pos < text.length && text[pos] == ']') {
            pos++
            return KilnJsonArr(list)
        }
        while (true) {
            skipWs()
            list.add(parseValue())
            skipWs()
            if (pos >= text.length) throw KilnJsonValidationException("invalid_json")
            when (text[pos]) {
                ',' -> pos++
                ']' -> {
                    pos++
                    return KilnJsonArr(list)
                }
                else -> throw KilnJsonValidationException("invalid_json")
            }
        }
    }

    private fun parseString(): String {
        pos++ // '"'
        val sb = StringBuilder()
        while (pos < text.length) {
            val c = text[pos++]
            when (c) {
                '"' -> return sb.toString()
                '\\' -> {
                    if (pos >= text.length) throw KilnJsonValidationException("invalid_json")
                    when (val esc = text[pos++]) {
                        '"' -> sb.append('"')
                        '\\' -> sb.append('\\')
                        '/' -> sb.append('/')
                        'b' -> sb.append('\b')
                        'f' -> sb.append('\u000C')
                        'n' -> sb.append('\n')
                        'r' -> sb.append('\r')
                        't' -> sb.append('\t')
                        'u' -> {
                            if (pos + 4 > text.length) throw KilnJsonValidationException("invalid_json")
                            val hex = text.substring(pos, pos + 4)
                            val code = hex.toIntOrNull(16) ?: throw KilnJsonValidationException("invalid_json")
                            sb.append(code.toChar())
                            pos += 4
                        }
                        else -> throw KilnJsonValidationException("invalid_json")
                    }
                }
                else -> {
                    if (c.code < 0x20) throw KilnJsonValidationException("invalid_json")
                    sb.append(c)
                }
            }
        }
        throw KilnJsonValidationException("invalid_json")
    }

    private fun parseNumber(): Double {
        val start = pos
        if (text[pos] == '-') pos++
        if (pos >= text.length) throw KilnJsonValidationException("invalid_json")
        if (text[pos] == '0') {
            pos++
        } else if (text[pos] in '1'..'9') {
            while (pos < text.length && text[pos] in '0'..'9') pos++
        } else {
            throw KilnJsonValidationException("invalid_json")
        }
        if (pos < text.length && text[pos] == '.') {
            pos++
            if (pos >= text.length || text[pos] !in '0'..'9') throw KilnJsonValidationException("invalid_json")
            while (pos < text.length && text[pos] in '0'..'9') pos++
        }
        if (pos < text.length && (text[pos] == 'e' || text[pos] == 'E')) {
            pos++
            if (pos < text.length && (text[pos] == '+' || text[pos] == '-')) pos++
            if (pos >= text.length || text[pos] !in '0'..'9') throw KilnJsonValidationException("invalid_json")
            while (pos < text.length && text[pos] in '0'..'9') pos++
        }
        val num = text.substring(start, pos).toDoubleOrNull() ?: throw KilnJsonValidationException("invalid_json")
        if (!num.isFinite()) throw KilnJsonValidationException("invalid_json")
        return num
    }
}

fun <T> kilnJsonDecode(text: String, validate: (KilnJsonValue) -> T): KilnJsonResult<T> {
    val parsed = try {
        KilnJsonParser(text).parse()
    } catch (_: KilnJsonValidationException) {
        return KilnJsonErr("invalid_json")
    }
    return try {
        KilnJsonOk(validate(parsed))
    } catch (e: KilnJsonValidationException) {
        KilnJsonErr(e.code)
    }
}

fun kilnJsonExpectString(v: KilnJsonValue, path: String): String =
    (v as? KilnJsonStr)?.value ?: throw KilnJsonValidationException("expected_string:$path")

fun kilnJsonExpectNumber(v: KilnJsonValue, path: String): Double {
    val n = (v as? KilnJsonNum)?.value ?: throw KilnJsonValidationException("expected_number:$path")
    if (!n.isFinite()) throw KilnJsonValidationException("expected_number:$path")
    return n
}

fun kilnJsonExpectInt(v: KilnJsonValue, path: String): Int {
    val n = (v as? KilnJsonNum)?.value ?: throw KilnJsonValidationException("expected_int:$path")
    if (!n.isFinite() || n != truncate(n) || n < Int.MIN_VALUE.toDouble() || n > Int.MAX_VALUE.toDouble()) {
        throw KilnJsonValidationException("expected_int:$path")
    }
    return n.toInt()
}

fun kilnJsonExpectBoolean(v: KilnJsonValue, path: String): Boolean =
    (v as? KilnJsonBool)?.value ?: throw KilnJsonValidationException("expected_boolean:$path")

fun kilnJsonExpectObject(v: KilnJsonValue, path: String): LinkedHashMap<String, KilnJsonValue> =
    (v as? KilnJsonObj)?.fields ?: throw KilnJsonValidationException("expected_object:$path")

fun <T> kilnJsonExpectArray(v: KilnJsonValue, path: String, item: (KilnJsonValue, String) -> T): MutableList<T> {
    val arr = (v as? KilnJsonArr)?.items ?: throw KilnJsonValidationException("expected_array:$path")
    return arr.mapIndexed { i, el -> item(el, "$path[$i]") }.toMutableList()
}

fun <V> kilnJsonExpectDict(v: KilnJsonValue, path: String, item: (KilnJsonValue, String) -> V): LinkedHashMap<String, V> {
    val obj = kilnJsonExpectObject(v, path)
    val out = LinkedHashMap<String, V>()
    for ((k, valItem) in obj) {
        out[k] = item(valItem, "$path.$k")
    }
    return out
}

fun kilnJsonExpectField(obj: LinkedHashMap<String, KilnJsonValue>, field: String, path: String): KilnJsonValue =
    obj[field] ?: throw KilnJsonValidationException("missing_field:$path")

fun kilnJsonExpectLiteralStr(v: KilnJsonValue, expected: String, path: String): String {
    val s = (v as? KilnJsonStr)?.value
    if (s != expected) throw KilnJsonValidationException("expected_literal:$path")
    return s
}

fun kilnJsonExpectLiteralNum(v: KilnJsonValue, expected: Double, path: String): Double {
    val n = (v as? KilnJsonNum)?.value
    if (n != expected) throw KilnJsonValidationException("expected_literal:$path")
    return n
}

fun kilnJsonExpectLiteralBool(v: KilnJsonValue, expected: Boolean, path: String): Boolean {
    val b = (v as? KilnJsonBool)?.value
    if (b != expected) throw KilnJsonValidationException("expected_literal:$path")
    return b
}

fun kilnJsonQuoteString(s: String): String = buildString(s.length + 2) {
    append('"')
    for ((i, c) in s.withIndex()) {
        // Одиночный суррогат JS пишет экранированным, пару — как есть.
        val lone = (c.isHighSurrogate() && s.getOrNull(i + 1)?.isLowSurrogate() != true) ||
            (c.isLowSurrogate() && s.getOrNull(i - 1)?.isHighSurrogate() != true)
        if (lone) { append("\\u%04x".format(Locale.ROOT, c.code)); continue }
        when (c) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            '\b' -> append("\\b")
            '\u000C' -> append("\\f")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else -> if (c.code < 0x20) append("\\u%04x".format(Locale.ROOT, c.code)) else append(c)
        }
    }
    append('"')
}

fun kilnJsonEncodePrimitive(v: Any?): String = when (v) {
    null -> "null"
    is String -> kilnJsonQuoteString(v)
    is Boolean -> if (v) "true" else "false"
    is Int -> v.toString()
    is Double -> if (v.isFinite()) kilnFormatNumber(v) else "null"
    else -> kilnJsonQuoteString(kilnToString(v))
}

/** A name which code uses before the line that gives it a value: JavaScript allows that in a function. */
class KilnLater<T> {
    private var value: Any? = Unset
    private object Unset

    @Suppress("UNCHECKED_CAST")
    operator fun getValue(owner: Any?, property: kotlin.reflect.KProperty<*>): T {
        check(value !== Unset) { "${property.name} is used before it is initialized" }
        return value as T
    }

    operator fun setValue(owner: Any?, property: kotlin.reflect.KProperty<*>, next: T) {
        value = next
    }
}
