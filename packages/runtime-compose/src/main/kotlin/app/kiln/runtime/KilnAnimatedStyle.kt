package app.kiln.runtime

/** Resolved style of one keyed mount. A frame can feed the LayoutNode constructor directly. */
data class KilnStyleFrame(
    val layout: LayoutStyle = LayoutStyle(),
    val paint: KilnPaint = KilnPaint(),
    val text: KilnText? = null,
)

/** A generated longhand binding connects the timeline to the actual layout/paint/text values. */
class KilnLonghand<T>(
    val get: (KilnStyleFrame) -> T,
    val set: (KilnStyleFrame, T) -> KilnStyleFrame,
    val interpolate: (T, T, Double) -> T,
) {
    fun transition(timing: KilnTiming): KilnTransitionBinding<T> = KilnTransitionBinding(this, timing)

    fun animation(
        underlying: KilnStyleFrame,
        frames: Map<Double, T>,
        timing: KilnTiming,
        iterations: Double = 1.0,
        direction: KilnAnimationDirection = KilnAnimationDirection.Normal,
        fill: KilnAnimationFill = KilnAnimationFill.None,
    ): KilnAnimationBinding<T> = KilnAnimationBinding(this,
        KilnAnimation(frames, get(underlying), timing, iterations, direction, fill, interpolate))
}

class KilnTransitionBinding<T> internal constructor(
    private val longhand: KilnLonghand<T>,
    timing: KilnTiming,
) {
    var timing: KilnTiming? = timing
    private var transition: KilnTransition<T>? = null

    internal fun update(from: KilnStyleFrame, to: KilnStyleFrame, now: Double, reduced: Boolean) {
        val track = transition ?: KilnTransition(longhand.get(from), longhand.interpolate).also { transition = it }
        track.update(longhand.get(to), timing, now, reduced)
    }

    internal fun apply(frame: KilnStyleFrame, now: Double): KilnStyleFrame {
        val track = transition?.takeIf { it.isRunning(now) } ?: return frame
        return longhand.set(frame, track.sample(now))
    }

    internal fun isRunning(now: Double): Boolean = transition?.isRunning(now) ?: false
}

class KilnAnimationBinding<T> internal constructor(
    private val longhand: KilnLonghand<T>,
    private val animation: KilnAnimation<T>,
) {
    var paused: Boolean = false

    internal fun apply(frame: KilnStyleFrame, now: Double, reduced: Boolean): KilnStyleFrame {
        animation.update(now, paused)
        return animation.sample(reduced)?.let { longhand.set(frame, it) } ?: frame
    }

    internal fun isRunning(): Boolean = animation.isRunning()

    internal fun needsFrames(): Boolean = isRunning() && !paused
}

/**
 * One instance per mount, driven from the owner's monotonic frame clock.
 * Pass the optional starting cascade once, then update targets on style changes.
 */
class KilnAnimatedStyle(
    initial: KilnStyleFrame,
    private val transitions: List<KilnTransitionBinding<*>> = emptyList(),
    private val animations: List<KilnAnimationBinding<*>> = emptyList(),
    starting: KilnStyleFrame? = null,
    now: Double,
    reducedMotion: Boolean = false,
) {
    private var target = starting ?: initial
    private var reduced = reducedMotion
    private var latestTime = now

    init {
        update(initial, now, reducedMotion)
        sample(now)
    }

    fun update(style: KilnStyleFrame, now: Double, reducedMotion: Boolean = reduced) {
        require(now >= latestTime)
        val previous = sample(now)
        transitions.forEach { it.update(previous, style, now, reducedMotion) }
        target = style
        reduced = reducedMotion
    }

    fun sample(now: Double): KilnStyleFrame {
        require(now >= latestTime)
        latestTime = now
        val animated = animations.fold(target) { frame, animation -> animation.apply(frame, now, reduced) }
        return transitions.fold(animated) { frame, transition -> transition.apply(frame, now) }
    }

    fun keepLeaving(now: Double): Boolean =
        !reduced && (transitions.any { it.isRunning(now) } || animations.any { it.isRunning() })

    fun needsFrames(now: Double): Boolean =
        !reduced && (transitions.any { it.isRunning(now) } || animations.any { it.needsFrames() })
}
