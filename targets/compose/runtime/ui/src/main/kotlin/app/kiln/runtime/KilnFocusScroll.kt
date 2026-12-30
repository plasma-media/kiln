package app.kiln.runtime

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.ScrollScope
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.spring
import androidx.compose.runtime.withFrameNanos
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.gestures.snapping.SnapPosition
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusEventModifierNode
import androidx.compose.ui.focus.FocusState
import androidx.compose.ui.node.ObserverModifierNode
import androidx.compose.ui.node.observeReads
import androidx.compose.ui.node.LayoutAwareModifierNode
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.LayoutModifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.node.CompositionLocalConsumerModifierNode
import androidx.compose.ui.node.GlobalPositionAwareModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.currentValueOf
import androidx.compose.ui.node.requireLayoutCoordinates
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.relocation.BringIntoViewModifierNode
import androidx.compose.ui.relocation.bringIntoView
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.launch
import androidx.compose.ui.util.fastAny
import androidx.compose.ui.util.fastFirstOrNull

/** Materializes the logical index. The owner acknowledges its tagged placement separately. */
@Composable
fun rememberKilnFocusMaterializer(listFor: (String) -> LazyListState?): (FocusRequest, Int) -> (() -> Unit)? {
    val scope = rememberCoroutineScope()
    val currentList = rememberUpdatedState(listFor)
    return remember(scope) {
        { request: FocusRequest, index: Int ->
            currentList.value(request.target)?.let { list ->
                val job = scope.launch { list.scrollToItem(index) }
                ({ job.cancel() })
            }
        }
    }
}

/**
 * Composes the item focus is moving to, without choosing where it ends up: the focus request scrolls
 * to the focused element by the rule of the container, as for an item which was there already
 * (`scroll-snap-align`, `scroll-padding`, the least movement). At once (`scroll-behavior: auto`) the
 * item is put one pixel inside the side it comes from; the request follows in the next frame before
 * anything is drawn (`autoPlace`). `smooth` starts the one animation of the container towards the
 * place of the whole item and returns; the request only changes where that animation goes, so it
 * goes on from the position and speed it has ([KilnScroller.follow]).
 *
 * The list is scrolled from where it is, never jumped: rows which a jump disposed and the way back
 * composed again still had the targets of their nested lists mounted (KFOC0001 on a device).
 */
internal suspend fun LazyListState.kilnReveal(indexOf: () -> Int, scroller: KilnScroller?, key: Any? = null): Boolean {
    val index = indexOf()
    var shown = layoutInfo.visibleItemsInfo
    // Not measured yet: there is no place to move from.
    if (shown.isEmpty() || scroller == null) return false
    if (shown.any { it.index == index }) return true
    val forward = index > shown.first().index
    val main = if (scroller.horizontal) layoutInfo.viewportSize.width else layoutInfo.viewportSize.height
    if (scroller.instant) {
        // Far away the items between are not worth composing. A window and more before the target,
        // so that the steps below still bring it in from outside.
        if (forward && index - shown.last().index > FAR) scrollToItem(index - shown.size - 2)
        if (!forward && shown.first().index - index > FAR) scrollToItem(index + 1)
        repeat(FAR + shown.size + 2) {
            shown = layoutInfo.visibleItemsInfo
            if (shown.isEmpty() || shown.any { it.index == index }) return true
            val info = layoutInfo
            // Brings the next item beyond the edge one pixel into the viewport.
            val delta = if (forward) {
                val last = shown.last()
                last.offset + last.size + info.mainAxisItemSpacing + info.beforeContentPadding - (main - 1)
            } else {
                shown.first().offset - info.mainAxisItemSpacing + info.beforeContentPadding - 1
            }
            // The next item may be inside already, behind the padding of the list.
            val step = if (forward) delta.coerceAtLeast(1) else delta.coerceAtMost(-1)
            if (dispatchRawDelta(step.toFloat()) == 0f) return true
        }
    } else {
        // The items of a very long way are not composed one by one.
        if (forward && index - shown.last().index > TELEPORT) scrollToItem(index - TELEPORT)
        if (!forward && shown.first().index - index > TELEPORT) scrollToItem(index + TELEPORT)
        scroller.follow(ahead = true, target = key) { distanceToItem(indexOf(), scroller) }
    }
    return true
}

/** How far the item [index] is from its place; estimated by the shown ones while it is not one. */
private fun LazyListState.distanceToItem(index: Int, scroller: KilnScroller): Float? {
    val info = layoutInfo
    val shown = info.visibleItemsInfo
    if (index !in 0 until info.totalItemsCount || shown.isEmpty()) return null
    val main = if (scroller.horizontal) info.viewportSize.width else info.viewportSize.height
    val own = shown.firstOrNull { it.index == index }
    val forward = index > shown.first().index
    val size = own?.size ?: (shown.sumOf { it.size } / shown.size)
    val step = size + info.mainAxisItemSpacing
    val offset = own?.offset ?: if (forward) {
        val last = shown.last()
        last.offset + last.size + info.mainAxisItemSpacing + (index - last.index - 1) * step
    } else {
        shown.first().offset - (shown.first().index - index) * step
    }
    return offset + info.beforeContentPadding - scroller.place(main.toFloat(), size.toFloat(), forward)
}

private const val FAR = 20
/** As `maxMotionTime` of the web runtime: far longer than the spring, so that every move ends. */
private const val MAX_MOTION_NANOS = 1_200_000_000L
/** Items a `smooth` move passes at most, as many as `animateScrollToItem` does. */
private const val TELEPORT = 100

/** `scroll-snap-align` of a list item (or of a direct child of `Scroll`). */
enum class KilnSnapAlign { None, Start, Center, End }

/**
 * Distance to scroll so that the focused element reaches its place. [offset] is the leading edge of
 * the element in the viewport, the area is the viewport without `scroll-padding`.
 * `None` scrolls as little as possible; a longer element than the area is aligned by its start.
 */
fun kilnScrollDistance(
    offset: Float,
    size: Float,
    containerSize: Float,
    paddingStart: Float = 0f,
    paddingEnd: Float = 0f,
    align: KilnSnapAlign = KilnSnapAlign.None,
    canScrollForward: Boolean = true,
): Float {
    val start = paddingStart
    val end = containerSize - paddingEnd
    val distance = when (align) {
        KilnSnapAlign.Start -> offset - start
        KilnSnapAlign.Center -> offset + size / 2f - (start + end) / 2f
        KilnSnapAlign.End -> offset + size - end
        KilnSnapAlign.None -> when {
            size > end - start + 0.5f -> offset - start
            offset < start -> offset - start
            offset + size > end -> offset + size - end
            else -> 0f
        }
    }
    if (abs(distance) <= 0.5f) return 0f
    // At the end of a list a visible element does not chase a place which cannot be reached, for
    // example while its neighbour collapses.
    if (!canScrollForward && distance > 0f && offset >= start && offset + size <= end) return 0f
    return distance
}

/** Set while focus is given back (Back): that scroll is instant whatever `scroll-behavior` says. */
private var instantScrolls = 0

internal fun <T> kilnInstantly(block: () -> T): T {
    instantScrolls++
    return try {
        block()
    } finally {
        instantScrolls--
    }
}

/** The one scroll rule of a Kiln container; values are read at the time of each request. */
@OptIn(ExperimentalFoundationApi::class)
class KilnFocusPivot(
    internal val leadingPixels: Float = 0f,
    internal val trailingPixels: Float = 0f,
    private val align: () -> KilnSnapAlign = { KilnSnapAlign.None },
    private val canScrollForward: () -> Boolean = { true },
) : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float =
        kilnScrollDistance(offset, size, containerSize, leadingPixels, trailingPixels, align(), canScrollForward())
}

/** What the items of one container and the container tell each other about snapping. */
internal class KilnSnapHost {
    /** `scroll-snap-type` is mandatory along the direction of the container. */
    var snapping = false

    /** `scroll-behavior: smooth` of the container. */
    var smooth = false

    /** `scroll-snap-align` of the items; the compiler guarantees one value per container. */
    var align by mutableStateOf(KilnSnapAlign.None)

    val effectiveAlign: KilnSnapAlign get() = if (snapping) align else KilnSnapAlign.None
}

internal val LocalKilnSnapHost = compositionLocalOf<KilnSnapHost?> { null }

/**
 * Marks an element with `scroll-snap-align`: while its container snaps, focus anywhere inside brings
 * the whole element to its place. Otherwise the request of the focused child passes unchanged.
 */
fun Modifier.kilnSnapArea(align: KilnSnapAlign): Modifier = this.then(KilnSnapAreaElement(align))

private data class KilnSnapAreaElement(val align: KilnSnapAlign) : ModifierNodeElement<KilnSnapAreaNode>() {
    override fun create() = KilnSnapAreaNode(align)
    override fun update(node: KilnSnapAreaNode) {
        node.align = align
        node.publish()
    }
}

private class KilnSnapAreaNode(var align: KilnSnapAlign) :
    Modifier.Node(), BringIntoViewModifierNode, CompositionLocalConsumerModifierNode, ObserverModifierNode {
    private var host: KilnSnapHost? = null

    override fun onAttach() = readHost()

    override fun onObservedReadsChanged() = readHost()

    /** The container around can be another one while the element stays: its value is observed. */
    private fun readHost() {
        observeReads { host = currentValueOf(LocalKilnSnapHost) }
        publish()
    }

    fun publish() {
        host?.align = align
    }

    override suspend fun bringIntoView(childCoordinates: LayoutCoordinates, boundsProvider: () -> Rect?) {
        val whole = host?.snapping == true && align != KilnSnapAlign.None
        bringIntoView {
            if (!isAttached) return@bringIntoView null
            val own = requireLayoutCoordinates()
            if (whole) {
                own.size.toSize().toRect()
            } else {
                val child = childCoordinates.takeIf { it.isAttached } ?: return@bringIntoView null
                boundsProvider()?.let { it.translate(own.localBoundingBoxOf(child, clipBounds = false).topLeft) }
            }
        }
    }
}

/**
 * For a focusable element whose size changes: Compose brings it into view once, when it gets focus,
 * so an element which grows afterwards (`width` with a `transition`) asks again while focused. That
 * request answers a frame late, and a `smooth` scroll spreads it over many: what the growth
 * itself pushes past the trailing edge is scrolled in the same frame.
 */
fun Modifier.kilnRevealResized(): Modifier = this.then(KilnRevealResizedElement)

/** In the context of a request made because the focused element changed its size: no new goal. */
private object KilnGrown : AbstractCoroutineContextElement(Key) {
    object Key : CoroutineContext.Key<KilnGrown>
}

private data object KilnRevealResizedElement : ModifierNodeElement<KilnRevealResizedNode>() {
    override fun create() = KilnRevealResizedNode()
    override fun update(node: KilnRevealResizedNode) = Unit
}

private class KilnRevealResizedNode : Modifier.Node(), FocusEventModifierNode, LayoutAwareModifierNode,
    GlobalPositionAwareModifierNode, CompositionLocalConsumerModifierNode {
    private var focused = false
    private var measured: IntSize? = null
    /** Growth not yet answered: it is measured first and placed after. */
    private var grown = IntSize.Zero

    override fun onFocusEvent(focusState: FocusState) {
        focused = focusState.hasFocus
    }

    override fun onRemeasured(size: IntSize) {
        measured?.let { grown = IntSize(grown.width + size.width - it.width, grown.height + size.height - it.height) }
        measured = size
        if (focused && !leaving()) coroutineScope.launch(KilnGrown) { bringIntoView() }
    }

    /** A container around is on its way to the element focus goes to next. */
    private fun leaving(): Boolean =
        generateSequence(currentValueOf(LocalKilnScroller)) { it.parent }.any { it.revealing }

    override fun onGloballyPositioned(coordinates: LayoutCoordinates) {
        val growth = grown
        grown = IntSize.Zero
        if (!focused || (growth.width <= 0 && growth.height <= 0)) return
        var scroller = currentValueOf(LocalKilnScroller)
        while (scroller != null) {
            scroller.keepTrailingEdge(coordinates, if (scroller.horizontal) growth.width else growth.height)
            scroller = scroller.parent
        }
    }
}

/** `scroll-padding` along one axis, in pixels: start and end. */
internal fun Density.kilnScrollPadding(padding: PaddingValues, horizontal: Boolean): Pair<Float, Float> =
    if (horizontal) {
        padding.calculateLeftPadding(LayoutDirection.Ltr).toPx() to padding.calculateRightPadding(LayoutDirection.Ltr).toPx()
    } else {
        padding.calculateTopPadding().toPx() to padding.calculateBottomPadding().toPx()
    }

/** `snapType` is the computed `scroll-snap-type`; it snaps only along the container direction. */
internal fun kilnSnaps(snapType: String?, horizontal: Boolean): Boolean =
    snapType == if (horizontal) "x mandatory" else "y mandatory"

/**
 * Gives one scrolling container its own rule, so that neither an outer container nor the system
 * (which on TV keeps focus at 30 %) applies to it.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun KilnScrollContainer(
    horizontal: Boolean,
    snapType: String?,
    scrollPadding: PaddingValues,
    canScrollForward: () -> Boolean,
    smoothScroll: Boolean,
    content: @Composable (KilnSnapHost) -> Unit,
) {
    val host = remember { KilnSnapHost() }
    host.snapping = kilnSnaps(snapType, horizontal)
    host.smooth = smoothScroll
    val density = LocalDensity.current
    val latestCanScrollForward = rememberUpdatedState(canScrollForward)
    val spec = remember(host, density, scrollPadding, horizontal) {
        val (start, end) = with(density) { kilnScrollPadding(scrollPadding, horizontal) }
        KilnFocusPivot(start, end, { host.effectiveAlign }, { latestCanScrollForward.value() })
    }
    val latestSpec = rememberUpdatedState(spec)
    val parent = LocalKilnScroller.current
    val scope = rememberCoroutineScope()
    val view = LocalView.current
    val scroller = remember(host, horizontal, parent, view) {
        KilnScroller(horizontal, host, { latestSpec.value }, parent, scope) {
            (1_000_000_000L / (view.display?.refreshRate?.takeIf { it > 0f } ?: 60f)).toLong()
        }
    }
    CompositionLocalProvider(
        LocalBringIntoViewSpec provides spec,
        LocalKilnSnapHost provides host,
        LocalKilnScroller provides scroller,
    ) {
        content(host)
    }
}

/**
 * One scrolling container as its content sees it. It answers every request to bring something into
 * view. With `scroll-behavior: auto` (and whenever focus is given back) at once: the new place is in
 * the frame which shows the focus. Lazy layouts wrap the `BringIntoViewSpec` and lose its animation
 * spec, so this cannot be done there. With `smooth` by the one animation of the container
 * ([follow]); the animation of Compose finds the element already where it is going and starts none.
 */
internal class KilnScroller(
    val horizontal: Boolean,
    private val host: KilnSnapHost,
    private val pivot: () -> KilnFocusPivot,
    val parent: KilnScroller?,
    private val scope: CoroutineScope,
    /** The time of one frame of the screen, in nanoseconds. */
    private val framePeriod: () -> Long,
) {
    var state: ScrollableState? = null
    var viewport: LayoutCoordinates? = null
    /** `padding` of a list at its trailing edge, inside the viewport: its end rests behind it. */
    var endPadding: () -> Int = { 0 }

    val instant: Boolean get() = !host.smooth || instantScrolls > 0

    /** Where the rule puts an element of [size] which comes from after ([forward]) or before. */
    fun place(container: Float, size: Float, forward: Boolean): Float {
        val from = if (forward) container else -size
        return from - pivot().calculateScrollDistance(from, size, container)
    }

    /** How far to scroll so that `rect`, given in `coordinates`, is at its place. */
    fun distance(coordinates: LayoutCoordinates, rect: Rect): Float {
        val view = viewport?.takeIf { it.isAttached && coordinates.isAttached } ?: return 0f
        val box = view.localBoundingBoxOf(coordinates, clipBounds = false)
        val offset = if (horizontal) box.left + rect.left else box.top + rect.top
        val size = if (horizontal) rect.width else rect.height
        val container = (if (horizontal) view.size.width else view.size.height).toFloat()
        return pivot().calculateScrollDistance(offset, size, container)
    }

    /**
     * Scrolls at once by as much of `growth` as has left the viewport (less `scroll-padding`) at its
     * trailing edge, but never so far that the leading edge leaves it.
     */
    fun keepTrailingEdge(coordinates: LayoutCoordinates, growth: Int) {
        val view = viewport?.takeIf { it.isAttached && coordinates.isAttached } ?: return
        if (growth <= 0) return
        val box = view.localBoundingBoxOf(coordinates, clipBounds = false)
        val container = (if (horizontal) view.size.width else view.size.height).toFloat()
        val over = (if (horizontal) box.right else box.bottom) - (container - maxOf(pivot().trailingPixels, endPadding().toFloat()))
        val room = (if (horizontal) box.left else box.top) - pivot().leadingPixels
        val distance = minOf(over, room, growth.toFloat())
        if (distance > 0.5f) scrollBy(distance)
    }

    fun scrollBy(distance: Float) {
        if (distance != 0f) own { state?.dispatchRawDelta(distance) ?: 0f }
    }

    /** The key of the list item the move goes to. */
    private var target: Any? = null
    /** The list item whose layout is watched during a move, and where it has to be in the viewport. */
    private var watched: Any? = null
    private var expected = 0f
    /** A scroll of this class is under way: what it moves is not a change of the layout. */
    private var scrolling = false
    /** The layout was moved since the last frame. */
    private var shifted = false

    /** A scroll of this class: the watched item moves by what is consumed. */
    private inline fun own(scroll: () -> Float): Float {
        val outer = scrolling
        scrolling = true
        val consumed = try {
            scroll()
        } finally {
            scrolling = outer
        }
        expected -= consumed
        return consumed
    }

    /**
     * Called when the list item [key] is placed, before it is drawn. Content before the target which
     * changed its size, came or went during a move would move the target on the screen; the list is
     * scrolled by the same amount, so the move goes on as in a list which did not change, with its
     * distance and speed (KILN-90 on the web). [item] is the box of the list item: a `transform` of
     * its content or around the list is not in its place in the list. A `Scroll` has no items.
     */
    fun placed(key: Any, item: LayoutCoordinates) {
        if (scrolling || key != watched || drive?.running != true) return
        val view = viewport?.takeIf { it.isAttached } ?: return
        val at = view.localPositionOf(item, Offset.Zero).let { if (horizontal) it.x else it.y }
        val shift = at - expected
        // Less than a pixel is how a list rounds its offsets.
        if (abs(shift) < 1f) return
        shifted = true
        val consumed = own { state?.dispatchRawDelta(shift) ?: 0f }
        expected = at - consumed
    }

    /**
     * The target, or while it is not composed the item nearest to it: what is before that is before
     * both. A target which was pushed out of the viewport stays composed (it has focus) and watched.
     */
    private fun watch() {
        val info = (state as? LazyListState)?.layoutInfo ?: return
        val items = info.visibleItemsInfo
        val item = items.fastFirstOrNull { it.key == target }
            ?: (if ((goal() ?: 0f) > 0f) items.lastOrNull() else items.firstOrNull())
        watched = item?.key
        expected = if (item == null) 0f else (item.offset + info.beforeContentPadding).toFloat()
    }

    /** Before a frame: the target has been composed, or the item watched instead of it is gone. */
    private fun watchAgain() {
        val items = (state as? LazyListState)?.layoutInfo?.visibleItemsInfo ?: return
        val targetShown = items.fastAny { it.key == target }
        if (watched != target && (targetShown || !items.fastAny { it.key == watched })) watch()
    }

    /** One run of the animation; [open] until it has decided to end. */
    private class Drive {
        var open = true
        var job: Job? = null
        /** The frame from which the limit of the move counts; null until the next frame. */
        var began: Long? = null
        val running: Boolean get() = open && job?.isCancelled != true
    }

    private var drive: Drive? = null
    /** Read in each frame: how far there still is to go; null when its end is gone. */
    private var goal: () -> Float? = { null }
    private var ahead = false

    /** The animation goes to an item whose focus request has not come yet; see [follow]. */
    val revealing: Boolean get() = ahead && drive?.running == true

    val moving: Boolean get() = drive?.running == true

    /** How many animations were started, for tests: a move which goes on does not start one. */
    internal var runs = 0
        private set

    /**
     * Scrolls until [remaining] is nothing. There is one animation: while it runs, a call only gives
     * it another goal, and it keeps its position and speed. A touch or a `scrollToItem` ends it.
     * The limit of a move counts again from another goal; [sameGoal] is the element of the goal
     * asking again because it grew.
     *
     * With [ahead] the goal is an item which was not shown. Focus is still on an older one until its
     * request comes, so a card which is being left does not ask to be seen for its growth
     * ([revealing]).
     */
    fun follow(ahead: Boolean = false, target: Any? = null, sameGoal: Boolean = false, remaining: () -> Float?) {
        val current = drive?.takeIf { it.running }
        if (!sameGoal) current?.began = null
        this.ahead = ahead
        goal = remaining
        val another = this.target != target
        this.target = target
        if (current != null) {
            if (another) watch()
            return
        }
        val state = state ?: return
        if (abs(remaining() ?: 0f) <= 0.5f) return
        val started = Drive()
        drive = started
        shifted = false
        watch()
        runs++
        // Undispatched: the first frame of the move is the next one.
        started.job = scope.launch(start = CoroutineStart.UNDISPATCHED) {
            try {
                kilnAtFullMotion { state.scroll { animateToGoal(started) } }
            } finally {
                started.open = false
            }
        }
    }

    /** Ends the animation: the container is being scrolled at once. */
    fun stop() {
        drive?.job?.cancel()
        drive = null
    }

    private suspend fun ScrollScope.animateToGoal(own: Drive) {
        val scale = currentCoroutineContext()[MotionDurationScale]?.scaleFactor ?: 1f
        val spring = KilnScrollSpring(framePeriod(), scale)
        var go = true
        var rest = goal() ?: 0f
        while (go) {
            withFrameNanos { time ->
                watchAgain()
                // Asked in the frame: a press or a layout may have moved the goal.
                rest = goal() ?: rest
                val late = time - (own.began ?: time.also { own.began = it }) >= MAX_MOTION_NANOS
                // Arrived, and nothing moved the layout in the frame before: a shrinking neighbour is
                // followed to its end.
                if (abs(rest) <= 0.5f && !shifted) {
                    go = false
                } else {
                    shifted = false
                    val delta = if (late) rest else rest - spring.step(time, rest)
                    // An end of the list: what is left cannot be scrolled. No move is longer than the limit.
                    if (abs(own { scrollBy(delta) }) < abs(delta) || late) go = false
                }
            }
        }
        own.open = false
    }
}

/**
 * The spring of one move, stepped frame by frame: critically damped, 99 % of its way from rest in
 * [KILN_SCROLL_DURATION_MS], as on the web (conformance/scroll-motion.json). Its update is
 * adapted from `UpdatableAnimationState` of AndroidX Compose Foundation 1.13.1,
 * Copyright 2022 The Android Open Source Project, Apache License 2.0. Its speed is kept when the
 * distance left is changed.
 *
 * A frame which came late does not become a long step: the work of composing and measuring a row
 * delays the move, which goes on at its speed, instead of making it jump. The first step is one
 * [period] of the screen, whatever the frame the move started in took. A later one is one period, or
 * as long as the frame before it, so that on a device whose frames are all long the move still ends
 * in its own time.
 */
internal class KilnScrollSpring(private val period: Long, private val scale: Float = 1f) {
    private val spec = spring<Float>(stiffness = stiffness).vectorize(Float.VectorConverter)
    private var velocity = AnimationVector1D(0f)
    private var last: Long? = null
    /** How long the frame before took; null until the first step. */
    private var before: Long? = null

    /** What is left of [distance] at the frame of [time]; the first call only starts the clock. */
    fun step(time: Long, distance: Float): Float {
        val since = last
        last = time
        if (since == null) return distance
        val took = time - since
        val limit = maxOf(period, before ?: period)
        before = if (before == null) period else took
        val play = (minOf(took, limit) / scale).toLong()
        val from = AnimationVector1D(distance)
        val zero = AnimationVector1D(0f)
        val next = spec.getValueFromNanos(play, from, zero, velocity).value
        velocity = spec.getVelocityFromNanos(play, from, zero, velocity)
        // A goal which came nearer than the speed allows for is not passed: an element seen whole
        // has no distance left, so passing it would leave the move in a wrong place.
        return if (next * distance < 0f) 0f else next
    }
}

/** How long a smooth scroll takes to make 99 % of its way, whatever the distance. */
internal const val KILN_SCROLL_DURATION_MS = 275

/** ω² per second²: (1 + ωt)·e^(−ωt) of the way is left, 0.01 of it at ωt = 6.638. */
private val stiffness = (6638f / KILN_SCROLL_DURATION_MS).let { it * it }

internal val LocalKilnScroller = compositionLocalOf<KilnScroller?> { null }

/** Stands between the content of a container and the container itself. */
internal fun Modifier.kilnInstantReveal(scroller: KilnScroller, key: Any? = null): Modifier =
    this.then(KilnInstantRevealElement(scroller, key))

private data class KilnInstantRevealElement(val scroller: KilnScroller, val key: Any?) :
    ModifierNodeElement<KilnInstantRevealNode>() {
    override fun create() = KilnInstantRevealNode(scroller, key)
    override fun update(node: KilnInstantRevealNode) {
        node.scroller = scroller
        node.key = key
    }
}

/** [key]: that of the list item this stands on; null on a `Scroll`. */
private class KilnInstantRevealNode(var scroller: KilnScroller, var key: Any?) :
    Modifier.Node(), BringIntoViewModifierNode, GlobalPositionAwareModifierNode {
    override fun onGloballyPositioned(coordinates: LayoutCoordinates) {
        key?.let { scroller.placed(it, coordinates) }
    }

    override suspend fun bringIntoView(childCoordinates: LayoutCoordinates, boundsProvider: () -> Rect?) {
        val remaining = {
            childCoordinates.takeIf { it.isAttached }?.let { child ->
                boundsProvider()?.let { scroller.distance(child, it) }
            }
        }
        if (scroller.instant) {
            scroller.stop()
            remaining()?.let { scroller.scrollBy(it) }
        } else {
            val grown = currentCoroutineContext()[KilnGrown.Key] != null
            scroller.follow(target = key, sameGoal = grown, remaining = remaining)
        }
        // Containers around this one. They, and the animation of Compose for this one, are given the
        // place the element is going to, so they all start in this frame.
        bringIntoView {
            if (!isAttached) return@bringIntoView null
            val own = requireLayoutCoordinates()
            val child = childCoordinates.takeIf { it.isAttached } ?: return@bringIntoView null
            val bounds = boundsProvider() ?: return@bringIntoView null
            val left = if (scroller.instant) 0f else scroller.distance(child, bounds)
            bounds.translate(own.localBoundingBoxOf(child, clipBounds = false).topLeft)
                .translate(if (scroller.horizontal) -left else 0f, if (scroller.horizontal) 0f else -left)
        }
    }
}

/** `horizontalScroll` or `verticalScroll` of the generated `Scroll`, inside [KilnScrollViewport]. */
@Composable
fun Modifier.kilnScroll(horizontal: Boolean): Modifier {
    val state = rememberScrollState()
    val scroller = LocalKilnScroller.current ?: return this
    scroller.state = state
    val placed = this.onPlaced { scroller.viewport = it }.then(KilnUnboundedScroll(horizontal))
    return (if (horizontal) placed.horizontalScroll(state) else placed.verticalScroll(state))
        .kilnInstantReveal(scroller)
}

/**
 * The absolute layer of a `Scroll`: as large as the viewport, whose size reaches it as the minimum
 * the content of the scroll has to fill.
 */
fun Modifier.kilnScrollport(): Modifier = this.then(KilnScrollportElement)

private object KilnScrollportElement : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val placeable = measurable.measure(Constraints.fixed(constraints.minWidth, constraints.minHeight))
        return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }
}

/** Wraps the generated `Scroll`, whose scroll state lives inside its modifier. */
@Composable
fun KilnScrollViewport(
    horizontal: Boolean,
    snapType: String? = null,
    scrollPadding: PaddingValues = PaddingValues(0.dp),
    smoothScroll: Boolean = false,
    content: @Composable () -> Unit,
) {
    KilnScrollContainer(horizontal, snapType, scrollPadding, { true }, smoothScroll) { content() }
}

/** After a touch the nearest item settles where focus would put it. */
internal class KilnSnapPosition(
    private val paddingStart: Float,
    private val paddingEnd: Float,
    private val align: () -> KilnSnapAlign,
) : SnapPosition {
    override fun position(
        layoutSize: Int,
        itemSize: Int,
        beforeContentPadding: Int,
        afterContentPadding: Int,
        itemIndex: Int,
        itemCount: Int,
    ): Int {
        // The result is relative to the content, which starts after `beforeContentPadding`.
        val start = paddingStart
        val end = layoutSize - paddingEnd
        val place = when (align()) {
            KilnSnapAlign.Center -> (start + end - itemSize) / 2f
            KilnSnapAlign.End -> end - itemSize
            else -> start
        }
        return place.roundToInt() - beforeContentPadding
    }
}
