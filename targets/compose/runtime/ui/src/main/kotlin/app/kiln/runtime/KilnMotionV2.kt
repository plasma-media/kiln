package app.kiln.runtime

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.AnimationVector4D
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.TargetBasedAnimation
import androidx.compose.animation.core.TwoWayConverter
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.graphics.colorspace.ColorSpaces
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.withContext

/**
 * Stock Compose Animation layer preserving CSS Transitions & Keyframes semantics:
 * - Uses Compose [Easing] (`CubicBezierEasing`, `LinearEasing`), [Animatable], [TargetBasedAnimation], and [tween].
 * - Preserves CSS Transitions reversing shortening factor & negative delay via [KilnReversingTrack].
 * - Preserves CSS `@keyframes` `fill-mode: backwards | forwards | both | none` with `delay`, `direction`,
 *   `iterations` and `paused` via [KilnKeyframesTrack].
 * - Whether something moves is up to the screen, as on the web: `prefers-reduced-motion` is only the
 *   source of `@media`, and the "remove animations" setting of Android does not end them by itself.
 */

enum class KilnAnimDirection { Normal, Reverse, Alternate, AlternateReverse }
enum class KilnAnimFill { None, Forwards, Backwards, Both }

private object KilnFullMotion : MotionDurationScale {
    override val scaleFactor = 1f
}

/**
 * With "animator duration scale" 0 the frame clock of Compose ends every animation at once, which
 * would decide for the screen. Such an animation keeps its own time; another scale is only a speed
 * and stays.
 */
internal suspend fun <T> kilnAtFullMotion(block: suspend () -> T): T =
    if (currentCoroutineContext()[MotionDurationScale]?.scaleFactor == 0f) withContext(KilnFullMotion) { block() }
    else block()

/**
 * Premultiplied sRGB [TwoWayConverter] matching CSS Color 4 transition interpolation.
 */
val KilnPremultipliedColorConverter: TwoWayConverter<Color, AnimationVector4D> = TwoWayConverter(
    convertToVector = { color ->
        val c = color.convert(ColorSpaces.Srgb)
        AnimationVector4D(c.red * c.alpha, c.green * c.alpha, c.blue * c.alpha, c.alpha)
    },
    convertFromVector = { v ->
        val a = v.v4.coerceIn(0f, 1f)
        if (a <= 0f) Color.Transparent
        else Color(
            red = (v.v1 / a).coerceIn(0f, 1f),
            green = (v.v2 / a).coerceIn(0f, 1f),
            blue = (v.v3 / a).coerceIn(0f, 1f),
            alpha = a,
        )
    },
)

/**
 * CSS Transition track built on stock Compose [TargetBasedAnimation] + [tween] + [Easing],
 * implementing CSS Transitions §3.1 reversing shortening factor and negative delay.
 */
class KilnReversingTrack<T, V : AnimationVector>(
    initial: T,
    private val converter: TwoWayConverter<T, V>,
) {
    private data class Active<T, V : AnimationVector>(
        val from: T,
        val to: T,
        val reverseTarget: T,
        val factor: Double,
        val startMs: Double,
        val durationMs: Double,
        val delayMs: Double,
        val easing: Easing,
        val animation: TargetBasedAnimation<T, V>,
    ) {
        val endMs: Double get() = startMs + delayMs + durationMs

        fun easedProgress(nowMs: Double): Double {
            val elapsed = nowMs - startMs - delayMs
            return when {
                elapsed <= 0.0 -> 0.0
                durationMs <= 0.0 -> 1.0
                else -> easing.transform((elapsed / durationMs).coerceIn(0.0, 1.0).toFloat()).toDouble()
            }
        }

        fun valueAt(nowMs: Double): T {
            val elapsed = nowMs - startMs - delayMs
            return when {
                elapsed <= 0.0 -> from
                elapsed >= durationMs || durationMs <= 0.0 -> to
                else -> animation.getValueFromNanos((elapsed * 1_000_000.0).roundToLong())
            }
        }
    }

    var target: T = initial
        private set

    private var active: Active<T, V>? = null

    fun isRunning(nowMs: Double): Boolean = active?.let { nowMs < it.endMs } ?: false

    fun sample(nowMs: Double): T = active?.takeIf { nowMs < it.endMs }?.valueAt(nowMs) ?: target

    /**
     * Updates the transition target at [nowMs]. Returns the adjusted `(durationMs, delayMs)`
     * to drive a Compose [Animatable], or `null` when snapped immediately.
     */
    fun update(
        nextTarget: T,
        durationMs: Double?,
        delayMs: Double = 0.0,
        easing: Easing = KilnEase,
        nowMs: Double,
    ): Pair<Double, Double>? {
        if (durationMs == null) {
            target = nextTarget
            active = null
            return null
        }
        if (nextTarget == target) return null

        val from = sample(nowMs)
        val previous = active?.takeIf { nowMs < it.endMs }
        val reverses = previous != null && nextTarget == previous.reverseTarget
        val factor = if (reverses) {
            abs(previous.easedProgress(nowMs) * previous.factor + 1.0 - previous.factor).coerceAtMost(1.0)
        } else 1.0

        val adjDuration = durationMs * factor
        val adjDelay = if (delayMs < 0.0) delayMs * factor else delayMs
        target = nextTarget

        if (from == nextTarget || adjDuration + adjDelay <= 0.0) {
            active = null
            return null
        }

        val durInt = adjDuration.roundToInt().coerceAtLeast(1)
        val anim = TargetBasedAnimation(
            animationSpec = tween(durationMillis = durInt, delayMillis = 0, easing = easing),
            typeConverter = converter,
            initialValue = from,
            targetValue = nextTarget,
        )
        active = Active(
            from = from,
            to = nextTarget,
            reverseTarget = if (reverses) previous.to else from,
            factor = factor,
            startMs = nowMs,
            durationMs = adjDuration,
            delayMs = adjDelay,
            easing = easing,
            animation = anim,
        )
        return adjDuration to adjDelay
    }

    fun cancel(nowMs: Double) {
        active = null
    }
}

/**
 * Composable helper backed by stock Compose [Animatable] with CSS reversing shortening
 * and negative delay support. Callers read `state.value` inside `graphicsLayer {}` / `drawBehind {}`
 * for zero recompositions per animation frame.
 */
@Composable
fun rememberKilnFloatTransition(
    targetValue: Float,
    durationMs: Int,
    delayMs: Int = 0,
    easing: Easing = KilnEase,
    startingValue: Float? = null,
): State<Float> {
    val initial = startingValue ?: targetValue
    val animatable = remember { Animatable(initial) }
    val track = remember { KilnReversingTrack(initial, Float.VectorConverter) }

    // As in CSS, a change of timing alone does not restart a running transition.
    val duration by rememberUpdatedState(durationMs)
    val delayed by rememberUpdatedState(delayMs)
    val curve by rememberUpdatedState(easing)
    LaunchedEffect(targetValue) {
        val durationMs = duration
        val delayMs = delayed
        val easing = curve
        val nowMs = withFrameNanos { it / 1_000_000.0 }
        val timing = track.update(
            nextTarget = targetValue,
            durationMs = if (durationMs > 0) durationMs.toDouble() else null,
            delayMs = delayMs.toDouble(),
            easing = easing,
            nowMs = nowMs,
        )
        if (timing == null) {
            animatable.snapTo(targetValue)
        } else {
            val (adjDur, adjDelay) = timing
            if (adjDelay >= 0.0) {
                kilnAtFullMotion {
                    animatable.animateTo(
                        targetValue = targetValue,
                        animationSpec = tween(
                            durationMillis = adjDur.roundToInt().coerceAtLeast(1),
                            delayMillis = adjDelay.roundToInt(),
                            easing = easing,
                        ),
                    )
                }
            } else {
                // Negative CSS delay: start mid-curve at -adjDelay using Compose TargetBasedAnimation
                while (true) {
                    val t = withFrameNanos { it / 1_000_000.0 }
                    animatable.snapTo(track.sample(t))
                    if (!track.isRunning(t)) break
                }
            }
        }
    }
    return animatable.asState()
}

/**
 * A length in motion between lengths and percentages: `calc(x dp + y * 100%)`. One property in CSS, so a
 * change of either part restarts both from where they are.
 */
@Composable
fun rememberKilnCalcTransition(
    targetValue: Offset,
    durationMs: Int,
    delayMs: Int = 0,
    easing: Easing = KilnEase,
    startingValue: Offset? = null,
): State<Offset> {
    val initial = startingValue ?: targetValue
    val animatable = remember { Animatable(initial, Offset.VectorConverter) }
    val track = remember { KilnReversingTrack(initial, Offset.VectorConverter) }

    // As in CSS, a change of timing alone does not restart a running transition.
    val duration by rememberUpdatedState(durationMs)
    val delayed by rememberUpdatedState(delayMs)
    val curve by rememberUpdatedState(easing)
    LaunchedEffect(targetValue) {
        val durationMs = duration
        val delayMs = delayed
        val easing = curve
        val nowMs = withFrameNanos { it / 1_000_000.0 }
        val timing = track.update(
            nextTarget = targetValue,
            durationMs = if (durationMs > 0) durationMs.toDouble() else null,
            delayMs = delayMs.toDouble(),
            easing = easing,
            nowMs = nowMs,
        )
        if (timing == null) {
            animatable.snapTo(targetValue)
        } else {
            val (adjDur, adjDelay) = timing
            if (adjDelay >= 0.0) {
                kilnAtFullMotion {
                    animatable.animateTo(
                        targetValue = targetValue,
                        animationSpec = tween(
                            durationMillis = adjDur.roundToInt().coerceAtLeast(1),
                            delayMillis = adjDelay.roundToInt(),
                            easing = easing,
                        ),
                    )
                }
            } else {
                // Negative CSS delay: start mid-curve at -adjDelay using Compose TargetBasedAnimation
                while (true) {
                    val t = withFrameNanos { it / 1_000_000.0 }
                    animatable.snapTo(track.sample(t))
                    if (!track.isRunning(t)) break
                }
            }
        }
    }
    return animatable.asState()
}

@Composable
fun rememberKilnDpTransition(
    targetValue: Dp,
    durationMs: Int,
    delayMs: Int = 0,
    easing: Easing = KilnEase,
    startingValue: Dp? = null,
): State<Dp> {
    val state = rememberKilnFloatTransition(
        targetValue = targetValue.value,
        durationMs = durationMs,
        delayMs = delayMs,
        easing = easing,
        startingValue = startingValue?.value,
    )
    return remember(state) {
        object : State<Dp> {
            override val value: Dp get() = state.value.dp
        }
    }
}

@Composable
fun rememberKilnColorTransition(
    targetValue: Color,
    durationMs: Int,
    delayMs: Int = 0,
    easing: Easing = KilnEase,
    startingValue: Color? = null,
): State<Color> {
    val initial = startingValue ?: targetValue
    val animatable = remember { Animatable(initial, KilnPremultipliedColorConverter) }
    val track = remember { KilnReversingTrack(initial, KilnPremultipliedColorConverter) }

    // As in CSS, a change of timing alone does not restart a running transition.
    val duration by rememberUpdatedState(durationMs)
    val delayed by rememberUpdatedState(delayMs)
    val curve by rememberUpdatedState(easing)
    LaunchedEffect(targetValue) {
        val durationMs = duration
        val delayMs = delayed
        val easing = curve
        val nowMs = withFrameNanos { it / 1_000_000.0 }
        val timing = track.update(
            nextTarget = targetValue,
            durationMs = if (durationMs > 0) durationMs.toDouble() else null,
            delayMs = delayMs.toDouble(),
            easing = easing,
            nowMs = nowMs,
        )
        if (timing == null) {
            animatable.snapTo(targetValue)
        } else {
            val (adjDur, adjDelay) = timing
            if (adjDelay >= 0.0) {
                kilnAtFullMotion {
                    animatable.animateTo(
                        targetValue = targetValue,
                        animationSpec = tween(
                            durationMillis = adjDur.roundToInt().coerceAtLeast(1),
                            delayMillis = adjDelay.roundToInt(),
                            easing = easing,
                        ),
                    )
                }
            } else {
                while (true) {
                    val t = withFrameNanos { it / 1_000_000.0 }
                    animatable.snapTo(track.sample(t))
                    if (!track.isRunning(t)) break
                }
            }
        }
    }
    return animatable.asState()
}

/**
 * CSS `@keyframes` track built on Compose [Easing] and [TwoWayConverter], preserving
 * `fill-mode: backwards | forwards | both | none` across `delay`, `direction`, `iterations`,
 * and `paused`.
 */
class KilnKeyframesTrack<T, V : AnimationVector>(
    keyframes: Map<Double, T>,
    private val underlying: T,
    private val durationMs: Double,
    private val delayMs: Double = 0.0,
    private val easing: Easing = KilnEase,
    private val iterations: Double = 1.0,
    private val direction: KilnAnimDirection = KilnAnimDirection.Normal,
    private val fill: KilnAnimFill = KilnAnimFill.None,
    private val converter: TwoWayConverter<T, V>,
) {
    private val frames = (mapOf(0.0 to underlying, 1.0 to underlying) + keyframes).toSortedMap()

    init {
        require(keyframes.keys.all { it in 0.0..1.0 })
        require(iterations >= 0.0)
    }

    private var elapsedMs = 0.0
    private var lastTimeMs: Double? = null
    private var paused = false

    fun update(nowMs: Double, paused: Boolean = false) {
        lastTimeMs?.let { if (!this.paused) elapsedMs += nowMs - it }
        this.paused = paused
        lastTimeMs = nowMs
    }

    fun isRunning(): Boolean =
        iterations == Double.POSITIVE_INFINITY || elapsedMs < delayMs + durationMs * iterations

    fun sample(): T? {
        val position = kilnAnimationPosition(
            elapsedMs, delayMs, durationMs, iterations, direction, fill,
        ) ?: return null

        val lower = frames.headMap(position).let { if (it.isEmpty()) 0.0 else it.lastKey() }
        val upper = frames.tailMap(position).firstKey()
        val from = frames.getValue(lower)
        val to = frames.getValue(upper)
        if (position == upper || upper == lower) return to

        val segmentProgress = ((position - lower) / (upper - lower)).coerceIn(0.0, 1.0).toFloat()
        val eased = easing.transform(segmentProgress)
        val segAnim = TargetBasedAnimation(
            animationSpec = tween(durationMillis = 1000, easing = LinearEasing),
            typeConverter = converter,
            initialValue = from,
            targetValue = to,
        )
        return segAnim.getValueFromNanos((eased * 1_000_000_000.0).roundToLong())
    }
}

/** Position inside one `@keyframes` iteration in `0..1`, or null while the animation has no effect. */
internal fun kilnAnimationPosition(
    elapsedMs: Double,
    delayMs: Double,
    durationMs: Double,
    iterations: Double,
    direction: KilnAnimDirection,
    fill: KilnAnimFill,
): Double? {
    val activeTime = elapsedMs - delayMs
    val running = iterations == Double.POSITIVE_INFINITY || elapsedMs < delayMs + durationMs * iterations
    val after = !running
    val before = !after && activeTime < 0.0
    if (before && fill != KilnAnimFill.Backwards && fill != KilnAnimFill.Both) return null
    if (after && fill != KilnAnimFill.Forwards && fill != KilnAnimFill.Both) return null

    val overall = when {
        before -> 0.0
        after -> iterations
        durationMs == 0.0 -> 0.0
        else -> activeTime / durationMs
    }
    val lastWhole = after && overall > 0.0 && overall == floor(overall)
    val index = floor(overall) - if (lastWhole) 1.0 else 0.0
    val local = if (lastWhole) 1.0 else overall - floor(overall)
    val odd = index % 2.0 == 1.0
    val reversed = direction == KilnAnimDirection.Reverse ||
        (direction == KilnAnimDirection.Alternate && odd) ||
        (direction == KilnAnimDirection.AlternateReverse && !odd)
    return if (reversed) 1.0 - local else local
}

data class KilnAnimationSpec(
    val active: Boolean,
    val durationMs: Int,
    val delayMs: Int,
    val easing: Easing,
    val iterations: Float,
    val direction: KilnAnimDirection,
    val fill: KilnAnimFill,
)

/**
 * Time of one running `@keyframes` animation. Every animated property samples it where the value is
 * used, so that opacity, transform and colour are read in the draw phase.
 */
class KilnAnimationClock internal constructor(initial: KilnAnimationSpec) {
    internal var spec by mutableStateOf(initial)
    internal var elapsedMs by mutableDoubleStateOf(0.0)

    private fun <T> sample(underlying: T, stops: Array<out Pair<Float, T>>, mix: (T, T, Float) -> T): T {
        val current = spec
        if (!current.active) return underlying
        val at = kilnAnimationPosition(
            elapsedMs, current.delayMs.toDouble(), current.durationMs.toDouble(),
            current.iterations.toDouble(), current.direction, current.fill,
        )?.toFloat() ?: return underlying
        // Missing 0% and 100% keyframes take the underlying value.
        var fromOffset = 0f
        var from = underlying
        var toOffset = 1f
        var to = underlying
        for ((offset, value) in stops) {
            if (offset < at && offset >= fromOffset) {
                fromOffset = offset
                from = value
            }
            if (offset >= at && offset <= toOffset) {
                toOffset = offset
                to = value
            }
        }
        if (at >= toOffset || toOffset <= fromOffset) return to
        val progress = ((at - fromOffset) / (toOffset - fromOffset)).coerceIn(0f, 1f)
        return mix(from, to, current.easing.transform(progress))
    }

    fun float(underlying: Float, vararg stops: Pair<Float, Float>): Float =
        sample(underlying, stops) { from, to, progress -> from + (to - from) * progress }

    fun color(underlying: Color, vararg stops: Pair<Float, Color>): Color =
        sample(underlying, stops) { from, to, progress ->
            val a = KilnPremultipliedColorConverter.convertToVector(from)
            val b = KilnPremultipliedColorConverter.convertToVector(to)
            KilnPremultipliedColorConverter.convertFromVector(
                AnimationVector4D(
                    a.v1 + (b.v1 - a.v1) * progress,
                    a.v2 + (b.v2 - a.v2) * progress,
                    a.v3 + (b.v3 - a.v3) * progress,
                    a.v4 + (b.v4 - a.v4) * progress,
                ),
            )
        }
}

/** Runs the time of a CSS animation while its name is applied; removing the name restarts it later. */
@Composable
fun rememberKilnAnimationClock(
    active: Boolean,
    durationMs: Int,
    delayMs: Int = 0,
    easing: Easing = KilnEase,
    iterations: Float = 1f,
    direction: KilnAnimDirection = KilnAnimDirection.Normal,
    fill: KilnAnimFill = KilnAnimFill.None,
    paused: Boolean = false,
): KilnAnimationClock {
    val spec = KilnAnimationSpec(active, durationMs, delayMs, easing, iterations, direction, fill)
    val clock = remember { KilnAnimationClock(spec) }
    SideEffect { clock.spec = spec }
    LaunchedEffect(clock, active, paused, durationMs, delayMs, iterations) {
        if (!active) {
            clock.elapsedMs = 0.0
            return@LaunchedEffect
        }
        if (paused) return@LaunchedEffect
        val end = delayMs + durationMs.toDouble() * iterations.toDouble()
        val infinite = iterations == Float.POSITIVE_INFINITY
        if (infinite && durationMs <= 0) return@LaunchedEffect
        val started = clock.elapsedMs
        val frameNanos: suspend () -> Long = {
            if (infinite) withInfiniteAnimationFrameNanos { it } else withFrameNanos { it }
        }
        val first = frameNanos()
        while (infinite || clock.elapsedMs < end) {
            clock.elapsedMs = started + (frameNanos() - first) / 1_000_000.0
        }
    }
    return clock
}
