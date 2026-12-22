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

private const val FLEX_EPSILON = 1e-6

val ZeroLengthEdges: LayoutEdges<LayoutLength> = LayoutEdges(LayoutLength())
val ZeroNullableLengthEdges: LayoutEdges<LayoutLength?> = LayoutEdges(LayoutLength())
val AutoInsetEdges: LayoutEdges<LayoutLength?> = LayoutEdges(null)
val ZeroDoubleEdges: LayoutEdges<Double> = LayoutEdges(0.0)

@Immutable
data class KilnFlexContainerStyle(
    val display: LayoutDisplay = LayoutDisplay.Flex,
    val direction: FlexDirection = FlexDirection.Row,
    val wrap: Boolean = false,
    val justifyContent: LayoutAlignment = LayoutAlignment.Start,
    val alignItems: LayoutAlignment = LayoutAlignment.Stretch,
    val alignContent: LayoutAlignment = LayoutAlignment.Stretch,
    val rowGapDp: Double = 0.0,
    val columnGapDp: Double = 0.0,
    val padding: LayoutEdges<LayoutLength> = ZeroLengthEdges,
    val border: LayoutEdges<Double> = ZeroDoubleEdges,
    val boxSizing: LayoutBoxSizing = LayoutBoxSizing.BorderBox,
    val width: LayoutLength? = null,
    val height: LayoutLength? = null,
    val minWidth: LayoutLength? = null,
    val minHeight: LayoutLength? = null,
    val maxWidth: LayoutLength? = null,
    val maxHeight: LayoutLength? = null,
    val aspectRatio: Double? = null,
    val isPositioned: Boolean = false,
) {
    companion object {
        val Default = KilnFlexContainerStyle()
        val Column = KilnFlexContainerStyle(direction = FlexDirection.Column)
        val Positioned = KilnFlexContainerStyle(isPositioned = true)
    }
}

@Immutable
data class KilnFlexItemData(
    val grow: Double = 0.0,
    val shrink: Double = 1.0,
    val basis: LayoutLength? = null,
    val alignSelf: LayoutAlignment = LayoutAlignment.Auto,
    val width: LayoutLength? = null,
    val height: LayoutLength? = null,
    val minWidth: LayoutLength? = null,
    val minHeight: LayoutLength? = null,
    val maxWidth: LayoutLength? = null,
    val maxHeight: LayoutLength? = null,
    val margin: LayoutEdges<LayoutLength?> = ZeroNullableLengthEdges,
    val padding: LayoutEdges<LayoutLength> = ZeroLengthEdges,
    val border: LayoutEdges<Double> = ZeroDoubleEdges,
    val boxSizing: LayoutBoxSizing = LayoutBoxSizing.BorderBox,
    val aspectRatio: Double? = null,
    val position: LayoutPosition = LayoutPosition.Static,
    val inset: LayoutEdges<LayoutLength?> = AutoInsetEdges,
    val zIndex: Float? = null,
    val overflowHidden: Boolean = false,
    val display: LayoutDisplay = LayoutDisplay.Flex,
) {
    companion object {
        val Default = KilnFlexItemData()
        val Overlay = KilnFlexItemData(
            position = LayoutPosition.Absolute,
            inset = LayoutEdges(LayoutLength(0.0)),
        )
    }
}

private class KilnFlexItemModifier(val data: KilnFlexItemData) : ParentDataModifier {
    override fun Density.modifyParentData(parentData: Any?): Any = data
    override fun equals(other: Any?): Boolean = other is KilnFlexItemModifier && data == other.data
    override fun hashCode(): Int = data.hashCode()
}

fun Modifier.kilnFlexItem(data: KilnFlexItemData): Modifier =
    if (data === KilnFlexItemData.Default) this else this.then(KilnFlexItemModifier(data))

private object KilnFlexPolicyCache {
    val default: MeasurePolicy = KilnFlexMeasurePolicy(KilnFlexContainerStyle.Default)
    val column: MeasurePolicy = KilnFlexMeasurePolicy(KilnFlexContainerStyle.Column)
    val positioned: MeasurePolicy = KilnFlexMeasurePolicy(KilnFlexContainerStyle.Positioned)
}

@Composable
fun rememberKilnFlexMeasurePolicy(style: KilnFlexContainerStyle): MeasurePolicy = when (style) {
    KilnFlexContainerStyle.Default -> KilnFlexPolicyCache.default
    KilnFlexContainerStyle.Column -> KilnFlexPolicyCache.column
    KilnFlexContainerStyle.Positioned -> KilnFlexPolicyCache.positioned
    else -> remember(style) { KilnFlexMeasurePolicy(style) }
}

/**
 * Single Kiln CSS Flexbox container built on Compose's [Layout] + [MeasurePolicy],
 * following the same architecture as stock `Row`/`Column`.
 * Operates strictly on direct child [Measurable]s with compile-time resolved [style] and [KilnFlexItemData].
 */
@Composable
inline fun KilnFlex(
    modifier: Modifier = Modifier,
    style: KilnFlexContainerStyle = KilnFlexContainerStyle.Default,
    content: @Composable () -> Unit = {},
) {
    val measurePolicy = rememberKilnFlexMeasurePolicy(style)
    Layout(
        content = content,
        modifier = modifier,
        measurePolicy = measurePolicy,
    )
}

internal class KilnFlexMeasurePolicy(val style: KilnFlexContainerStyle) : MeasurePolicy {

    private data class Edges(val top: Double, val right: Double, val bottom: Double, val left: Double) {
        val horizontal get() = left + right
        val vertical get() = top + bottom
        operator fun plus(other: Edges) = Edges(top + other.top, right + other.right, bottom + other.bottom, left + other.left)
    }

    private data class Limits(val min: Double, val max: Double) {
        fun clamp(value: Double) = value.coerceIn(min, max)
    }

    private class ResolvedBox(
        val item: KilnFlexItemData,
        val border: Edges,
        val padding: Edges,
        val edge: Edges,
        val margin: Edges,
        val width: Double?,
        val height: Double?,
        val xLimits: Limits,
        val yLimits: Limits,
    ) {
        fun transferred(otherSize: Double, horiz: Boolean): Double? {
            val ratio = item.aspectRatio ?: return null
            val borderBox = item.boxSizing == LayoutBoxSizing.BorderBox
            val inset = if (borderBox) 0.0 else if (horiz) edge.vertical else edge.horizontal
            val content = max(0.0, otherSize - inset)
            val raw = if (horiz) content * ratio else content / ratio
            val extra = if (horiz) edge.horizontal else edge.vertical
            return if (borderBox) max(raw, extra) else max(raw, 0.0) + extra
        }
    }

    private class FlexChild(
        val measurable: Measurable,
        val box: ResolvedBox,
        val row: Boolean,
        var base: Double,
        var limits: Limits,
        val align: LayoutAlignment,
        val crossHintPx: Int,
        val crossPreferred: Double?,
        val preferredMain: Double?,
        val hasExplicitMain: Boolean,
        var flexedMain: Boolean = false,
    ) {
        var main = limits.clamp(base)
        var cross = 0.0
        var baseline = 0.0
        var hasBaseline = false
        var placeable: Placeable? = null
        val mainMargin get() = if (row) box.margin.horizontal else box.margin.vertical
        val crossMargin get() = if (row) box.margin.vertical else box.margin.horizontal
        val mainEdges get() = if (row) box.edge.horizontal else box.edge.vertical
        val crossLimits get() = if (row) box.yLimits else box.xLimits
        val crossExplicit get() = if (row) box.height != null else box.width != null
    }

    private class FlexLine {
        val items = mutableListOf<FlexChild>()
        var cross = 0.0
        var baseline = 0.0
    }

    private data class ChildPlacement(
        val placeable: Placeable,
        val x: Int,
        val y: Int,
        val zIndex: Float,
        val baseline: Int? = null,
        val baselineAligned: Boolean = false,
        val lineIndex: Int = 0,
    )

    private fun resolveItemBox(item: KilnFlexItemData, basisW: Double?, basisH: Double?): ResolvedBox {
        val border = Edges(item.border.top, item.border.right, item.border.bottom, item.border.left)
        fun pad(len: LayoutLength) = max(0.0, len.resolve(basisW) ?: 0.0)
        val padding = Edges(pad(item.padding.top), pad(item.padding.right), pad(item.padding.bottom), pad(item.padding.left))
        val edge = padding + border
        val margin = Edges(
            item.margin.top?.resolve(basisW) ?: 0.0,
            item.margin.right?.resolve(basisW) ?: 0.0,
            item.margin.bottom?.resolve(basisW) ?: 0.0,
            item.margin.left?.resolve(basisW) ?: 0.0,
        )
        fun outer(v: Double, horiz: Boolean): Double {
            val extra = if (horiz) edge.horizontal else edge.vertical
            return if (item.boxSizing == LayoutBoxSizing.BorderBox) max(v, extra) else max(v, 0.0) + extra
        }
        fun size(len: LayoutLength?, horiz: Boolean): Double? =
            len?.resolve(if (horiz) basisW else basisH)?.let { outer(it, horiz) }
        fun limits(low: LayoutLength?, high: LayoutLength?, horiz: Boolean): Limits {
            val minimum = size(low, horiz) ?: if (horiz) edge.horizontal else edge.vertical
            return Limits(minimum, max(minimum, size(high, horiz) ?: Double.POSITIVE_INFINITY))
        }
        return ResolvedBox(
            item = item,
            border = border,
            padding = padding,
            edge = edge,
            margin = margin,
            width = size(item.width, true),
            height = size(item.height, false),
            xLimits = limits(item.minWidth, item.maxWidth, true),
            yLimits = limits(item.minHeight, item.maxHeight, false),
        )
    }

    private fun containerEdges(widthBasis: Double?): Pair<Edges, Edges> {
        val border = Edges(style.border.top, style.border.right, style.border.bottom, style.border.left)
        fun pad(len: LayoutLength) = max(0.0, len.resolve(widthBasis) ?: 0.0)
        val padding = Edges(pad(style.padding.top), pad(style.padding.right), pad(style.padding.bottom), pad(style.padding.left))
        return border to padding
    }

    private fun flexSolve(
        items: List<FlexChild>,
        available: Double,
        definiteMain: Double?,
        innerWForBasis: Double?,
        toDp: (Int) -> Double,
        toNonNegPx: (Double) -> Int,
    ) {
        val totalHypothetical = items.sumOf { it.main + it.mainMargin }
        val grow = totalHypothetical < available
        // Fast path: nothing can grow or shrink -> zero automatic min-size intrinsics!
        if (grow && items.all { it.box.item.grow == 0.0 }) return
        if (!grow && items.all { it.box.item.shrink == 0.0 }) return

        // Only compute automatic minimum size (minIntrinsic) when shrinking an item that lacks explicit min and has visible overflow
        if (!grow) {
            for (item in items) {
                val d = item.box.item
                if (d.shrink == 0.0 || d.overflowHidden) continue
                val explicitMin = if (item.row) d.minWidth else d.minHeight
                if (explicitMin?.resolve(definiteMain) != null) continue
                val intrinsicMin = if (item.row) {
                    toDp(item.measurable.minIntrinsicWidth(item.crossHintPx))
                } else {
                    val widthForHeight = item.crossHintPx.takeIf { it != Constraints.Infinity }
                        ?: innerWForBasis?.let { toNonNegPx(max(0.0, it - item.box.margin.horizontal)) }
                        ?: Constraints.Infinity
                    toDp(item.measurable.minIntrinsicHeight(widthForHeight))
                }
                val transferred = item.crossPreferred?.let { item.box.transferred(item.crossLimits.clamp(it), item.row) }
                val automaticMin = min(item.preferredMain ?: Double.POSITIVE_INFINITY, max(intrinsicMin, transferred ?: 0.0))
                val newMin = max(item.limits.min, min(item.limits.max, automaticMin))
                if (newMin > item.limits.min) {
                    item.limits = Limits(newMin, max(item.limits.max, newMin))
                    item.main = item.limits.clamp(item.base)
                }
            }
        }

        val factor: (FlexChild) -> Double = { if (grow) it.box.item.grow else it.box.item.shrink }
        val frozen = HashSet<FlexChild>(items.size)
        for (item in items) {
            if (factor(item) == 0.0 || (if (grow) item.base > item.main else item.base < item.main)) {
                frozen.add(item)
            }
        }
        fun freeSpace(): Double {
            var used = 0.0
            for (item in items) {
                used += item.mainMargin + if (item in frozen) item.main else item.base
            }
            return available - used
        }
        val initial = freeSpace()
        while (frozen.size < items.size) {
            val active = items.filter { it !in frozen }
            var factors = 0.0
            var scaled = 0.0
            for (item in active) {
                val f = factor(item)
                factors += f
                scaled += f * max(0.0, item.base - item.mainEdges)
            }
            if (factors <= 0.0) break
            var free = freeSpace()
            if (factors < 1.0 && abs(initial * factors) < abs(free)) free = initial * factors
            var totalViolation = 0.0
            val violations = DoubleArray(active.size)
            for (i in active.indices) {
                val item = active[i]
                val f = factor(item)
                val delta = if (grow) {
                    free * f / factors
                } else if (scaled > 0.0) {
                    -abs(free) * f * max(0.0, item.base - item.mainEdges) / scaled
                } else {
                    0.0
                }
                val target = item.base + delta
                item.main = item.limits.clamp(target)
                if (abs(item.main - item.base) > FLEX_EPSILON) item.flexedMain = true
                val v = item.main - target
                violations[i] = v
                totalViolation += v
            }
            if (abs(totalViolation) < FLEX_EPSILON) {
                frozen.addAll(active)
            } else {
                for (i in active.indices) {
                    if (violations[i] * totalViolation > 0.0) frozen.add(active[i])
                }
            }
        }
    }

    private fun distribute(align: LayoutAlignment, free: Double, count: Int): Pair<Double, Double> = when (align) {
        LayoutAlignment.End -> free to 0.0
        LayoutAlignment.Center -> free / 2.0 to 0.0
        LayoutAlignment.SpaceBetween -> 0.0 to if (count > 1 && free > 0.0) free / (count - 1) else 0.0
        LayoutAlignment.SpaceAround -> if (free > 0.0 && count > 0) (free / (2.0 * count)) to (free / count) else 0.0 to 0.0
        LayoutAlignment.SpaceEvenly -> if (free > 0.0) (free / (count + 1)).let { it to it } else 0.0 to 0.0
        else -> 0.0 to 0.0
    }

    private fun effectiveZ(item: KilnFlexItemData): Float = when {
        item.zIndex != null -> item.zIndex
        item.position != LayoutPosition.Static -> 0.001f
        else -> 0f
    }

    override fun MeasureScope.measure(
        measurables: List<Measurable>,
        constraints: Constraints,
    ): MeasureResult {
        val densityVal = density.toDouble()
        fun toDp(px: Int): Double = px.toDouble() / densityVal
        fun toPx(dp: Double): Int = (dp * densityVal).roundToInt()
        fun toNonNegPx(dp: Double): Int = max(0, toPx(dp))

        val rtl = layoutDirection == ComposeDirection.Rtl
        val hasFixedW = constraints.hasFixedWidth
        val hasFixedH = constraints.hasFixedHeight
        val maxW = if (constraints.hasBoundedWidth) toDp(constraints.maxWidth) else null
        val maxH = if (constraints.hasBoundedHeight) toDp(constraints.maxHeight) else null

        val (border, paddingInit) = containerEdges(maxW)
        val edgeInit = border + paddingInit

        fun outerSize(len: LayoutLength?, basis: Double?, horiz: Boolean): Double? {
            val raw = len?.resolve(basis) ?: return null
            val extra = if (horiz) edgeInit.horizontal else edgeInit.vertical
            return if (style.boxSizing == LayoutBoxSizing.BorderBox) max(raw, extra) else max(raw, 0.0) + extra
        }

        val minWLimit = outerSize(style.minWidth, maxW, true) ?: edgeInit.horizontal
        val maxWLimit = max(minWLimit, outerSize(style.maxWidth, maxW, true) ?: Double.POSITIVE_INFINITY)
        val minHLimit = outerSize(style.minHeight, maxH, false) ?: edgeInit.vertical
        val maxHLimit = max(minHLimit, outerSize(style.maxHeight, maxH, false) ?: Double.POSITIVE_INFINITY)

        var definiteW: Double? = when {
            hasFixedW -> toDp(constraints.maxWidth)
            else -> outerSize(style.width, maxW, true)?.coerceIn(minWLimit, maxWLimit)
        }
        var definiteH: Double? = when {
            hasFixedH -> toDp(constraints.maxHeight)
            else -> outerSize(style.height, maxH, false)?.coerceIn(minHLimit, maxHLimit)
        }
        if (style.aspectRatio != null) {
            if (definiteW != null && definiteH == null) {
                definiteH = (definiteW / style.aspectRatio).coerceIn(minHLimit, maxHLimit)
            } else if (definiteH != null && definiteW == null) {
                definiteW = (definiteH * style.aspectRatio).coerceIn(minWLimit, maxWLimit)
            }
        }

        // Split direct children into in-flow and absolute
        val inFlow = ArrayList<Pair<Measurable, KilnFlexItemData>>(measurables.size)
        val absolutes = ArrayList<Pair<Measurable, KilnFlexItemData>>()
        for (m in measurables) {
            val data = (m.parentData as? KilnFlexItemData) ?: KilnFlexItemData.Default
            if (data.display == LayoutDisplay.None) continue
            if (data.position == LayoutPosition.Absolute) absolutes.add(m to data)
            else inFlow.add(m to data)
        }

        // Fast Path A: no in-flow children (empty box or positioned-only overlay like home-root / PosterCard / heroBackdrop)
        // Zero intrinsic calls; each absolute child measured strictly once.
        if (inFlow.isEmpty()) {
            val outerW = (definiteW ?: max(edgeInit.horizontal, toDp(constraints.minWidth)))
                .coerceIn(toDp(constraints.minWidth), maxW ?: Double.POSITIVE_INFINITY)
            val outerH = (definiteH ?: max(edgeInit.vertical, toDp(constraints.minHeight)))
                .coerceIn(toDp(constraints.minHeight), maxH ?: Double.POSITIVE_INFINITY)
            val finalWPx = toNonNegPx(outerW)
            val finalHPx = toNonNegPx(outerH)
            val (bFinal, pFinal) = containerEdges(outerW)
            val padBoxW = max(0.0, outerW - bFinal.horizontal)
            val padBoxH = max(0.0, outerH - bFinal.vertical)
            val absPlacements = placeAbsolutes(
                absolutes, padBoxW, padBoxH, bFinal.left, bFinal.top,
                pFinal.left, pFinal.top, max(0.0, padBoxW - pFinal.horizontal), max(0.0, padBoxH - pFinal.vertical),
                rtl, densityVal,
            )
            return layout(finalWPx, finalHPx) {
                for (ap in absPlacements) {
                    ap.placeable.place(ap.x, ap.y, ap.zIndex)
                }
            }
        }

        val row = style.direction == FlexDirection.Row
        val mainGap = if (row) style.columnGapDp else style.rowGapDp
        val crossGap = if (row) style.rowGapDp else style.columnGapDp

        val availOuterW = definiteW ?: if (constraints.hasBoundedWidth && style.display != LayoutDisplay.InlineFlex && style.display != LayoutDisplay.InlineBlock) {
            maxW?.coerceIn(minWLimit, maxWLimit)
        } else null
        val (borderFinal, paddingFinal) = containerEdges(availOuterW ?: maxW)
        val edge = borderFinal + paddingFinal
        val innerWForBasis: Double? = availOuterW?.let { max(0.0, it - edge.horizontal) }
        val innerHForBasis: Double? = definiteH?.let { max(0.0, it - edge.vertical) }
        val definiteMain = if (row) innerWForBasis else innerHForBasis
        val definiteCross = if (row) innerHForBasis else innerWForBasis

        // Fast Path B: single-line container where either main axis is indefinite OR no child grows/needs flex-shrink solving
        // against intrinsics. Every child is measured strictly ONCE directly with ZERO intrinsic calls!
        val canDirectMeasureSingleLine = !style.wrap && (
            definiteMain == null ||
                inFlow.all { (_, d) -> d.grow == 0.0 && (d.shrink == 0.0 || d.basis != null || (if (row) d.width else d.height) != null) } &&
                inFlow.any { (_, d) -> d.basis == null && (if (row) d.width else d.height) == null }
            )
        if (!style.wrap && definiteMain == null) {
            val line = FlexLine()
            var belowBaseline = 0.0
            for (i in inFlow.indices) {
                val (measurable, d) = inFlow[i]
                val box = resolveItemBox(d, innerWForBasis, innerHForBasis)
                val align = if (d.alignSelf == LayoutAlignment.Auto) style.alignItems else d.alignSelf
                val hasAutoCrossMargins = if (row) d.margin.top == null || d.margin.bottom == null
                else d.margin.left == null || d.margin.right == null
                val crossExplicitSize = (if (row) box.height else box.width)?.let(if (row) box.yLimits::clamp else box.xLimits::clamp)
                val stretchCross = if (align == LayoutAlignment.Stretch && crossExplicitSize == null && !hasAutoCrossMargins) {
                    definiteCross?.let { (if (row) box.yLimits else box.xLimits).clamp(max(0.0, it - if (row) box.margin.vertical else box.margin.horizontal)) }
                } else null
                val targetCross = crossExplicitSize ?: stretchCross

                val mainLimits = if (row) box.xLimits else box.yLimits
                val basisValue = d.basis?.resolve(null)?.let { v ->
                    val e = if (row) box.edge.horizontal else box.edge.vertical
                    max(0.0, v) + if (d.boxSizing == LayoutBoxSizing.BorderBox) 0.0 else e
                }
                // Indefinite % flex-basis falls back to content (ignores preferred width/height per CSS Flex §9.2)
                val preferredMain = if (row) box.width else box.height
                val explicitMain = (basisValue
                    ?: (if (d.basis == null) preferredMain else null)
                    ?: targetCross?.let { box.transferred(it, row) })?.let(mainLimits::clamp)

                val childConstraints = if (row) {
                    val minWChild = explicitMain?.let(::toNonNegPx) ?: toNonNegPx(box.xLimits.min)
                    val maxWChild = explicitMain?.let(::toNonNegPx)
                        ?: if (box.xLimits.max.isFinite()) toNonNegPx(box.xLimits.max) else Constraints.Infinity
                    val minHChild = targetCross?.let(::toNonNegPx) ?: toNonNegPx(box.yLimits.min)
                    val maxHChild = targetCross?.let(::toNonNegPx)
                        ?: if (box.yLimits.max.isFinite()) toNonNegPx(box.yLimits.max) else Constraints.Infinity
                    Constraints(minWChild, max(minWChild, maxWChild), minHChild, max(minHChild, maxHChild))
                } else {
                    val minWChild = targetCross?.let(::toNonNegPx) ?: toNonNegPx(box.xLimits.min)
                    val maxWChild = targetCross?.let(::toNonNegPx)
                        ?: if (box.xLimits.max.isFinite()) toNonNegPx(box.xLimits.max)
                        else innerWForBasis?.let { toNonNegPx(max(0.0, it - box.margin.horizontal)) }
                        ?: Constraints.Infinity
                    val minHChild = explicitMain?.let(::toNonNegPx) ?: toNonNegPx(box.yLimits.min)
                    val maxHChild = explicitMain?.let(::toNonNegPx)
                        ?: if (box.yLimits.max.isFinite()) toNonNegPx(box.yLimits.max) else Constraints.Infinity
                    Constraints(minWChild, max(minWChild, maxWChild), minHChild, max(minHChild, maxHChild))
                }
                val placeable = measurable.measure(childConstraints)
                val measuredMain = if (row) toDp(placeable.width) else toDp(placeable.height)
                val measuredCross = if (row) toDp(placeable.height) else toDp(placeable.width)
                val child = FlexChild(
                    measurable, box, row, measuredMain, mainLimits, align,
                    Constraints.Infinity, crossExplicitSize, preferredMain, explicitMain != null,
                )
                child.main = measuredMain
                child.cross = measuredCross
                child.placeable = placeable
                val fb = placeable[FirstBaseline]
                child.hasBaseline = fb != AlignmentLine.Unspecified
                child.baseline = if (child.hasBaseline) toDp(fb) else measuredCross
                if (row && align == LayoutAlignment.Baseline && d.margin.top != null && d.margin.bottom != null) {
                    line.baseline = max(line.baseline, child.baseline + box.margin.top)
                    belowBaseline = max(belowBaseline, measuredCross - child.baseline + box.margin.bottom)
                } else {
                    line.cross = max(line.cross, measuredCross + child.crossMargin)
                }
                line.items.add(child)
            }
            line.cross = max(line.cross, line.baseline + belowBaseline)
            return finishLayout(
                lines = listOf(line),
                absolutes = absolutes,
                row = row,
                rtl = rtl,
                mainGap = mainGap,
                crossGap = crossGap,
                availOuterW = availOuterW,
                definiteH = definiteH,
                minWLimit = minWLimit,
                maxWLimit = maxWLimit,
                minHLimit = minHLimit,
                maxHLimit = maxHLimit,
                borderFinal = borderFinal,
                paddingFinal = paddingFinal,
                edge = edge,
                constraints = constraints,
                maxW = maxW,
                maxH = maxH,
                densityVal = densityVal,
                preStretched = false,
            )
        }

        // Fast Path B2: single-line container with definite main axis where no child grows and any auto-sized child has shrink == 0
        // (or single auto-sized child in viewport wrapper) -> measure directly with loose main constraints, ZERO intrinsic calls!
        if (canDirectMeasureSingleLine) {
            // Check if all fixed children already fit within definiteMain (if not, fall through to general shrink solver)
            val allExplicitShrinkZero = inFlow.all { (_, d) -> d.grow == 0.0 && d.shrink == 0.0 }
            val singleAutoChild = inFlow.size == 1 && inFlow[0].second.let { d ->
                d.grow == 0.0 && d.basis == null && (if (row) d.width else d.height) == null
            }
            if (allExplicitShrinkZero || singleAutoChild) {
                val line = FlexLine()
                var belowBaseline = 0.0
                for (i in inFlow.indices) {
                    val (measurable, d) = inFlow[i]
                    val box = resolveItemBox(d, innerWForBasis, innerHForBasis)
                    val align = if (d.alignSelf == LayoutAlignment.Auto) style.alignItems else d.alignSelf
                    val hasAutoCrossMargins = if (row) d.margin.top == null || d.margin.bottom == null
                    else d.margin.left == null || d.margin.right == null
                    val crossExplicitSize = (if (row) box.height else box.width)?.let(if (row) box.yLimits::clamp else box.xLimits::clamp)
                    val stretchCross = if (align == LayoutAlignment.Stretch && crossExplicitSize == null && !hasAutoCrossMargins) {
                        definiteCross?.let { (if (row) box.yLimits else box.xLimits).clamp(max(0.0, it - if (row) box.margin.vertical else box.margin.horizontal)) }
                    } else null
                    val targetCross = crossExplicitSize ?: stretchCross

                    val mainLimits = if (row) box.xLimits else box.yLimits
                    val basisValue = d.basis?.resolve(definiteMain)?.let { v ->
                        val e = if (row) box.edge.horizontal else box.edge.vertical
                        max(0.0, v) + if (d.boxSizing == LayoutBoxSizing.BorderBox) 0.0 else e
                    }
                    val preferredMain = if (row) box.width else box.height
                    val explicitMain = (basisValue
                        ?: (if (d.basis == null) preferredMain else null)
                        ?: targetCross?.let { box.transferred(it, row) })?.let(mainLimits::clamp)

                    val childConstraints = if (row) {
                        val minWChild = explicitMain?.let(::toNonNegPx) ?: toNonNegPx(box.xLimits.min)
                        val maxWChild = explicitMain?.let(::toNonNegPx)
                            ?: if (box.xLimits.max.isFinite()) toNonNegPx(box.xLimits.max) else Constraints.Infinity
                        val minHChild = targetCross?.let(::toNonNegPx) ?: toNonNegPx(box.yLimits.min)
                        val maxHChild = targetCross?.let(::toNonNegPx)
                            ?: if (box.yLimits.max.isFinite()) toNonNegPx(box.yLimits.max) else Constraints.Infinity
                        Constraints(minWChild, max(minWChild, maxWChild), minHChild, max(minHChild, maxHChild))
                    } else {
                        val minWChild = targetCross?.let(::toNonNegPx) ?: toNonNegPx(box.xLimits.min)
                        val maxWChild = targetCross?.let(::toNonNegPx)
                            ?: if (box.xLimits.max.isFinite()) toNonNegPx(box.xLimits.max)
                            else innerWForBasis?.let { toNonNegPx(max(0.0, it - box.margin.horizontal)) }
                            ?: Constraints.Infinity
                        val minHChild = explicitMain?.let(::toNonNegPx) ?: toNonNegPx(box.yLimits.min)
                        val maxHChild = explicitMain?.let(::toNonNegPx)
                            ?: if (box.yLimits.max.isFinite()) toNonNegPx(box.yLimits.max) else Constraints.Infinity
                        Constraints(minWChild, max(minWChild, maxWChild), minHChild, max(minHChild, maxHChild))
                    }
                    val placeable = measurable.measure(childConstraints)
                    val measuredMain = if (row) toDp(placeable.width) else toDp(placeable.height)
                    val measuredCross = if (row) toDp(placeable.height) else toDp(placeable.width)
                    val child = FlexChild(
                        measurable, box, row, measuredMain, mainLimits, align,
                        Constraints.Infinity, crossExplicitSize, preferredMain, explicitMain != null,
                    )
                    child.main = measuredMain
                    child.cross = measuredCross
                    child.placeable = placeable
                    val fb = placeable[FirstBaseline]
                    child.hasBaseline = fb != AlignmentLine.Unspecified
                    child.baseline = if (child.hasBaseline) toDp(fb) else measuredCross
                    if (row && align == LayoutAlignment.Baseline && d.margin.top != null && d.margin.bottom != null) {
                        line.baseline = max(line.baseline, child.baseline + box.margin.top)
                        belowBaseline = max(belowBaseline, measuredCross - child.baseline + box.margin.bottom)
                    } else {
                        line.cross = max(line.cross, measuredCross + child.crossMargin)
                    }
                    line.items.add(child)
                }
                line.cross = max(line.cross, line.baseline + belowBaseline)
                return finishLayout(
                    lines = listOf(line),
                    absolutes = absolutes,
                    row = row,
                    rtl = rtl,
                    mainGap = mainGap,
                    crossGap = crossGap,
                    availOuterW = availOuterW,
                    definiteH = definiteH,
                    minWLimit = minWLimit,
                    maxWLimit = maxWLimit,
                    minHLimit = minHLimit,
                    maxHLimit = maxHLimit,
                    borderFinal = borderFinal,
                    paddingFinal = paddingFinal,
                    edge = edge,
                    constraints = constraints,
                    maxW = maxW,
                    maxH = maxH,
                    densityVal = densityVal,
                )
            }
        }

        // General CSS Flexbox path (definiteMain != null or wrap == true).
        // Calls maxIntrinsic* ONLY for children without explicit basis/size/aspectRatio;
        // calls minIntrinsic* ONLY when line actually overflows and needs shrink.
        val items = ArrayList<FlexChild>(inFlow.size)
        for (i in inFlow.indices) {
            val (measurable, data) = inFlow[i]
            val box = resolveItemBox(data, innerWForBasis, innerHForBasis)
            val align = if (data.alignSelf == LayoutAlignment.Auto) style.alignItems else data.alignSelf
            val crossPreferred = if (row) box.height else box.width
            val crossLimits = if (row) box.yLimits else box.xLimits
            val hasAutoCrossMargins = if (row) data.margin.top == null || data.margin.bottom == null
            else data.margin.left == null || data.margin.right == null
            val stretchedCross = if (!style.wrap && align == LayoutAlignment.Stretch && !hasAutoCrossMargins) {
                definiteCross?.let { crossLimits.clamp(it - if (row) box.margin.vertical else box.margin.horizontal) }
            } else null
            val crossHint = crossPreferred?.let(crossLimits::clamp) ?: stretchedCross
            val crossHintPx = crossHint?.let(::toNonNegPx) ?: Constraints.Infinity

            val preferredMain = if (row) box.width else box.height
            val basisValue = data.basis?.resolve(definiteMain)?.let { v ->
                val e = if (row) box.edge.horizontal else box.edge.vertical
                max(0.0, v) + if (data.boxSizing == LayoutBoxSizing.BorderBox) 0.0 else e
            }
            val explicitBase = basisValue
                ?: (if (data.basis == null) preferredMain else null)
                ?: crossHint?.let { box.transferred(it, row) }
            val base = explicitBase ?: if (row) {
                toDp(measurable.maxIntrinsicWidth(crossHintPx))
            } else {
                val widthForHeight = crossHintPx.takeIf { it != Constraints.Infinity }
                    ?: innerWForBasis?.let { toNonNegPx(max(0.0, it - box.margin.horizontal)) }
                    ?: Constraints.Infinity
                toDp(measurable.maxIntrinsicHeight(widthForHeight))
            }

            val limits = if (row) box.xLimits else box.yLimits
            items.add(
                FlexChild(
                    measurable = measurable,
                    box = box,
                    row = row,
                    base = base,
                    limits = limits,
                    align = align,
                    crossHintPx = crossHintPx,
                    crossPreferred = crossPreferred,
                    preferredMain = preferredMain,
                    hasExplicitMain = explicitBase != null,
                ),
            )
        }

        // Step 2: Line breaking
        val lines = ArrayList<FlexLine>(1)
        var currentLine = FlexLine()
        var occupied = 0.0
        for (item in items) {
            val outer = item.main + item.mainMargin
            if (style.wrap && definiteMain != null && currentLine.items.isNotEmpty() &&
                occupied + mainGap + outer > definiteMain + FLEX_EPSILON
            ) {
                lines.add(currentLine)
                currentLine = FlexLine()
                occupied = 0.0
            }
            occupied += outer + if (currentLine.items.isEmpty()) 0.0 else mainGap
            currentLine.items.add(item)
        }
        if (currentLine.items.isNotEmpty()) lines.add(currentLine)

        // Step 3: Solve flexible main-axis lengths per line
        for (line in lines) {
            if (definiteMain != null) {
                flexSolve(line.items, definiteMain - mainGap * (line.items.size - 1), definiteMain, innerWForBasis, ::toDp, ::toNonNegPx)
            }
        }

        // Step 3b: For wrapping containers with align-content: stretch and definite cross size,
        // estimate natural cross sizes of lines first so stretched items can be measured ONCE at final stretched height.
        val preStretchedLineCross: DoubleArray? = if (style.wrap && definiteCross != null && style.alignContent == LayoutAlignment.Stretch) {
            val nat = DoubleArray(lines.size)
            for (li in lines.indices) {
                var lc = 0.0
                for (it in lines[li].items) {
                    val c = (if (row) it.box.height else it.box.width)?.let(it.crossLimits::clamp)
                        ?: it.box.transferred(it.main, !row)?.let(it.crossLimits::clamp)
                        ?: if (it.align != LayoutAlignment.Stretch) {
                            if (row) toDp(it.measurable.maxIntrinsicHeight(toNonNegPx(it.main)))
                            else toDp(it.measurable.maxIntrinsicWidth(toNonNegPx(it.main)))
                        } else it.crossLimits.min
                    lc = max(lc, c + it.crossMargin)
                }
                nat[li] = lc
            }
            val totalNat = nat.sum() + crossGap * max(0, lines.size - 1)
            val extra = max(0.0, definiteCross - totalNat) / lines.size
            DoubleArray(lines.size) { nat[it] + extra }
        } else null

        // Step 4: Measure each child strictly ONCE
        for (li in lines.indices) {
            val line = lines[li]
            val lineCrossHint: Double? = preStretchedLineCross?.get(li)
                ?: (if (!style.wrap) definiteCross else null)
                ?: if (!style.wrap && line.items.any { it.align == LayoutAlignment.Stretch && !it.crossExplicit }) {
                    var maxC = 0.0
                    for (it in line.items) {
                        val c = if (row) {
                            it.box.height?.let(it.box.yLimits::clamp)
                                ?: it.box.transferred(it.main, false)?.let(it.box.yLimits::clamp)
                                ?: if (it.align != LayoutAlignment.Stretch) toDp(it.measurable.maxIntrinsicHeight(toNonNegPx(it.main))) else 0.0
                        } else {
                            it.box.width?.let(it.box.xLimits::clamp)
                                ?: it.box.transferred(it.main, true)?.let(it.box.xLimits::clamp)
                                ?: if (it.align != LayoutAlignment.Stretch) toDp(it.measurable.maxIntrinsicWidth(toNonNegPx(it.main))) else 0.0
                        }
                        maxC = max(maxC, c + it.crossMargin)
                    }
                    maxC.takeIf { it > 0.0 }
                } else null

            var belowBaseline = 0.0
            for (item in line.items) {
                val d = item.box.item
                val hasAutoCrossMargins = if (row) d.margin.top == null || d.margin.bottom == null
                else d.margin.left == null || d.margin.right == null
                val stretchTarget = if (item.align == LayoutAlignment.Stretch && !item.crossExplicit && !hasAutoCrossMargins) {
                    lineCrossHint?.let { item.crossLimits.clamp(max(0.0, it - item.crossMargin)) }
                } else null

                val crossExplicitSize = (if (row) item.box.height else item.box.width)?.let(item.crossLimits::clamp)
                    ?: item.box.transferred(item.main, !row)?.let(item.crossLimits::clamp)
                val targetCross = crossExplicitSize ?: stretchTarget

            val lockMain = item.hasExplicitMain || item.flexedMain
                val mainPx = toNonNegPx(item.main)
                val childConstraints = if (row) {
                    val minWChild = if (lockMain) mainPx else toNonNegPx(item.box.xLimits.min)
                    val maxWChild = if (lockMain) mainPx
                    else if (item.box.xLimits.max.isFinite()) toNonNegPx(item.box.xLimits.max)
                    else Constraints.Infinity
                    val minH = if (targetCross != null) toNonNegPx(targetCross) else toNonNegPx(item.box.yLimits.min)
                    val maxHChild = if (targetCross != null) toNonNegPx(targetCross)
                    else if (item.box.yLimits.max.isFinite()) toNonNegPx(item.box.yLimits.max)
                    else Constraints.Infinity
                    Constraints(minWidth = minWChild, maxWidth = max(minWChild, maxWChild), minHeight = minH, maxHeight = max(minH, maxHChild))
                } else {
                    val minW = if (targetCross != null) toNonNegPx(targetCross) else toNonNegPx(item.box.xLimits.min)
                    val maxWChild = if (targetCross != null) toNonNegPx(targetCross)
                    else if (item.box.xLimits.max.isFinite()) toNonNegPx(item.box.xLimits.max)
                    else Constraints.Infinity
                    val minHChild = if (lockMain) mainPx else toNonNegPx(item.box.yLimits.min)
                    val maxHChild = if (lockMain) mainPx
                    else if (item.box.yLimits.max.isFinite()) toNonNegPx(item.box.yLimits.max)
                    else Constraints.Infinity
                    Constraints(minWidth = minW, maxWidth = max(minW, maxWChild), minHeight = minHChild, maxHeight = max(minHChild, maxHChild))
                }
                val placeable = item.measurable.measure(childConstraints)
                item.placeable = placeable
                if (!lockMain) item.main = if (row) toDp(placeable.width) else toDp(placeable.height)
                item.cross = if (row) toDp(placeable.height) else toDp(placeable.width)
                val fb = placeable[FirstBaseline]
                item.hasBaseline = fb != AlignmentLine.Unspecified
                item.baseline = if (item.hasBaseline) toDp(fb) else item.cross
                if (row && item.align == LayoutAlignment.Baseline && d.margin.top != null && d.margin.bottom != null) {
                    line.baseline = max(line.baseline, item.baseline + item.box.margin.top)
                    belowBaseline = max(belowBaseline, item.cross - item.baseline + item.box.margin.bottom)
                } else {
                    line.cross = max(line.cross, item.cross + item.crossMargin)
                }
            }
            line.cross = max(line.cross, line.baseline + belowBaseline)
            if (preStretchedLineCross != null) {
                line.cross = max(line.cross, preStretchedLineCross[li])
            }
        }

        return finishLayout(
            lines = lines,
            absolutes = absolutes,
            row = row,
            rtl = rtl,
            mainGap = mainGap,
            crossGap = crossGap,
            availOuterW = availOuterW,
            definiteH = definiteH,
            minWLimit = minWLimit,
            maxWLimit = maxWLimit,
            minHLimit = minHLimit,
            maxHLimit = maxHLimit,
            borderFinal = borderFinal,
            paddingFinal = paddingFinal,
            edge = edge,
            constraints = constraints,
            maxW = maxW,
            maxH = maxH,
            densityVal = densityVal,
            preStretched = preStretchedLineCross != null,
        )
    }

    private fun MeasureScope.finishLayout(
        lines: List<FlexLine>,
        absolutes: List<Pair<Measurable, KilnFlexItemData>>,
        row: Boolean,
        rtl: Boolean,
        mainGap: Double,
        crossGap: Double,
        availOuterW: Double?,
        definiteH: Double?,
        minWLimit: Double,
        maxWLimit: Double,
        minHLimit: Double,
        maxHLimit: Double,
        borderFinal: Edges,
        paddingFinal: Edges,
        edge: Edges,
        constraints: Constraints,
        maxW: Double?,
        maxH: Double?,
        densityVal: Double,
        preStretched: Boolean = false,
    ): MeasureResult {
        fun toDp(px: Int): Double = px.toDouble() / densityVal
        fun toPx(dp: Double): Int = (dp * densityVal).roundToInt()
        fun toNonNegPx(dp: Double): Int = max(0, toPx(dp))

        val naturalMain = lines.maxOfOrNull { line ->
            line.items.sumOf { it.main + it.mainMargin } + mainGap * (line.items.size - 1)
        } ?: 0.0
        val naturalCross = lines.sumOf { it.cross } + crossGap * max(0, lines.size - 1)

        val outerW = (availOuterW ?: (edge.horizontal + if (row) naturalMain else naturalCross).coerceIn(minWLimit, maxWLimit))
            .coerceIn(toDp(constraints.minWidth), maxW ?: Double.POSITIVE_INFINITY)
        val outerH = (definiteH ?: (edge.vertical + if (row) naturalCross else naturalMain).coerceIn(minHLimit, maxHLimit))
            .coerceIn(toDp(constraints.minHeight), maxH ?: Double.POSITIVE_INFINITY)

        val contentW = max(0.0, outerW - edge.horizontal)
        val contentH = max(0.0, outerH - edge.vertical)
        val finalMainSize = if (row) contentW else contentH
        val finalCrossSize = if (row) contentH else contentW

        // For wrapping containers with pre-stretched lines, line.cross already includes the stretched cross space
        val crossFree = if (preStretched) 0.0 else finalCrossSize - naturalCross
        val (crossOffset, extraCrossGap) = distribute(style.alignContent, crossFree, lines.size)
        var crossCursor = if (style.wrap) crossOffset else 0.0

        val placements = ArrayList<ChildPlacement>(lines.sumOf { it.items.size } + absolutes.size)
        for (lineIndex in lines.indices) {
            val line = lines[lineIndex]
            if (!style.wrap) line.cross = finalCrossSize
            else if (style.alignContent == LayoutAlignment.Stretch && crossFree > 0.0) line.cross += crossFree / lines.size

            val free = finalMainSize - line.items.sumOf { it.main + it.mainMargin } - mainGap * (line.items.size - 1)
            var autoCount = 0
            for (item in line.items) {
                val m = item.box.item.margin
                if (if (row) m.left == null else m.top == null) autoCount++
                if (if (row) m.right == null else m.bottom == null) autoCount++
            }
            val auto = if (autoCount > 0) max(0.0, free) / autoCount else 0.0
            val (lead, spacing) = distribute(style.justifyContent, if (auto > 0.0) 0.0 else free, line.items.size)
            var mainCursor = lead

            for (item in line.items) {
                val d = item.box.item
                val m = d.margin
                val margin = item.box.margin
                val mainBefore = if (!row) m.top?.let { margin.top } else if (rtl) m.right?.let { margin.right } else m.left?.let { margin.left }
                val mainAfter = if (!row) m.bottom?.let { margin.bottom } else if (rtl) m.left?.let { margin.left } else m.right?.let { margin.right }
                val crossBefore = if (row) m.top?.let { margin.top } else if (rtl) m.right?.let { margin.right } else m.left?.let { margin.left }
                val crossAfter = if (row) m.bottom?.let { margin.bottom } else if (rtl) m.left?.let { margin.left } else m.right?.let { margin.right }

                val crossRoom = line.cross - item.cross - item.crossMargin
                val crossAlign = when {
                    crossBefore == null && crossAfter == null -> max(0.0, crossRoom) / 2.0
                    crossBefore == null -> max(0.0, crossRoom)
                    crossAfter == null -> 0.0
                    row && item.align == LayoutAlignment.Baseline -> line.baseline - item.baseline - crossBefore
                    else -> distribute(item.align, crossRoom, 1).first
                }
                mainCursor += mainBefore ?: auto
                val mainPos = if (row && rtl) finalMainSize - mainCursor - item.main else mainCursor
                val crossStart = crossCursor + (crossBefore ?: 0.0) + crossAlign
                val crossPos = if (!row && rtl) finalCrossSize - crossStart - item.cross else crossStart

                var x = edge.left + if (row) mainPos else crossPos
                var y = edge.top + if (row) crossPos else mainPos
                if (d.position == LayoutPosition.Relative) {
                    val leftOff = d.inset.left?.resolve(contentW)
                    val rightOff = d.inset.right?.resolve(contentW)
                    x += if (rtl && rightOff != null) -rightOff else leftOff ?: -(rightOff ?: 0.0)
                    val topOff = d.inset.top?.resolve(contentH)
                    val bottomOff = d.inset.bottom?.resolve(contentH)
                    y += topOff ?: -(bottomOff ?: 0.0)
                }
                val isBaseAligned = row && item.align == LayoutAlignment.Baseline && crossBefore != null && crossAfter != null
                placements.add(
                    ChildPlacement(
                        placeable = item.placeable!!,
                        x = toPx(x),
                        y = toPx(y),
                        zIndex = effectiveZ(d),
                        baseline = toPx(y + item.baseline),
                        baselineAligned = isBaseAligned,
                        lineIndex = lineIndex,
                    ),
                )
                mainCursor += item.main + (mainAfter ?: auto) + mainGap + spacing
            }
            crossCursor += line.cross + crossGap + if (style.wrap) extraCrossGap else 0.0
        }

        // Propagate CSS Flex container baseline (first baseline-aligned item on line 0, else first flow item)
        val firstFlow = placements.firstOrNull()
        val baselineSource = placements.firstOrNull { it.lineIndex == 0 && it.baselineAligned } ?: firstFlow
        val containerBaseline = baselineSource?.baseline

        // Measure and place absolute children relative to container's padding-box
        if (absolutes.isNotEmpty()) {
            val padBoxW = max(0.0, outerW - borderFinal.horizontal)
            val padBoxH = max(0.0, outerH - borderFinal.vertical)
            placements.addAll(
                placeAbsolutes(
                    absolutes, padBoxW, padBoxH, borderFinal.left, borderFinal.top,
                    paddingFinal.left, paddingFinal.top, contentW, contentH, rtl, densityVal,
                ),
            )
        }

        val alignmentLines: Map<AlignmentLine, Int> =
            if (containerBaseline != null) mapOf(FirstBaseline to containerBaseline) else emptyMap()
        return layout(toNonNegPx(outerW), toNonNegPx(outerH), alignmentLines) {
            for (p in placements) {
                p.placeable.place(p.x, p.y, p.zIndex)
            }
        }
    }

    private fun placeAbsolutes(
        absolutes: List<Pair<Measurable, KilnFlexItemData>>,
        boxW: Double,
        boxH: Double,
        originX: Double,
        originY: Double,
        contentOffX: Double,
        contentOffY: Double,
        contentW: Double,
        contentH: Double,
        rtl: Boolean,
        densityVal: Double,
    ): List<ChildPlacement> {
        fun toDp(px: Int) = px.toDouble() / densityVal
        fun toPx(dp: Double) = (dp * densityVal).roundToInt()
        fun toNonNegPx(dp: Double) = max(0, toPx(dp))

        val out = ArrayList<ChildPlacement>(absolutes.size)
        for ((measurable, d) in absolutes) {
            val box = resolveItemBox(d, boxW, boxH)
            val left = d.inset.left?.resolve(boxW)
            val right = d.inset.right?.resolve(boxW)
            val top = d.inset.top?.resolve(boxH)
            val bottom = d.inset.bottom?.resolve(boxH)
            val row = style.direction == FlexDirection.Row
            val m = d.margin

            val bothInline = left != null && right != null
            val blockStretch = d.alignSelf == LayoutAlignment.Auto ||
                (d.alignSelf == LayoutAlignment.Stretch && m.top != null && m.bottom != null)
            val fitWidth = if (left != null && right != null) boxW - left - right - box.margin.horizontal else null
            val fitHeight = if (top != null && bottom != null) boxH - top - bottom - box.margin.vertical else null

            val stretchHeight = box.height == null && blockStretch &&
                (d.aspectRatio == null || d.alignSelf == LayoutAlignment.Stretch || (!bothInline && box.width == null))
            var targetH: Double? = box.height?.let(box.yLimits::clamp)
                ?: fitHeight?.takeIf { stretchHeight }?.let { box.yLimits.clamp(max(0.0, it)) }
            var targetW: Double? = box.width?.let(box.xLimits::clamp)
                ?: fitWidth?.takeIf { box.width == null && (d.aspectRatio == null || targetH == null) }
                    ?.let { box.xLimits.clamp(max(0.0, it)) }

            if (d.aspectRatio != null) {
                if (targetW != null && targetH == null) {
                    targetH = box.transferred(targetW, false)?.let(box.yLimits::clamp)
                } else if (targetH != null && targetW == null) {
                    targetW = box.transferred(targetH, true)?.let(box.xLimits::clamp)
                }
            }

            val minWPx = if (targetW != null) toNonNegPx(targetW) else toNonNegPx(box.xLimits.min)
            val maxWPx = if (targetW != null) toNonNegPx(targetW)
            else if (box.xLimits.max.isFinite()) toNonNegPx(box.xLimits.max)
            else if (left != null || right != null) toNonNegPx(max(0.0, boxW - (left ?: 0.0) - (right ?: 0.0)))
            else toNonNegPx(boxW)

            val minHPx = if (targetH != null) toNonNegPx(targetH) else toNonNegPx(box.yLimits.min)
            val maxHPx = if (targetH != null) toNonNegPx(targetH)
            else if (box.yLimits.max.isFinite()) toNonNegPx(box.yLimits.max)
            else Constraints.Infinity

            val placeable = measurable.measure(
                Constraints(minWidth = minWPx, maxWidth = max(minWPx, maxWPx), minHeight = minHPx, maxHeight = max(minHPx, maxHPx)),
            )
            val w = toDp(placeable.width)
            val h = toDp(placeable.height)

            val align = if (d.alignSelf == LayoutAlignment.Auto) style.alignItems else d.alignSelf
            fun axisOffset(
                start: Double?,
                end: Double?,
                base: Double,
                staticBase: Double,
                available: Double,
                staticAvailable: Double,
                used: Double,
                before: Double?,
                after: Double?,
                alignment: LayoutAlignment,
                staticReverse: Boolean,
                axisIsInline: Boolean,
            ): Double {
                val margins = (before ?: 0.0) + (after ?: 0.0)
                val staticFree = staticAvailable - used - margins
                if (start == null && end == null) {
                    val shift = distribute(alignment, staticFree, 1).first
                    return staticBase + (before ?: 0.0) + if (staticReverse) staticFree - shift else shift
                }
                val reverse = axisIsInline && rtl
                val free = available - used - (start ?: 0.0) - (end ?: 0.0) - margins
                if (start != null && end != null) {
                    if (before == null && after == null) {
                        val gap = if (free >= 0.0 || !axisIsInline) free / 2.0 else if (reverse) free else 0.0
                        return base + start + gap
                    }
                    if (before == null) return base + start + free
                    if (after == null) return base + start + before
                    if (!axisIsInline && d.alignSelf != LayoutAlignment.Auto) {
                        val aligned = start + distribute(d.alignSelf, free, 1).first
                        return base + aligned.coerceIn(0.0, max(0.0, available - used - margins)) + before
                    }
                }
                return if (end != null && (start == null || reverse)) base + available - end - used - (after ?: 0.0)
                else base + (start ?: 0.0) + (before ?: 0.0)
            }

            val x = axisOffset(
                left, right, originX, originX + contentOffX, boxW, contentW, w,
                m.left?.let { box.margin.left }, m.right?.let { box.margin.right },
                if (row) style.justifyContent else align, rtl, axisIsInline = true,
            )
            val y = axisOffset(
                top, bottom, originY, originY + contentOffY, boxH, contentH, h,
                m.top?.let { box.margin.top }, m.bottom?.let { box.margin.bottom },
                if (row) align else style.justifyContent, false, axisIsInline = false,
            )
            out.add(ChildPlacement(placeable, toPx(x), toPx(y), effectiveZ(d)))
        }
        return out
    }

    // === Intrinsic measurement for nested KilnFlex containers ===

    private fun IntrinsicMeasureScope.intrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int, minimum: Boolean): Int {
        val densityVal = density.toDouble()
        fun toDp(px: Int) = px.toDouble() / densityVal
        fun toPx(dp: Double) = max(0, (dp * densityVal).roundToInt())
        val (border, padding) = containerEdges(null)
        val edge = border + padding
        // CSS automatic min-size ignores preferred style.width (uses content min-width);
        // max-content respects explicit style.width.
        if (!minimum) {
            val explicitW = style.width?.resolve(null)?.let {
                if (style.boxSizing == LayoutBoxSizing.BorderBox) max(it, edge.horizontal) else max(it, 0.0) + edge.horizontal
            }
            if (explicitW != null) return toPx(explicitW)
        }

        val row = style.direction == FlexDirection.Row
        var sum = 0.0
        var maxItem = 0.0
        var count = 0
        for (m in measurables) {
            val d = (m.parentData as? KilnFlexItemData) ?: KilnFlexItemData.Default
            if (d.display == LayoutDisplay.None || d.position == LayoutPosition.Absolute) continue
            val box = resolveItemBox(d, null, null)
            val w = (if (!minimum) box.width?.let(box.xLimits::clamp) else null) ?: toDp(
                if (minimum) m.minIntrinsicWidth(height) else m.maxIntrinsicWidth(height),
            )
            val outer = (if (minimum) max(box.edge.horizontal, w) else box.xLimits.clamp(w)) + box.margin.horizontal
            sum += outer
            maxItem = max(maxItem, outer)
            count++
        }
        val contentW = if (!row || (minimum && style.wrap)) maxItem else sum + style.columnGapDp * max(0, count - 1)
        return toPx(edge.horizontal + contentW)
    }

    private fun IntrinsicMeasureScope.intrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int, minimum: Boolean): Int {
        val densityVal = density.toDouble()
        fun toDp(px: Int) = px.toDouble() / densityVal
        fun toPx(dp: Double) = max(0, (dp * densityVal).roundToInt())
        val widthDp = if (width != Constraints.Infinity) toDp(width) else null
        val (border, padding) = containerEdges(widthDp)
        val edge = border + padding
        if (!minimum) {
            val explicitH = style.height?.resolve(null)?.let {
                if (style.boxSizing == LayoutBoxSizing.BorderBox) max(it, edge.vertical) else max(it, 0.0) + edge.vertical
            }
            if (explicitH != null) return toPx(explicitH)
        }

        val row = style.direction == FlexDirection.Row
        val availChildW = widthDp?.let { max(0, toPx(max(0.0, it - edge.horizontal))) } ?: Constraints.Infinity
        var sum = 0.0
        var maxItem = 0.0
        var count = 0
        for (m in measurables) {
            val d = (m.parentData as? KilnFlexItemData) ?: KilnFlexItemData.Default
            if (d.display == LayoutDisplay.None || d.position == LayoutPosition.Absolute) continue
            val box = resolveItemBox(d, widthDp?.let { max(0.0, it - edge.horizontal) }, null)
            val h = (if (!minimum) box.height?.let(box.yLimits::clamp) else null) ?: toDp(
                if (minimum) m.minIntrinsicHeight(availChildW) else m.maxIntrinsicHeight(availChildW),
            )
            val outer = (if (minimum) max(box.edge.vertical, h) else box.yLimits.clamp(h)) + box.margin.vertical
            sum += outer
            maxItem = max(maxItem, outer)
            count++
        }
        val contentH = if (row) maxItem else sum + style.rowGapDp * max(0, count - 1)
        return toPx(edge.vertical + contentH)
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int =
        intrinsicWidth(measurables, height, minimum = true)

    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int =
        intrinsicWidth(measurables, height, minimum = false)

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        intrinsicHeight(measurables, width, minimum = true)

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        intrinsicHeight(measurables, width, minimum = false)

    override fun equals(other: Any?): Boolean = other is KilnFlexMeasurePolicy && style == other.style
    override fun hashCode(): Int = style.hashCode()
}
