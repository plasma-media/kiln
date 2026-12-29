package app.kiln.runtime

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.State
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorProducer
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.node.LayoutModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/*
 * KILN-93: a running value of a transition is handed over as its state, not as its number, and is
 * read where it is used. A frame of the transition then measures or draws, and composes nothing.
 */

/**
 * A border-box length in dp which follows [state] through the arithmetic of [kilnOuter] and
 * [kilnClamp]; the rest are constants of the composition.
 */
@Immutable
data class KilnRunningLength(
    val state: State<Float>,
    val contentBox: Boolean = false,
    val edge: Double = 0.0,
    val min: Double? = null,
    val max: Double? = null,
) {
    /** Reads the running value: call it from measurement, never from a composition. */
    val value: Double
        get() {
            val number = state.value.toDouble()
            val outer = if (contentBox) number.coerceAtLeast(0.0) + edge else kotlin.math.max(number, edge)
            return outer.coerceIn(min ?: Double.NEGATIVE_INFINITY, max ?: Double.POSITIVE_INFINITY)
        }
}

/** `Modifier.width` of a running length. */
fun Modifier.kilnRunningWidth(length: KilnRunningLength): Modifier = then(KilnRunningSizeElement(length, true))

/** `Modifier.height` of a running length. */
fun Modifier.kilnRunningHeight(length: KilnRunningLength): Modifier = then(KilnRunningSizeElement(length, false))

private data class KilnRunningSizeElement(val length: KilnRunningLength, val horizontal: Boolean) :
    ModifierNodeElement<KilnRunningSizeNode>() {
    override fun create() = KilnRunningSizeNode(length, horizontal)
    override fun update(node: KilnRunningSizeNode) {
        node.length = length
        node.horizontal = horizontal
    }
}

/** `SizeNode` of Compose for one fixed side, whose size is asked for in every measurement. */
private class KilnRunningSizeNode(var length: KilnRunningLength, var horizontal: Boolean) :
    Modifier.Node(), LayoutModifierNode {
    private fun Density.px(): Int = length.value.dp.roundToPx().coerceAtLeast(0)

    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        val px = px()
        val placeable = measurable.measure(
            if (horizontal) {
                val width = constraints.constrainWidth(px)
                constraints.copy(minWidth = width, maxWidth = width)
            } else {
                val height = constraints.constrainHeight(px)
                constraints.copy(minHeight = height, maxHeight = height)
            },
        )
        return layout(placeable.width, placeable.height) { placeable.placeRelative(0, 0) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) =
        if (horizontal) px() else measurable.minIntrinsicWidth(height)

    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int) =
        if (horizontal) px() else measurable.maxIntrinsicWidth(height)

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        if (horizontal) measurable.minIntrinsicHeight(width) else px()

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int) =
        if (horizontal) measurable.maxIntrinsicHeight(width) else px()
}

/** The colour a running `color` hands to the texts below, which ask for it where they draw. */
@Immutable
data class KilnRunningInk(val state: State<Color>) : ColorProducer {
    override fun invoke(): Color = state.value
}

/** [kilnLateStockBorder] of a running colour. */
fun Modifier.kilnLateStockBorder(width: Dp, shape: Shape, color: State<Color>): Modifier =
    kilnLateStockBorder(width, shape) { color.value }
