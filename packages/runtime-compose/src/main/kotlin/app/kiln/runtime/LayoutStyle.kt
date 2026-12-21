package app.kiln.runtime

/** CSS length normalized to dp and a percentage in CSS units (50 means 50%). */
data class LayoutLength(val dp: Double = 0.0, val percent: Double? = null) {
    internal fun resolve(basis: Double?): Double? =
        if (percent == null) dp else basis?.let { dp + it * percent / 100 }
}

enum class LayoutDisplay { Flex, InlineFlex, Block, InlineBlock, None }
enum class FlexDirection { Row, Column }
enum class LayoutAlignment { Auto, Start, End, Center, Stretch, Baseline, SpaceBetween, SpaceAround, SpaceEvenly }
enum class LayoutPosition { Static, Relative, Absolute }
enum class LayoutBoxSizing { BorderBox, ContentBox }
enum class LayoutOverflow { Visible, Hidden }
enum class LayoutDirection { Ltr, Rtl }

data class LayoutEdges<T>(val top: T, val right: T, val bottom: T, val left: T) {
    constructor(all: T) : this(all, all, all, all)
}

/** Resolved CSS longhands. Null lengths represent auto (none for maximum sizes). */
data class LayoutStyle(
    val display: LayoutDisplay = LayoutDisplay.Flex,
    val direction: FlexDirection = FlexDirection.Row,
    val wrap: Boolean = false,
    val grow: Double = 0.0,
    val shrink: Double = 1.0,
    val basis: LayoutLength? = null,
    val justifyContent: LayoutAlignment = LayoutAlignment.Start,
    val alignItems: LayoutAlignment = LayoutAlignment.Stretch,
    val alignSelf: LayoutAlignment = LayoutAlignment.Auto,
    val alignContent: LayoutAlignment = LayoutAlignment.Stretch,
    val rowGap: Double = 0.0,
    val columnGap: Double = 0.0,
    val width: LayoutLength? = null,
    val height: LayoutLength? = null,
    val minWidth: LayoutLength? = null,
    val minHeight: LayoutLength? = null,
    val maxWidth: LayoutLength? = null,
    val maxHeight: LayoutLength? = null,
    val margin: LayoutEdges<LayoutLength?> = LayoutEdges(LayoutLength()),
    val padding: LayoutEdges<LayoutLength> = LayoutEdges(LayoutLength()),
    val border: LayoutEdges<Double> = LayoutEdges(0.0),
    val boxSizing: LayoutBoxSizing = LayoutBoxSizing.BorderBox,
    val aspectRatio: Double? = null,
    val position: LayoutPosition = LayoutPosition.Static,
    val inset: LayoutEdges<LayoutLength?> = LayoutEdges(null),
    val zIndex: Int? = null,
    val overflow: LayoutOverflow = LayoutOverflow.Visible,
    val layoutDirection: LayoutDirection? = null,
)

/** Leaf content measurements in dp. A null width asks for its unconstrained height. */
data class LayoutIntrinsic(
    val minWidth: Double,
    val maxWidth: Double,
    val height: (width: Double?) -> Double,
    val baseline: ((width: Double?) -> Double)? = null,
) {
    constructor(width: Double, height: Double) : this(width, width, { height })
}
