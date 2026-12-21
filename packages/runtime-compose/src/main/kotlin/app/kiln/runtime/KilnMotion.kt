package app.kiln.runtime

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.colorspace.ColorSpaces
import kotlin.math.abs
import kotlin.math.floor

/** CSS time is in milliseconds. The caller samples all tracks with the same monotonic clock. */
data class KilnTiming(val duration: Double, val delay: Double = 0.0, val easing: KilnEasing = KilnEasing.Ease) {
    init {
        require(duration.isFinite() && duration >= 0 && delay.isFinite())
    }
}

data class KilnEasing(val x1: Double, val y1: Double, val x2: Double, val y2: Double) {
    init {
        require(x1 in 0.0..1.0 && x2 in 0.0..1.0 && y1.isFinite() && y2.isFinite())
    }

    fun sample(progress: Double): Double {
        if (progress <= 0 || progress >= 1 || (x1 == y1 && x2 == y2)) return progress
        fun cubic(t: Double, a: Double, b: Double): Double {
            val u = 1 - t
            return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
        }
        var lo = 0.0
        var hi = 1.0
        repeat(24) {
            val mid = (lo + hi) / 2
            if (cubic(mid, x1, x2) < progress) lo = mid else hi = mid
        }
        return cubic((lo + hi) / 2, y1, y2)
    }

    companion object {
        val Linear = KilnEasing(0.0, 0.0, 1.0, 1.0)
        val Ease = KilnEasing(0.25, 0.1, 0.25, 1.0)
        val EaseIn = KilnEasing(0.42, 0.0, 1.0, 1.0)
        val EaseOut = KilnEasing(0.0, 0.0, 0.58, 1.0)
        val EaseInOut = KilnEasing(0.42, 0.0, 0.58, 1.0)
    }
}

fun interpolateNumber(from: Double, to: Double, fraction: Double): Double = from + (to - from) * fraction

fun interpolateColor(from: Color, to: Color, fraction: Double): Color {
    val a = from.convert(ColorSpaces.Srgb)
    val b = to.convert(ColorSpaces.Srgb)
    val alpha = interpolateNumber(a.alpha.toDouble(), b.alpha.toDouble(), fraction)
    if (alpha <= 0) return Color.Transparent
    fun channel(from: Float, to: Float): Float =
        (interpolateNumber((from * a.alpha).toDouble(), (to * b.alpha).toDouble(), fraction) / alpha)
            .coerceIn(0.0, 1.0).toFloat()
    return Color(channel(a.red, b.red), channel(a.green, b.green), channel(a.blue, b.blue), alpha.coerceAtMost(1.0).toFloat())
}

fun interpolateLength(from: LayoutLength, to: LayoutLength, fraction: Double): LayoutLength {
    val fromZero = from.dp == 0.0 && (from.percent == null || from.percent == 0.0)
    val toZero = to.dp == 0.0 && (to.percent == null || to.percent == 0.0)
    require(fromZero || toZero || (from.percent == null) == (to.percent == null))
    return LayoutLength(interpolateNumber(from.dp, to.dp, fraction),
        if (from.percent == null && to.percent == null) null
        else interpolateNumber(from.percent ?: 0.0, to.percent ?: 0.0, fraction))
}

/** Transition track for one already-cascaded longhand. A track is owned by one mount. */
class KilnTransition<T>(initial: T, private val interpolate: (T, T, Double) -> T) {
    private data class Active<T>(
        val from: T, val to: T, val reverseTarget: T, val factor: Double, val start: Double, val timing: KilnTiming,
    ) {
        val end: Double get() = start + timing.delay + timing.duration
        fun progress(now: Double): Double {
            val elapsed = now - start - timing.delay
            return when {
                elapsed < 0 -> 0.0
                timing.duration == 0.0 -> 1.0
                else -> timing.easing.sample((elapsed / timing.duration).coerceAtMost(1.0))
            }
        }
    }

    private var destination = initial
    private var active: Active<T>? = null

    fun isRunning(now: Double): Boolean = active?.let { now < it.end } ?: false

    fun sample(now: Double): T = active?.takeIf { now < it.end }
        ?.let { interpolate(it.from, it.to, it.progress(now)) } ?: destination

    fun update(target: T, timing: KilnTiming?, now: Double, reducedMotion: Boolean = false) {
        if (reducedMotion || timing == null) {
            destination = target
            active = null
            return
        }
        if (target == destination) return
        val from = sample(now)
        val previous = active?.takeIf { now < it.end }
        val reverses = previous != null && target == previous.reverseTarget
        val factor = if (reverses) {
            abs(previous.progress(now) * previous.factor + 1 - previous.factor).coerceAtMost(1.0)
        } else 1.0
        val adjusted = timing.copy(duration = timing.duration * factor,
            delay = if (timing.delay < 0) timing.delay * factor else timing.delay)
        active = if (from == target || adjusted.duration + adjusted.delay <= 0) null else
            Active(from, target, if (reverses) previous.to else from, factor, now, adjusted)
        destination = target
    }
}

enum class KilnAnimationDirection { Normal, Reverse, Alternate, AlternateReverse }
enum class KilnAnimationFill { None, Forwards, Backwards, Both }

/** One property in a compiled keyframes rule. Null output means use the underlying style. */
class KilnAnimation<T>(
    keyframes: Map<Double, T>,
    private val underlying: T,
    private val timing: KilnTiming,
    private val iterations: Double = 1.0,
    private val direction: KilnAnimationDirection = KilnAnimationDirection.Normal,
    private val fill: KilnAnimationFill = KilnAnimationFill.None,
    private val interpolate: (T, T, Double) -> T,
) {
    private val frames = (mapOf(0.0 to underlying, 1.0 to underlying) + keyframes).toSortedMap()

    init {
        require(keyframes.keys.all { it in 0.0..1.0 })
        require(iterations >= 0)
    }

    private var elapsed = 0.0
    private var lastTime: Double? = null
    private var paused = false

    fun update(now: Double, paused: Boolean = false) {
        lastTime?.let { if (!this.paused) elapsed += now - it }
        this.paused = paused
        lastTime = now
    }

    fun isRunning(): Boolean = iterations == Double.POSITIVE_INFINITY || elapsed < timing.delay + timing.duration * iterations

    fun sample(reducedMotion: Boolean = false): T? {
        if (reducedMotion && iterations == Double.POSITIVE_INFINITY) return null
        val activeTime = elapsed - timing.delay
        val after = reducedMotion || !isRunning()
        val before = !after && activeTime < 0
        if (before && fill != KilnAnimationFill.Backwards && fill != KilnAnimationFill.Both) return null
        if (after && !reducedMotion && fill != KilnAnimationFill.Forwards && fill != KilnAnimationFill.Both) return null
        val overall = when {
            before -> 0.0
            after -> iterations
            timing.duration == 0.0 -> 0.0
            else -> activeTime / timing.duration
        }
        val lastWholeIteration = after && overall > 0 && overall == floor(overall)
        val index = floor(overall) - if (lastWholeIteration) 1 else 0
        val local = if (lastWholeIteration) 1.0 else overall - floor(overall)
        val odd = index % 2 == 1.0
        val reversed = direction == KilnAnimationDirection.Reverse ||
            direction == KilnAnimationDirection.Alternate && odd ||
            direction == KilnAnimationDirection.AlternateReverse && !odd
        val position = if (reversed) 1 - local else local
        val lower = frames.headMap(position).lastKeyOrNull() ?: 0.0
        val upper = frames.tailMap(position).firstKey()
        val from = frames.getValue(lower)
        val to = frames.getValue(upper)
        if (position == upper) return to
        return interpolate(from, to, timing.easing.sample((position - lower) / (upper - lower)))
    }
}

private fun <K, V> java.util.SortedMap<K, V>.lastKeyOrNull(): K? = if (isEmpty()) null else lastKey()

data class KilnPresenceFrame<T>(val key: Any, val value: T, val leaving: Boolean)

/** Keeps the slot in its previous layout position while the owner samples finite exit tracks. */
class KilnPresence<T> {
    private var frames = emptyList<KilnPresenceFrame<T>>()

    fun update(
        current: List<Pair<Any, T>>,
        keepLeaving: (Any, T) -> Boolean,
    ): List<KilnPresenceFrame<T>> {
        val byKey = current.toMap()
        require(byKey.size == current.size) { "Presence keys must be unique" }
        val next = current.map { (key, value) -> KilnPresenceFrame(key, value, false) }.toMutableList()
        for ((index, previous) in frames.withIndex()) {
            if (previous.key !in byKey && keepLeaving(previous.key, previous.value)) {
                next.add(index.coerceAtMost(next.size), previous.copy(leaving = true))
            }
        }
        frames = next
        return next
    }

    fun clear() {
        frames = emptyList()
    }
}

fun interpolateTransform(
    from: List<KilnTransform>, to: List<KilnTransform>, fraction: Double,
): List<KilnTransform> {
    fun identity(operations: List<KilnTransform>) = operations.map {
        when (it) {
            is KilnTransform.Translate -> KilnTransform.Translate(LayoutLength(), LayoutLength())
            is KilnTransform.Scale -> KilnTransform.Scale(1f)
            is KilnTransform.Rotate -> KilnTransform.Rotate(0f)
        }
    }
    val start = from.ifEmpty { identity(to) }
    val end = to.ifEmpty { identity(from) }
    require(start.size == end.size)
    fun lerp(x: Float, y: Float) = interpolateNumber(x.toDouble(), y.toDouble(), fraction).toFloat()
    return start.zip(end) { a, b ->
        when {
            a is KilnTransform.Translate && b is KilnTransform.Translate ->
                KilnTransform.Translate(interpolateLength(a.x, b.x, fraction), interpolateLength(a.y, b.y, fraction))
            a is KilnTransform.Scale && b is KilnTransform.Scale -> KilnTransform.Scale(lerp(a.x, b.x), lerp(a.y, b.y))
            a is KilnTransform.Rotate && b is KilnTransform.Rotate -> KilnTransform.Rotate(lerp(a.degrees, b.degrees))
            else -> error("Transform functions do not match")
        }
    }
}
