package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.ParentDataModifier
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection as ComposeDirection
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * CSS flex container for the in-flow children of one element. The size, padding, border, paint and
 * absolute children of the element are modifiers and a wrapping `Box` which the compiler emits.
 * Every child is measured exactly once; what has to be known before that
 * comes from intrinsics. All lengths are dp. Baseline alignment is the exception: once a parent has
 * read a baseline, Compose measures it again whenever that child moves.
 */
@Immutable
data class KilnFlexStyle(
    val column: Boolean = false,
    val wrap: Boolean = false,
    val justify: LayoutAlignment = LayoutAlignment.Start,
    val alignItems: LayoutAlignment = LayoutAlignment.Stretch,
    val alignContent: LayoutAlignment = LayoutAlignment.Stretch,
    val rowGap: Double = 0.0,
    val columnGap: Double = 0.0,
    /** The parent aligns this container by its baseline: report the one CSS would. */
    val reportsBaseline: Boolean = false,
    /** An auto-width inline flex row uses its intrinsic width, capped by the available room. */
    val shrinkWrap: Boolean = false,
)

/**
 * One flex item. [basis], sizes and limits are border-box; a null margin is `auto`; a null minimum
 * is the CSS automatic minimum, a null [basis] the content size.
 */
@Immutable
data class KilnFlexItem(
    val grow: Double = 0.0,
    val shrink: Double = 1.0,
    val basis: Double? = null,
    val alignSelf: LayoutAlignment = LayoutAlignment.Auto,
    val width: Double? = null,
    val height: Double? = null,
    val minWidth: Double? = null,
    val maxWidth: Double? = null,
    val minHeight: Double? = null,
    val maxHeight: Double? = null,
    val marginLeft: Double? = 0.0,
    val marginTop: Double? = 0.0,
    val marginRight: Double? = 0.0,
    val marginBottom: Double? = 0.0,
    /** Clips or scrolls: the automatic minimum is zero. */
    val clips: Boolean = false,
    val dynamicWidth: (() -> Double)? = null,
    val dynamicWidthPercent: Boolean = false,
    val dynamicHeight: (() -> Double)? = null,
    val dynamicHeightPercent: Boolean = false,
    val dynamicBasisW: Double? = null,
    val dynamicBasisH: Double? = null,
    val dynamicEdgeW: Double = 0.0,
    val dynamicEdgeH: Double = 0.0,
    val dynamicContentBox: Boolean = false,
    /**
     * [basis] is that of `flex-basis: 0%`: it holds where the main size of the container is definite,
     * and the item has its content size where it is not.
     */
    val basisIfDefinite: Boolean = false,
    /** [basis], [width] and [height] in a transition, read by the measurement of the container. */
    val runningBasis: KilnRunningLength? = null,
    val runningWidth: KilnRunningLength? = null,
    val runningHeight: KilnRunningLength? = null,
)

fun Modifier.kilnFlexItem(item: KilnFlexItem): Modifier = then(KilnFlexItemModifier(item))

private data class KilnFlexItemModifier(val item: KilnFlexItem) : ParentDataModifier {
    override fun Density.modifyParentData(parentData: Any?): Any = item
}

@Composable
fun KilnFlex(
    modifier: Modifier = Modifier,
    style: KilnFlexStyle = KilnFlexStyle(),
    content: @Composable () -> Unit,
) {
    Layout(content = content, modifier = modifier, measurePolicy = remember(style) { KilnFlexPolicy(style) })
}

private const val EPSILON = 0.001f
private val DefaultItem = KilnFlexItem()

/** An item with its lengths in px, `main` and `cross` following the direction of the container. */
private class Item(
    val node: IntrinsicMeasurable,
    row: Boolean,
    rtl: Boolean,
    containerAlign: LayoutAlignment,
    density: Density,
    definiteMain: Boolean,
) {
    val data = node.parentData as? KilnFlexItem ?: DefaultItem
    private val d = density.density
    private fun px(dp: Double): Float = (dp * d).toFloat().roundToInt().toFloat()
    private fun optional(dp: Double?): Float? = dp?.let(::px)

    private fun resolveDynamic(provider: (() -> Double)?, percent: Boolean, basis: Double?, edge: Double, fallback: Double?): Double? {
        if (provider != null) {
            val raw = provider()
            if (raw.isFinite() && raw >= 0.0) {
                val dpVal = if (percent) basis?.let { it * raw / 100.0 } else raw
                if (dpVal != null) return if (data.dynamicContentBox) dpVal + edge else max(dpVal, edge)
            }
        }
        return fallback
    }
    private val effW = resolveDynamic(data.dynamicWidth, data.dynamicWidthPercent, data.dynamicBasisW, data.dynamicEdgeW, data.runningWidth?.value ?: data.width)
    private val effH = resolveDynamic(data.dynamicHeight, data.dynamicHeightPercent, data.dynamicBasisH, data.dynamicEdgeH, data.runningHeight?.value ?: data.height)
    val size = optional(if (row) effW else effH)
    val crossSize = optional(if (row) effH else effW)
    private val declaredBasis = (data.runningBasis?.value ?: data.basis)?.takeIf { definiteMain || !data.basisIfDefinite }
    val effectiveBasis = declaredBasis ?: if (row) (if (data.dynamicWidth != null) effW else null) else (if (data.dynamicHeight != null) effH else null)
    val explicitMin = optional(if (row) data.minWidth else data.minHeight)
    val max = optional(if (row) data.maxWidth else data.maxHeight) ?: Float.POSITIVE_INFINITY
    val crossMin = optional(if (row) data.minHeight else data.minWidth) ?: 0f
    val crossMax = optional(if (row) data.maxHeight else data.maxWidth) ?: Float.POSITIVE_INFINITY

    private val left = optional(if (rtl) data.marginRight else data.marginLeft)
    private val right = optional(if (rtl) data.marginLeft else data.marginRight)
    private val top = optional(data.marginTop)
    private val bottom = optional(data.marginBottom)
    val before = if (row) left else top
    val after = if (row) right else bottom
    val crossBefore = if (row) top else left
    val crossAfter = if (row) bottom else right
    val margins = (before ?: 0f) + (after ?: 0f)
    val crossMargins = (crossBefore ?: 0f) + (crossAfter ?: 0f)

    val align = if (data.alignSelf == LayoutAlignment.Auto) containerAlign else data.alignSelf
    val stretches = align == LayoutAlignment.Stretch && crossSize == null && crossBefore != null && crossAfter != null

    var base = 0f
    var intrinsicMain: Float? = null
    var min = explicitMin ?: 0f
    var automaticMinDone = explicitMin != null || data.clips

    init {
        // An item which cannot flex was given `width(0)` here, which left it no content to be held at.
        if (!automaticMinDone && data.basisIfDefinite && declaredBasis != null && data.grow == 0.0 && data.shrink == 0.0) {
            min = minOf(px(declaredBasis), size ?: Float.POSITIVE_INFINITY, max)
            automaticMinDone = true
        }
    }
    var main = 0f
    var frozen = false
    var cross = 0f
    var baseline = 0f
    var placeable: Placeable? = null

    val basisPx get() = declaredBasis?.let { (it * d).toFloat() }

    fun clampMain(value: Float) = max(min, min(value, max))
    fun clampCross(value: Float) = max(crossMin, min(value, crossMax))
    val outer get() = clampMain(base) + margins

    fun contribution(content: Float): Float {
        val basis = declaredBasis?.let { (it * d).toFloat() } ?: return content
        return when {
            data.shrink == 0.0 && content < basis -> basis
            data.grow == 0.0 && content > basis -> basis
            else -> content
        }
    }
}

private class Line(val items: List<Item>) {
    var cross = 0f
    var ascent = 0f
}

private fun Float.toLimit(): Int = if (this == Float.POSITIVE_INFINITY) Constraints.Infinity else max(0, roundToInt())
private fun Int.toLimit(): Float = if (this == Constraints.Infinity) Float.POSITIVE_INFINITY else toFloat()

private data class KilnFlexPolicy(val style: KilnFlexStyle) : MeasurePolicy {
    private val row get() = !style.column

    private fun Density.gap(main: Boolean): Float =
        ((if (main == row) style.columnGap else style.rowGap) * density).toFloat().roundToInt().toFloat()

    /**
     * [definiteMain] matters to `flex-basis: 0%` alone. An intrinsic size is asked without it: the
     * compiler hides a container with such an item from the questions of its parents.
     */
    private fun Density.items(measurables: List<IntrinsicMeasurable>, rtl: Boolean, definiteMain: Boolean = false): List<Item> =
        measurables.map { Item(it, row, rtl, style.alignItems, this, definiteMain) }

    private fun IntrinsicMeasurable.mainIntrinsic(cross: Float, minimum: Boolean): Float = when {
        row -> if (minimum) minIntrinsicWidth(cross.toLimit()) else maxIntrinsicWidth(cross.toLimit())
        else -> if (minimum) minIntrinsicHeight(cross.toLimit()) else maxIntrinsicHeight(cross.toLimit())
    }.toFloat()

    private fun IntrinsicMeasurable.crossIntrinsic(main: Float): Float =
        (if (row) maxIntrinsicHeight(main.toLimit()) else maxIntrinsicWidth(main.toLimit())).toFloat()

    /** The cross size an item is asked at before its line is known. */
    private fun Item.crossHint(crossMax: Float): Float =
        crossSize ?: if (row) Float.POSITIVE_INFINITY else max(0f, crossMax - crossMargins)

    private fun Item.mainContribution(cross: Float, minimum: Boolean): Float {
        return contribution(size ?: node.mainIntrinsic(crossHint(cross), minimum))
    }

    /** CSS `min-width: auto`: the content size, no more than the specified size. */
    private fun Item.applyAutomaticMin(crossMax: Float) {
        if (automaticMinDone) return
        automaticMinDone = true
        val content = node.mainIntrinsic(crossHint(crossMax), minimum = true)
        // A lazy list inside: nothing to hold the item at.
        if (content >= KILN_UNKNOWN_SIZE && size == null) return
        min = min(min(content, size ?: content), max)
    }

    private fun lines(items: List<Item>, limit: Float, gap: Float): List<Line> {
        if (!style.wrap) return listOf(Line(items))
        val lines = ArrayList<Line>()
        var start = 0
        var used = 0f
        for (i in items.indices) {
            val outer = items[i].outer
            if (i > start && used + gap + outer > limit + EPSILON) {
                lines += Line(items.subList(start, i))
                start = i
                used = 0f
            }
            used += outer + if (i == start) 0f else gap
        }
        lines += Line(items.subList(start, items.size))
        return lines
    }

    /** CSS Flexbox 9.7: distributes the free space of one line, freezing items at their limits. */
    private fun resolve(line: Line, available: Float, crossMax: Float) {
        val items = line.items
        val hypothetical = items.sumOf { it.outer.toDouble() }.toFloat()
        val grow = hypothetical < available
        // Nothing overflows: no item needs its content size as a floor.
        if (!grow && hypothetical <= available + EPSILON) {
            items.forEach { it.main = it.clampMain(it.base) }
            return
        }
        if (!grow) items.forEach { if (it.data.shrink != 0.0) it.applyAutomaticMin(crossMax) }
        fun factor(item: Item) = (if (grow) item.data.grow else item.data.shrink).toFloat()
        for (item in items) {
            item.main = item.clampMain(item.base)
            item.frozen = factor(item) == 0f || if (grow) item.base > item.main else item.base < item.main
        }
        fun freeSpace(): Float {
            var used = 0f
            for (item in items) used += item.margins + if (item.frozen) item.main else item.base
            return available - used
        }
        val initial = freeSpace()
        while (true) {
            var factors = 0f
            var scaled = 0f
            for (item in items) if (!item.frozen) {
                factors += factor(item)
                scaled += factor(item) * item.base
            }
            if (factors <= 0f) return
            var free = freeSpace()
            if (factors < 1f && abs(initial * factors) < abs(free)) free = initial * factors
            var violation = 0f
            for (item in items) if (!item.frozen) {
                val share = when {
                    grow -> free * factor(item) / factors
                    scaled > 0f -> -abs(free) * factor(item) * item.base / scaled
                    else -> 0f
                }
                item.main = item.clampMain(item.base + share)
                // `cross` holds the violation until the item is measured.
                item.cross = item.main - (item.base + share)
                violation += item.cross
            }
            var active = false
            for (item in items) if (!item.frozen) {
                item.frozen = abs(violation) < EPSILON || item.cross * violation > 0f
                active = active || !item.frozen
            }
            if (!active) return
        }
    }

    /** Lines with the main sizes of their items, and the main size of the container. */
    private fun solve(items: List<Item>, mainMin: Float, mainMax: Float, crossMax: Float, gap: Float): Pair<List<Line>, Float> {
        for (item in items) {
            val basis = item.effectiveBasis
            // A basis under the specified size, or without one, may be smaller than the content.
            if (basis != null && item.size.let { it == null || item.base < it }) item.applyAutomaticMin(crossMax)
        }
        val lines = lines(items, mainMax, gap)
        fun used(line: Line) = line.items.sumOf {
            (it.clampMain(it.intrinsicMain ?: it.base) + it.margins).toDouble()
        }.toFloat() + gap * (line.items.size - 1)
        val content = lines.maxOf(::used)
        // A wrapped or growing block-level row takes the offered width; everything else is its content.
        val fill = mainMax != Float.POSITIVE_INFINITY &&
            !style.shrinkWrap && (lines.size > 1 || row && items.any { it.data.grow > 0.0 })
        val size = max(mainMin, min(if (fill) mainMax else content, mainMax))
        for (line in lines) resolve(line, size - gap * (line.items.size - 1), crossMax)
        return lines to size
    }

    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        val lowMain = (if (row) constraints.minWidth else constraints.minHeight).toFloat()
        val highMain = (if (row) constraints.maxWidth else constraints.maxHeight).toLimit()
        val lowCross = (if (row) constraints.minHeight else constraints.minWidth).toFloat()
        val highCross = (if (row) constraints.maxHeight else constraints.maxWidth).toLimit()
        val crossFixed = lowCross == highCross
        val gap = gap(main = true)
        val crossGap = gap(main = false)
        // A width is definite when bounded, unless the container is as wide as its content; a height
        // only when it is given.
        val definiteMain = if (row && !style.shrinkWrap) highMain != Float.POSITIVE_INFINITY else lowMain == highMain
        val items = items(measurables, layoutDirection == ComposeDirection.Rtl, definiteMain)
        if (items.isEmpty()) return layout(constraints.minWidth, constraints.minHeight) {}

        val flexible = highMain != Float.POSITIVE_INFINITY &&
            (style.wrap || items.any { it.data.grow > 0.0 || it.data.shrink > 0.0 })

        fun Item.measureNow(mainLow: Float, mainHigh: Float, crossTarget: Float?, crossFloor: Float = 0f) {
            val low: Float
            val high: Float
            if (crossTarget != null) {
                low = crossTarget
                high = crossTarget
            } else {
                // A row never limits the height of its items, except one which scrolls or clips.
                val room = if (!row || data.clips) max(0f, highCross - crossMargins) else Float.POSITIVE_INFINITY
                low = clampCross(max(crossMin, crossFloor))
                high = max(low, clampCross(crossSize ?: room))
            }
            val mainFrom = mainLow.toLimit()
            val mainTo = max(mainFrom, mainHigh.toLimit())
            val measured = (node as Measurable).measure(
                if (row) Constraints(mainFrom, mainTo, low.toLimit(), high.toLimit())
                else Constraints(low.toLimit(), high.toLimit(), mainFrom, mainTo),
            )
            placeable = measured
            main = (if (row) measured.width else measured.height).toFloat()
            cross = (if (row) measured.height else measured.width).toFloat()
            // Read only where it takes part in alignment: after a read, Compose measures this container
            // again each time the item moves.
            val wanted = row && align == LayoutAlignment.Baseline || style.reportsBaseline && this === items[0]
            val line = if (wanted) measured[FirstBaseline] else AlignmentLine.Unspecified
            baseline = if (line != AlignmentLine.Unspecified) line.toFloat() else if (row) cross else main
        }

        // Flex base sizes. An item which cannot flex and does not wait for its line is measured at once.
        var unknown: ArrayList<Item>? = null
        // A scrolling container of a definite size measures its content with that size as the
        // minimum and without a limit along the scroll.
        val definiteScroller = highMain == Float.POSITIVE_INFINITY && lowMain > 0f
        val contentWidth = style.shrinkWrap && lowMain != highMain
        // A growing item of such a scroller takes its share after the others are known. Content which only
        // a measurement can size gets that share as its minimum, so that a longer one still scrolls.
        var growing: ArrayList<Item>? = null
        for (item in items) {
            val basis = item.effectiveBasis
            val grows = definiteScroller && item.data.grow > 0.0
            if (grows && !item.data.clips && item.size == null &&
                item.node.mainIntrinsic(item.crossHint(highCross), minimum = true) >= KILN_UNKNOWN_SIZE
            ) {
                (growing ?: ArrayList<Item>().also { growing = it }) += item
            } else if (basis != null) {
                item.base = (basis * density).toFloat().roundToInt().toFloat()
                if (contentWidth) {
                    val contribution = item.mainContribution(highCross, minimum = false)
                    if (contribution >= KILN_UNKNOWN_SIZE) {
                        (unknown ?: ArrayList<Item>().also { unknown = it }) += item
                    } else {
                        item.intrinsicMain = contribution
                    }
                }
            } else if (definiteScroller && item.data.clips && item.data.shrink > 0.0 && item.size == null) {
                // CSS shrinks it to the room of this scroller; measured last, it takes just that.
                (unknown ?: ArrayList<Item>().also { unknown = it }) += item
            } else if (!flexible && !grows && (!item.stretches || crossFixed && !style.wrap)) {
                val target = if (item.stretches) item.clampCross(highCross - item.crossMargins) else null
                item.measureNow(item.min, item.max, target)
                item.base = item.main
            } else {
                item.base = item.node.mainIntrinsic(item.crossHint(highCross), minimum = false)
                if (item.base >= KILN_UNKNOWN_SIZE) (unknown ?: ArrayList<Item>().also { unknown = it }) += item
            }
        }

        // An item which only a measurement can size (a lazy list inside) is measured once, in the
        // room the others leave: it takes its content, no more than that. A sibling which scrolls
        // or clips gives its room up, as its automatic minimum is zero.
        unknown?.let { waiting ->
            var room = (if (definiteScroller) lowMain else highMain) - gap * (items.size - 1)
            for (item in items) {
                room -= item.margins
                if (item !in waiting && !(item.data.clips && item.data.shrink > 0.0)) {
                    room -= item.clampMain(item.intrinsicMain ?: item.base)
                }
            }
            for (item in waiting) {
                val left = max(0f, room)
                // A loose bound also caps a content-sized container. Its growing items only fill
                // the rest when the container itself is taking the offered size.
                val fills = lowMain == highMain || definiteScroller || row && !style.shrinkWrap
                val grows = fills && item.data.grow > 0.0 && left != Float.POSITIVE_INFINITY
                val target = if (item.stretches && crossFixed && !style.wrap) {
                    item.clampCross(highCross - item.crossMargins)
                } else null
                item.measureNow(if (grows) item.clampMain(left) else item.min, min(item.max, left), target)
                item.base = item.main
                item.min = item.main
                item.automaticMinDone = true
                room -= item.main
            }
        }

        growing?.let { waiting ->
            var room = lowMain - gap * (items.size - 1)
            for (item in items) {
                room -= item.margins
                if (item !in waiting) room -= item.clampMain(item.intrinsicMain ?: item.base)
            }
            val factors = waiting.sumOf { it.data.grow }.coerceAtLeast(1.0).toFloat()
            for (item in waiting) {
                val share = max(0f, room) * item.data.grow.toFloat() / factors
                val target = if (item.stretches && crossFixed && !style.wrap) {
                    item.clampCross(highCross - item.crossMargins)
                } else null
                item.measureNow(item.clampMain(share), item.max, target)
                item.base = item.main
                item.min = item.main
                item.automaticMinDone = true
            }
        }

        val (lines, mainSize) = solve(items, lowMain, highMain, highCross, gap)

        /** The line cross sizes which have to be known before the items are measured. */
        val stretchedLines = style.wrap && crossFixed && style.alignContent == LayoutAlignment.Stretch
        val estimate = stretchedLines ||
            !(crossFixed && !style.wrap) && items.any { it.stretches && it.placeable == null }
        if (crossFixed && !style.wrap) {
            lines[0].cross = highCross
        } else if (estimate) {
            for (line in lines) {
                var measure: ArrayList<Item>? = null
                for (item in line.items) {
                    var natural = item.cross
                    if (item.placeable == null) {
                        val asked = item.crossSize ?: item.node.crossIntrinsic(item.main)
                        if (asked >= KILN_UNKNOWN_SIZE) {
                            (measure ?: ArrayList<Item>().also { measure = it }) += item
                            continue
                        }
                        natural = item.clampCross(asked)
                    }
                    line.cross = max(line.cross, natural + item.crossMargins)
                }
                // Measured after the others are known, so that a stretched one still reaches them.
                measure?.forEach { item ->
                    val main = item.main.roundToInt().toFloat()
                    val floor = if (item.stretches) max(0f, line.cross - item.crossMargins) else 0f
                    item.measureNow(main, main, null, floor)
                    line.cross = max(line.cross, item.cross + item.crossMargins)
                }
                if (!style.wrap) line.cross = max(lowCross, min(line.cross, highCross))
            }
            if (stretchedLines) {
                val free = highCross - lines.sumOf { it.cross.toDouble() }.toFloat() - crossGap * (lines.size - 1)
                if (free > 0f) lines.forEach { it.cross += free / lines.size }
            }
        }

        for (line in lines) {
            var descent = 0f
            var tallest = 0f
            for (item in line.items) {
                if (item.placeable == null) {
                    val main = item.main.roundToInt().toFloat()
                    val target = if (item.stretches && (estimate || crossFixed && !style.wrap)) {
                        item.clampCross(max(0f, line.cross - item.crossMargins))
                    } else null
                    item.measureNow(main, main, target)
                }
                if (row && item.align == LayoutAlignment.Baseline && item.crossBefore != null && item.crossAfter != null) {
                    line.ascent = max(line.ascent, item.baseline + item.crossBefore)
                    descent = max(descent, item.cross - item.baseline + item.crossAfter)
                } else {
                    tallest = max(tallest, item.cross + item.crossMargins)
                }
            }
            if (!estimate && !(crossFixed && !style.wrap)) line.cross = max(tallest, line.ascent + descent)
        }

        val linesCross = lines.sumOf { it.cross.toDouble() }.toFloat() + crossGap * (lines.size - 1)
        val crossSize = if (crossFixed) highCross else max(lowCross, min(linesCross, highCross))
        if (!style.wrap) lines[0].cross = crossSize
        val (crossLead, crossBetween) =
            if (style.wrap) distribute(style.alignContent, crossSize - linesCross, lines.size) else 0f to 0f

        val positions = IntArray(items.size * 2)
        var index = 0
        var crossCursor = crossLead
        var baseline: Int? = null
        // CSS distributes from the size of a scroller, not of its content: `center` and `end` move a longer
        // content before the start, where the scroll does not reach.
        val from = if (definiteScroller && !style.wrap) lowMain else mainSize
        var cut = 0f
        for (line in lines) {
            var free = from - gap * (line.items.size - 1)
            var autos = 0
            for (item in line.items) {
                free -= item.main + item.margins
                if (item.before == null) autos++
                if (item.after == null) autos++
            }
            val auto = if (autos > 0) max(0f, free) / autos else 0f
            val (lead, between) =
                if (auto > 0f) 0f to 0f else distribute(style.justify, free, line.items.size)
            if (from < mainSize) cut = min(0f, lead)
            var cursor = lead
            var aligned: Int? = null
            var first: Int? = null
            for (item in line.items) {
                val room = line.cross - item.cross - item.crossMargins
                val onBaseline = row && item.align == LayoutAlignment.Baseline
                val offset = when {
                    item.crossBefore == null -> if (item.crossAfter == null) max(0f, room) / 2 else max(0f, room)
                    item.crossAfter == null -> 0f
                    onBaseline -> line.ascent - item.baseline - item.crossBefore
                    item.align == LayoutAlignment.End -> room
                    item.align == LayoutAlignment.Center -> room / 2
                    else -> 0f
                }
                cursor += item.before ?: auto
                val main = cursor.roundToInt()
                val cross = (crossCursor + (item.crossBefore ?: 0f) + offset).roundToInt()
                positions[index++] = if (row) main else cross
                positions[index++] = if (row) cross else main
                val line0 = (if (row) cross else main) + item.baseline.roundToInt()
                if (first == null) first = line0
                if (aligned == null && onBaseline) aligned = line0
                cursor += item.main + (item.after ?: auto) + gap + between
            }
            if (line === lines[0]) baseline = aligned ?: first.takeIf { style.reportsBaseline }
            crossCursor += line.cross + crossGap + crossBetween
        }

        val length = max(from, mainSize + cut)
        val width = (if (row) length else crossSize).roundToInt().coerceIn(constraints.minWidth, constraints.maxWidth)
        val height = (if (row) crossSize else length).roundToInt().coerceIn(constraints.minHeight, constraints.maxHeight)

        // Where neither applies, Compose passes on the first baseline of the children by itself.
        val alignment: Map<AlignmentLine, Int> = baseline?.let { mapOf(FirstBaseline to it) } ?: emptyMap()
        return layout(width, height, alignment) {
            var at = 0
            for (item in items) item.placeable!!.placeRelative(positions[at++], positions[at++])
        }
    }

    private fun distribute(align: LayoutAlignment, free: Float, count: Int): Pair<Float, Float> = when (align) {
        LayoutAlignment.End -> free to 0f
        LayoutAlignment.Center -> free / 2 to 0f
        LayoutAlignment.SpaceBetween -> 0f to if (count > 1 && free > 0f) free / (count - 1) else 0f
        LayoutAlignment.SpaceAround -> if (free > 0f) free / (2 * count) to free / count else 0f to 0f
        LayoutAlignment.SpaceEvenly -> if (free > 0f) free / (count + 1) to free / (count + 1) else 0f to 0f
        else -> 0f to 0f
    }

    /** Intrinsic size along the direction: the contributions of the items. */
    private fun IntrinsicMeasureScope.alongMain(measurables: List<IntrinsicMeasurable>, cross: Int, minimum: Boolean): Int {
        var sum = 0f
        var largest = 0f
        for (item in items(measurables, rtl = false)) {
            val size = item.mainContribution(cross.toLimit(), minimum)
            if (size >= KILN_UNKNOWN_SIZE) return KILN_UNKNOWN_SIZE
            val outer = max(item.explicitMin ?: 0f, min(size, item.max)) + item.margins
            sum += outer
            largest = max(largest, outer)
        }
        val gaps = gap(main = true) * max(0, measurables.size - 1)
        return (if (minimum && style.wrap) largest else sum + gaps).toLimit()
    }

    /** Intrinsic size across: the lines which the given main size produces. */
    private fun IntrinsicMeasureScope.alongCross(measurables: List<IntrinsicMeasurable>, main: Int, minimum: Boolean): Int {
        val items = items(measurables, rtl = false)
        if (items.isEmpty()) return 0
        val limit = main.toLimit()
        val lines = if (limit == Float.POSITIVE_INFINITY && !style.wrap) {
            // Without a main size the items keep their own: nothing to ask for it.
            items.forEach { item -> item.main = item.basisPx?.let(item::clampMain) ?: limit }
            listOf(Line(items))
        } else {
            for (item in items) {
                item.base = item.basisPx
                    ?: item.node.mainIntrinsic(item.crossHint(Float.POSITIVE_INFINITY), minimum = false)
                        .let { if (it >= KILN_UNKNOWN_SIZE) 0f else it }
            }
            solve(items, 0f, limit, Float.POSITIVE_INFINITY, gap(main = true)).first
        }
        var total = gap(main = false) * (lines.size - 1)
        for (line in lines) {
            var largest = 0f
            for (item in line.items) {
                // The narrowest a column can be is its items' min-content; a height has one answer.
                val content = item.crossSize ?: if (minimum && !row) item.node.minIntrinsicWidth(item.main.toLimit()).toFloat()
                    else item.node.crossIntrinsic(item.main)
                if (content >= KILN_UNKNOWN_SIZE) return KILN_UNKNOWN_SIZE
                val size = item.clampCross(content)
                largest = max(largest, size + item.crossMargins)
            }
            total += largest
        }
        return total.toLimit()
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int =
        if (row) alongMain(measurables, height, minimum = true) else alongCross(measurables, height, minimum = true)

    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int =
        if (row) alongMain(measurables, height, minimum = false) else alongCross(measurables, height, minimum = false)

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        if (row) alongCross(measurables, width, minimum = true) else alongMain(measurables, width, minimum = true)

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        if (row) alongCross(measurables, width, minimum = false) else alongMain(measurables, width, minimum = false)
}
