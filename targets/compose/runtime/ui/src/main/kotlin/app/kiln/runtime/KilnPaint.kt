package app.kiln.runtime

import kotlin.math.max
import kotlin.math.ceil
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection as ComposeLayoutDirection
import kotlin.math.min

data class KilnCorners(
    val topLeft: LayoutLength,
    val topRight: LayoutLength = topLeft,
    val bottomRight: LayoutLength = topLeft,
    val bottomLeft: LayoutLength = topRight,
) {
    internal fun resolve(rect: Rect, density: Float): RoundRect {
        fun corner(length: LayoutLength): CornerRadius =
            CornerRadius(
                length.resolve(rect.width.toDouble() / density)!!.toFloat() * density,
                length.resolve(rect.height.toDouble() / density)!!.toFloat() * density,
            )
        val tl = corner(topLeft)
        val tr = corner(topRight)
        val br = corner(bottomRight)
        val bl = corner(bottomLeft)
        fun limit(side: Float, sum: Float) = if (sum > side) side / sum else 1f
        val scale = minOf(
            limit(rect.width, tl.x + tr.x),
            limit(rect.width, bl.x + br.x),
            limit(rect.height, tl.y + bl.y),
            limit(rect.height, tr.y + br.y),
        )
        return RoundRect(rect, tl * scale, tr * scale, br * scale, bl * scale)
    }
}

/**
 * Stock Compose [Shape] backed by [KilnCorners] so percentage, calc(), and mixed-unit
 * CSS `border-radius` values work directly with `Modifier.dropShadow`, `Modifier.innerShadow`,
 * `Modifier.clip`, and `Modifier.background`.
 */
@androidx.compose.runtime.Immutable
data class KilnCornersShape(val corners: KilnCorners) : Shape {
    override fun createOutline(size: Size, layoutDirection: ComposeLayoutDirection, density: Density): Outline =
        Outline.Rounded(corners.resolve(Rect(Offset.Zero, size), density.density))
}

enum class KilnBorderStyle { Solid, Dashed }

data class KilnBorder(val color: Color = Color.Black, val style: KilnBorderStyle = KilnBorderStyle.Solid)

data class KilnShadow(
    val x: Float,
    val y: Float,
    val blur: Float,
    val spread: Float,
    val color: Color,
    val inset: Boolean = false,
)

fun Modifier.kilnBorder(
    widths: LayoutEdges<Double>,
    borders: LayoutEdges<KilnBorder>,
    corners: KilnCorners = KilnCorners(LayoutLength()),
): Modifier = kilnBorderOf(widths, corners) { borders }

/** A border with themed colours: [borders] is read where it is drawn. */
fun Modifier.kilnThemedBorder(
    theme: KilnTheme,
    widths: LayoutEdges<Double>,
    corners: KilnCorners,
    borders: (KilnTheme) -> LayoutEdges<KilnBorder>,
): Modifier = kilnBorderOf(widths, corners) { borders(theme) }

/**
 * `Modifier.border` of one colour which a state changes: the drawing of the `border` of Compose 1.12 for a
 * rectangle and a rounded rectangle, with [color] asked for where it is drawn. Follows `Border.kt` of
 * AndroidX Compose Foundation, Copyright 2019 The Android Open Source Project, Apache License 2.0.
 */
fun Modifier.kilnLateStockBorder(width: Dp, shape: Shape, color: () -> Color): Modifier = drawWithCache {
    val stroke = min(if (width == Dp.Hairline) 1f else ceil(width.toPx()), ceil(size.minDimension / 2))
    val half = stroke / 2
    val inset = Offset(half, half)
    val inner = Size(size.width - stroke, size.height - stroke)
    val fill = stroke * 2 > size.minDimension
    val outline = shape.createOutline(size, layoutDirection, this)
    if (stroke <= 0f || size.minDimension <= 0f) return@drawWithCache onDrawWithContent { drawContent() }
    val rounded = (outline as? Outline.Rounded)?.roundRect
    val path = if (rounded != null && !rounded.kilnSimple()) Path().apply {
        addRoundRect(rounded)
        if (!fill) op(this, Path().apply { addRoundRect(rounded.kilnInset(stroke)) }, PathOperation.Difference)
    } else null
    onDrawWithContent {
        drawContent()
        val ink = color()
        when {
            path != null -> drawPath(path, ink)
            rounded == null ->
                if (fill) drawRect(ink) else drawRect(ink, inset, inner, style = Stroke(stroke))
            fill -> drawRoundRect(ink, cornerRadius = rounded.topLeftCornerRadius)
            rounded.topLeftCornerRadius.x < half -> clipRect(stroke, stroke, size.width - stroke,
                size.height - stroke, ClipOp.Difference) {
                drawRoundRect(ink, cornerRadius = rounded.topLeftCornerRadius)
            }
            else -> drawRoundRect(ink, inset, inner, rounded.topLeftCornerRadius.kilnShrink(half), Stroke(stroke))
        }
    }
}

/** `RoundRect.isSimple`, which is not public: four equal circular corners. */
private fun RoundRect.kilnSimple() = topLeftCornerRadius.x == topLeftCornerRadius.y &&
    topLeftCornerRadius == topRightCornerRadius && topLeftCornerRadius == bottomRightCornerRadius &&
    topLeftCornerRadius == bottomLeftCornerRadius

private fun CornerRadius.kilnShrink(by: Float) = CornerRadius(max(0f, x - by), max(0f, y - by))

private fun RoundRect.kilnInset(by: Float) = RoundRect(by, by, width - by, height - by,
    topLeftCornerRadius.kilnShrink(by), topRightCornerRadius.kilnShrink(by),
    bottomRightCornerRadius.kilnShrink(by), bottomLeftCornerRadius.kilnShrink(by))

/** A border whose colours or styles a state changes: [borders] is read where it is drawn. */
fun Modifier.kilnLateBorder(
    widths: LayoutEdges<Double>,
    corners: KilnCorners,
    borders: () -> LayoutEdges<KilnBorder>,
): Modifier = kilnBorderOf(widths, corners, borders)

private fun Modifier.kilnBorderOf(
    widths: LayoutEdges<Double>,
    corners: KilnCorners,
    read: () -> LayoutEdges<KilnBorder>,
): Modifier {
    if (widths.top == 0.0 && widths.right == 0.0 && widths.bottom == 0.0 && widths.left == 0.0) return this
    return this.drawWithCache {
        val bounds = Rect(Offset.Zero, size)
        val outer = corners.resolve(bounds, density)
        val edges = widths.toPixels(density)
        val inner = outer.inset(edges)
        val outline = Path().apply { addRoundRect(outer) }
        val innerOutline = Path().apply { addRoundRect(inner) }
        val borders = read()
        val sides = listOf(
            side(outer.topLeft, outer.topRight, inner.topRight, inner.topLeft, edges.top, borders.top),
            side(outer.topRight, outer.bottomRight, inner.bottomRight, inner.topRight, edges.right, borders.right),
            side(outer.bottomRight, outer.bottomLeft, inner.bottomLeft, inner.bottomRight, edges.bottom, borders.bottom),
            side(outer.bottomLeft, outer.topLeft, inner.topLeft, inner.bottomLeft, edges.left, borders.left),
        )
        onDrawWithContent {
            drawContent()
            clipPath(innerOutline, ClipOp.Difference) {
                for ((segment, width, paint, start, end) in sides) {
                    if (width <= 0f || paint.color.alpha == 0f) continue
                    if (paint.style == KilnBorderStyle.Solid) clipPath(segment) { drawPath(outline, paint.color) }
                    else clipPath(outline) {
                        clipPath(segment) {
                            val dash = width * 3
                            drawLine(
                                paint.color, start, end, width * 2,
                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, dash)),
                            )
                        }
                    }
                }
            }
        }
    }
}

fun Modifier.kilnBackgroundLayers(
    backgrounds: List<KilnBackground>,
    corners: KilnCorners = KilnCorners(LayoutLength()),
): Modifier {
    if (backgrounds.isEmpty()) return this
    return kilnLayersOf(corners) { backgrounds }
}

/** Gradients with themed stops: [backgrounds] is read where they are drawn. */
fun Modifier.kilnThemedLayers(
    theme: KilnTheme,
    corners: KilnCorners,
    backgrounds: (KilnTheme) -> List<KilnBackground>,
): Modifier = kilnLayersOf(corners) { backgrounds(theme) }

private fun Modifier.kilnLayersOf(corners: KilnCorners, read: () -> List<KilnBackground>): Modifier {
    return this.drawWithCache {
        val backgrounds = read()
        val bounds = Rect(Offset.Zero, size)
        val outer = corners.resolve(bounds, density)
        val outline = Path().apply { addRoundRect(outer) }
        val layers = backgrounds.asReversed().mapNotNull { layer ->
            val (origin, brush) = layer.brush(size, density) ?: return@mapNotNull null
            fun resolve(value: LayoutLength?, axis: Float) = value?.resolve(axis.toDouble() / density)
                ?.times(density)?.toFloat() ?: axis
            val tile = Size(resolve(layer.width, size.width), resolve(layer.height, size.height))
            Triple(origin, brush, tile to layer.repeat)
        }
        onDrawBehind {
            if (layers.isNotEmpty()) clipPath(outline) {
                for ((origin, brush, sizeAndRepeat) in layers) {
                    val (tile, repeat) = sizeAndRepeat
                    fun aligned(offset: Float, width: Float): Float =
                        if (repeat) ((offset % width) + width) % width - width else offset
                    var x = aligned(origin.x, tile.width)
                    do {
                        var y = aligned(origin.y, tile.height)
                        do {
                            translate(x, y) { drawRect(brush, size = tile) }
                            val next = y + tile.height
                            if (next <= y) break
                            y = next
                        } while (repeat && y < size.height)
                        val next = x + tile.width
                        if (next <= x) break
                        x = next
                    } while (repeat && x < size.width)
                }
            }
        }
    }
}

private data class BorderSide(
    val area: Path,
    val width: Float,
    val paint: KilnBorder,
    val start: Offset,
    val end: Offset,
)

private fun side(a: Offset, b: Offset, c: Offset, d: Offset, width: Float, paint: KilnBorder) =
    BorderSide(
        Path().apply {
            moveTo(a.x, a.y)
            lineTo(b.x, b.y)
            lineTo(c.x, c.y)
            lineTo(d.x, d.y)
            close()
        },
        width,
        paint,
        a,
        b,
    )

internal fun LayoutEdges<Double>.toPixels(density: Float) =
    LayoutEdges(top.toFloat() * density, right.toFloat() * density, bottom.toFloat() * density, left.toFloat() * density)

internal fun RoundRect.inset(edges: LayoutEdges<Float>): RoundRect {
    fun CornerRadius.reduce(x: Float, y: Float) = CornerRadius((this.x - x).coerceAtLeast(0f), (this.y - y).coerceAtLeast(0f))
    val x = min(left + edges.left, right)
    val y = min(top + edges.top, bottom)
    return RoundRect(
        Rect(x, y, (right - edges.right).coerceAtLeast(x), (bottom - edges.bottom).coerceAtLeast(y)),
        topLeftCornerRadius.reduce(edges.left, edges.top),
        topRightCornerRadius.reduce(edges.right, edges.top),
        bottomRightCornerRadius.reduce(edges.right, edges.bottom),
        bottomLeftCornerRadius.reduce(edges.left, edges.bottom),
    )
}

private val RoundRect.topLeft get() = Offset(left, top)
private val RoundRect.topRight get() = Offset(right, top)
private val RoundRect.bottomLeft get() = Offset(left, bottom)
private val RoundRect.bottomRight get() = Offset(right, bottom)
