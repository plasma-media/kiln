package app.kiln.runtime

import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.LayoutModifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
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
private const val UNBOUNDED_ROOM = 1 shl 17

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
            when {
                bounded -> constraints
                horizontal -> Constraints.fitPrioritizingWidth(
                    constraints.minWidth, UNBOUNDED_ROOM, constraints.minHeight, constraints.maxHeight,
                )
                else -> Constraints.fitPrioritizingHeight(
                    constraints.minWidth, constraints.maxWidth, constraints.minHeight, UNBOUNDED_ROOM,
                )
            },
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
