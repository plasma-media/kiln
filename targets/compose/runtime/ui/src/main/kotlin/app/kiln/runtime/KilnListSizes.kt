package app.kiln.runtime

import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.LayoutModifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.constrain
import kotlin.math.roundToInt

/**
 * The intrinsic answer "not known without measuring". A lazy list composes its items while it is
 * measured, so it cannot tell their sizes before. Padding and sums only make the answer larger, so
 * it survives the layouts between the list and the `KilnFlex` which asked; `KilnFlex` then measures
 * that item instead of using the number.
 */
internal const val KILN_UNKNOWN_SIZE = 1 shl 16

/** A known content size stays below [KILN_UNKNOWN_SIZE]; a list this long only shrinks to its room. */
private const val LONGEST_KNOWN = 48_000

/** Stands for "no limit" along a scrolling axis, within what `Constraints` can hold. */
internal const val UNBOUNDED_ROOM = 1 shl 17

/**
 * What a `VirtualList` answers to its parents. A lazy layout of Compose throws on an intrinsic
 * question and on an unbounded scrolling axis; the DOM list answers both, so this one does too:
 * along the list it is all the items (exact with `itemSize`, as `scrollHeight` of the DOM spacers),
 * and without a limit it grows to them.
 */
internal data class KilnListSizes(
    val horizontal: Boolean,
    val count: Int,
    val itemSize: Double?,
    val spacing: Dp,
    /** `padding` of the list at both ends of the scrolling axis. */
    val padding: Dp,
) : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val bounded = if (horizontal) constraints.hasBoundedWidth else constraints.hasBoundedHeight
        val placeable = measurable.measure(
            if (bounded) constraints else constraints.unbounded(horizontal),
        )
        return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }

    private fun IntrinsicMeasureScope.content(): Int {
        val size = itemSize ?: return KILN_UNKNOWN_SIZE
        val length = count * (size * density).roundToInt().toLong() +
            (count - 1).coerceAtLeast(0) * spacing.roundToPx().toLong() + padding.roundToPx()
        return length.coerceIn(0L, LONGEST_KNOWN.toLong()).toInt()
    }

    private fun IntrinsicMeasureScope.width() = if (horizontal) content() else KILN_UNKNOWN_SIZE
    private fun IntrinsicMeasureScope.height() = if (horizontal) KILN_UNKNOWN_SIZE else content()

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) = width()
    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) = width()
    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = height()
    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = height()
}

/**
 * Before the scroll of a `Scroll`: Compose throws when a scroll is measured without a limit along its
 * axis, as inside another scroll. CSS gives such an element the size of its content.
 */
internal data class KilnUnboundedScroll(val horizontal: Boolean) : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val bounded = if (horizontal) constraints.hasBoundedWidth else constraints.hasBoundedHeight
        val placeable = measurable.measure(if (bounded) constraints else constraints.unbounded(horizontal))
        return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) =
        measurable.minIntrinsicWidth(height)
    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) =
        measurable.maxIntrinsicWidth(height)
    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        measurable.minIntrinsicHeight(width)
    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        measurable.maxIntrinsicHeight(width)
}

private fun Constraints.unbounded(horizontal: Boolean) =
    if (horizontal) Constraints.fitPrioritizingWidth(minWidth, UNBOUNDED_ROOM, minHeight, maxHeight)
    else Constraints.fitPrioritizingHeight(minWidth, maxWidth, minHeight, UNBOUNDED_ROOM)

/**
 * `widthIn` of a list. The stock modifier clamps the intrinsic answer too, so
 * [KILN_UNKNOWN_SIZE] would become `max` and the list would take `max-width` instead of its
 * content. Here the unknown answer passes and the limit applies when the list is measured.
 */
fun Modifier.kilnListWidthIn(min: Dp = Dp.Unspecified, max: Dp = Dp.Unspecified): Modifier =
    then(KilnListBounds(true, min, max))

/** `heightIn` of a list, see [kilnListWidthIn]. */
fun Modifier.kilnListHeightIn(min: Dp = Dp.Unspecified, max: Dp = Dp.Unspecified): Modifier =
    then(KilnListBounds(false, min, max))

private data class KilnListBounds(val width: Boolean, val min: Dp, val max: Dp) : LayoutModifier {
    private fun Density.high() = if (max == Dp.Unspecified) Constraints.Infinity else max.roundToPx().coerceAtLeast(0)
    private fun Density.low() = if (min == Dp.Unspecified) 0 else min.roundToPx().coerceIn(0, high())

    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val low = low()
        val high = high()
        val placeable = measurable.measure(
            constraints.constrain(
                if (width) Constraints(minWidth = low, maxWidth = high) else Constraints(minHeight = low, maxHeight = high),
            ),
        )
        return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }

    private fun Density.bounded(answer: Int) = if (answer >= KILN_UNKNOWN_SIZE) answer else answer.coerceIn(low(), high())

    /** The size given to a question about the other axis stays inside the limits, as in `sizeIn`. */
    private fun Density.asked(size: Int) = if (size == Constraints.Infinity) size else size.coerceIn(low(), high())

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) =
        if (width) bounded(measurable.minIntrinsicWidth(height)) else measurable.minIntrinsicWidth(asked(height))
    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) =
        if (width) bounded(measurable.maxIntrinsicWidth(height)) else measurable.maxIntrinsicWidth(asked(height))
    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        if (this@KilnListBounds.width) measurable.minIntrinsicHeight(asked(width)) else bounded(measurable.minIntrinsicHeight(width))
    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        if (this@KilnListBounds.width) measurable.maxIntrinsicHeight(asked(width)) else bounded(measurable.maxIntrinsicHeight(width))
}

/**
 * Before a `BoxWithConstraints`, which a percentage of an unknown size needs and which, like a lazy
 * list, throws on an intrinsic question: it answers [KILN_UNKNOWN_SIZE], so `KilnFlex` measures it.
 * As in CSS, such a percentage behaves as `auto` until the containing block has its size.
 */
fun Modifier.kilnSubcomposed(): Modifier = then(KilnSubcomposed)

private object KilnSubcomposed : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val placeable = measurable.measure(constraints)
        return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) = KILN_UNKNOWN_SIZE
    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) = KILN_UNKNOWN_SIZE
    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = KILN_UNKNOWN_SIZE
    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) = KILN_UNKNOWN_SIZE
}
