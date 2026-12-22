package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection as ComposeLayoutDirection
import kotlin.math.ceil
import kotlin.math.floor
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
        val scale = minOf(limit(rect.width, tl.x + tr.x), limit(rect.width, bl.x + br.x),
            limit(rect.height, tl.y + bl.y), limit(rect.height, tr.y + br.y))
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

/** Border widths come from LayoutStyle. The paints are already resolved by the cascade. */
data class KilnBorder(val color: Color = Color.Black, val style: KilnBorderStyle = KilnBorderStyle.Solid)

data class KilnShadow(
    val x: Float, val y: Float, val blur: Float, val spread: Float, val color: Color, val inset: Boolean = false,
)

data class KilnPaint(
    val background: Color = Color.Transparent,
    val backgrounds: List<KilnBackground> = emptyList(),
    val borders: LayoutEdges<KilnBorder> = LayoutEdges(KilnBorder()),
    val radius: KilnCorners = KilnCorners(LayoutLength()),
    val shadows: List<KilnShadow> = emptyList(),
    val opacity: Float = 1f,
    val transform: List<KilnTransform> = emptyList(),
    val transformOrigin: KilnPosition = KilnPosition(),
    val filters: List<KilnFilter> = emptyList(),
    val clipPolygon: List<KilnPosition> = emptyList(),
    val maskImage: KilnGradient.Linear? = null,
) {
    internal fun modifier(
        widths: LayoutEdges<Double>,
        shadowCache: KilnShadowCache? = null,
    ): Modifier = Modifier.drawWithCache {
        val bounds = Rect(Offset.Zero, size)
        val outer = radius.resolve(bounds, density)
        val edges = widths.toPixels(density)
        val inner = outer.inset(edges)
        val outline = Path().apply { addRoundRect(outer) }
        val innerOutline = Path().apply { addRoundRect(inner) }
        val sides = if (edges == LayoutEdges(0f)) emptyList() else listOf(
            side(outer.topLeft, outer.topRight, inner.topRight, inner.topLeft, edges.top, borders.top),
            side(outer.topRight, outer.bottomRight, inner.bottomRight, inner.topRight, edges.right, borders.right),
            side(outer.bottomRight, outer.bottomLeft, inner.bottomLeft, inner.bottomRight, edges.bottom, borders.bottom),
            side(outer.bottomLeft, outer.topLeft, inner.topLeft, inner.bottomLeft, edges.left, borders.left),
        )
        val nextKeys = LinkedHashSet<ShadowCacheKey>()
        val shadowLayers = shadows.asReversed().map { shadow ->
            val base = if (shadow.inset) inner else outer
            val spread = (if (shadow.inset) shadow.spread else -shadow.spread) * density
            val expanded = base.inset(LayoutEdges(spread))
            val key = ShadowCacheKey(shadow, base, expanded, density)
            nextKeys += key
            shadowCache?.get(key) ?: run {
                val blurPad = if (shadow.blur > 0f) ceil(shadow.blur * density * 2 + 1) else 1f
                val path = Path().apply {
                    if (shadow.inset) {
                        val dx = shadow.x * density
                        val dy = shadow.y * density
                        addRect(
                            Rect(
                                inner.left - dx - blurPad,
                                inner.top - dy - blurPad,
                                inner.right - dx + blurPad,
                                inner.bottom - dy + blurPad,
                            ),
                        )
                        fillType = androidx.compose.ui.graphics.PathFillType.EvenOdd
                    }
                    addRoundRect(expanded)
                }
                val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                    color = shadow.color.toArgb()
                    if (shadow.blur > 0f) maskFilter = android.graphics.BlurMaskFilter(
                        shadow.blur * density / 2 * 1.7320508f, android.graphics.BlurMaskFilter.Blur.NORMAL,
                    )
                }
                CachedShadow(shadow, path.asAndroidPath(), paint, density).also {
                    shadowCache?.put(key, it)
                }
            }
        }
        shadowCache?.retainOnly(nextKeys)
        fun androidx.compose.ui.graphics.drawscope.DrawScope.drawShadows(inset: Boolean) {
            for (layer in shadowLayers) {
                val shadow = layer.shadow
                if (shadow.inset != inset) continue
                clipPath(if (inset) innerOutline else outline, if (inset) ClipOp.Intersect else ClipOp.Difference) {
                    drawIntoCanvas {
                        val canvas = it.nativeCanvas
                        val restore = canvas.save()
                        canvas.translate(shadow.x * density, shadow.y * density)
                        layer.draw(canvas)
                        canvas.restoreToCount(restore)
                    }
                }
            }
        }
        val layers = backgrounds.asReversed().mapNotNull { layer ->
            val (origin, brush) = layer.brush(size, density) ?: return@mapNotNull null
            fun resolve(value: LayoutLength?, axis: Float) = value?.resolve(axis.toDouble() / density)
                ?.times(density)?.toFloat() ?: axis
            val tile = Size(resolve(layer.width, size.width), resolve(layer.height, size.height))
            Triple(origin, brush, tile to layer.repeat)
        }
        onDrawBehind {
            drawShadows(false)
            if (background.alpha > 0) drawPath(outline, background)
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
            drawShadows(true)
            if (sides.isNotEmpty()) clipPath(innerOutline, androidx.compose.ui.graphics.ClipOp.Difference) {
                for ((segment, width, paint, start, end) in sides) {
                    if (width <= 0 || paint.color.alpha == 0f) continue
                    if (paint.style == KilnBorderStyle.Solid) clipPath(segment) { drawPath(outline, paint.color) }
                    else clipPath(outline) {
                        clipPath(segment) {
                            val dash = width * 3
                            drawLine(paint.color, start, end, width * 2,
                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, dash)))
                        }
                    }
                }
            }
        }
    }
}

internal object KilnShadowStats {
    var bitmapCreations = 0
    var bitmapRecycles = 0
    fun reset() {
        bitmapCreations = 0
        bitmapRecycles = 0
    }
}

internal data class ShadowCacheKey(
    val shadow: KilnShadow,
    val base: RoundRect,
    val expanded: RoundRect,
    val density: Float,
)

class KilnShadowCache internal constructor(
    internal val shared: Boolean = false,
    private val maxEntries: Int = 32,
) {
    private val entries = LinkedHashMap<ShadowCacheKey, CachedShadow>(16, 0.75f, true)

    internal fun get(key: ShadowCacheKey): CachedShadow? = entries[key]

    internal fun put(key: ShadowCacheKey, shadow: CachedShadow) {
        entries.put(key, shadow)?.recycle()
        if (shared && entries.size > maxEntries) {
            val eldest = entries.entries.iterator().next()
            eldest.value.recycle()
            entries.remove(eldest.key)
        }
    }

    internal fun retainOnly(keys: Set<ShadowCacheKey>) {
        if (shared) return
        val iterator = entries.entries.iterator()
        while (iterator.hasNext()) {
            val (key, value) = iterator.next()
            if (key !in keys) {
                value.recycle()
                iterator.remove()
            }
        }
    }

    fun clear() {
        entries.values.forEach(CachedShadow::recycle)
        entries.clear()
    }
}

val LocalKilnShadowCache = compositionLocalOf<KilnShadowCache?> { null }

@Composable
fun rememberKilnShadowCache(): KilnShadowCache {
    val inherited = LocalKilnShadowCache.current
    if (inherited != null) return inherited
    val local = remember { KilnShadowCache(shared = false) }
    DisposableEffect(local) { onDispose { local.clear() } }
    return local
}

fun Modifier.kilnBoxShadow(
    shadows: List<KilnShadow>,
    corners: KilnCorners = KilnCorners(LayoutLength()),
    borderWidths: LayoutEdges<Double> = LayoutEdges(0.0),
    shadowCache: KilnShadowCache? = null,
): Modifier {
    if (shadows.isEmpty()) return this
    return this.drawWithCache {
        val bounds = Rect(Offset.Zero, size)
        val outer = corners.resolve(bounds, density)
        val edges = borderWidths.toPixels(density)
        val inner = outer.inset(edges)
        val outline = Path().apply { addRoundRect(outer) }
        val innerOutline = Path().apply { addRoundRect(inner) }
        val nextKeys = LinkedHashSet<ShadowCacheKey>()
        val shadowLayers = shadows.asReversed().map { shadow ->
            val base = if (shadow.inset) inner else outer
            val spread = (if (shadow.inset) shadow.spread else -shadow.spread) * density
            val expanded = base.inset(LayoutEdges(spread))
            val key = ShadowCacheKey(shadow, base, expanded, density)
            nextKeys += key
            shadowCache?.get(key) ?: run {
                val blurPad = if (shadow.blur > 0f) ceil(shadow.blur * density * 2 + 1) else 1f
                val path = Path().apply {
                    if (shadow.inset) {
                        val dx = shadow.x * density
                        val dy = shadow.y * density
                        addRect(
                            Rect(
                                inner.left - dx - blurPad,
                                inner.top - dy - blurPad,
                                inner.right - dx + blurPad,
                                inner.bottom - dy + blurPad,
                            ),
                        )
                        fillType = androidx.compose.ui.graphics.PathFillType.EvenOdd
                    }
                    addRoundRect(expanded)
                }
                val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                    color = shadow.color.toArgb()
                    if (shadow.blur > 0f) maskFilter = android.graphics.BlurMaskFilter(
                        shadow.blur * density / 2 * 1.7320508f, android.graphics.BlurMaskFilter.Blur.NORMAL,
                    )
                }
                CachedShadow(shadow, path.asAndroidPath(), paint, density).also {
                    shadowCache?.put(key, it)
                }
            }
        }
        shadowCache?.retainOnly(nextKeys)
        val hasOuter = shadowLayers.any { !it.shadow.inset }
        val hasInset = shadowLayers.any { it.shadow.inset }
        fun androidx.compose.ui.graphics.drawscope.DrawScope.drawShadows(inset: Boolean) {
            for (layer in shadowLayers) {
                val shadow = layer.shadow
                if (shadow.inset != inset) continue
                clipPath(if (inset) innerOutline else outline, if (inset) ClipOp.Intersect else ClipOp.Difference) {
                    drawIntoCanvas {
                        val canvas = it.nativeCanvas
                        val restore = canvas.save()
                        canvas.translate(shadow.x * density, shadow.y * density)
                        layer.draw(canvas)
                        canvas.restoreToCount(restore)
                    }
                }
            }
        }
        onDrawWithContent {
            if (hasOuter) drawShadows(false)
            drawContent()
            if (hasInset) drawShadows(true)
        }
    }
}

fun Modifier.kilnBorder(
    widths: LayoutEdges<Double>,
    borders: LayoutEdges<KilnBorder>,
    corners: KilnCorners = KilnCorners(LayoutLength()),
): Modifier {
    if (widths.top == 0.0 && widths.right == 0.0 && widths.bottom == 0.0 && widths.left == 0.0) return this
    return this.drawWithCache {
        val bounds = Rect(Offset.Zero, size)
        val outer = corners.resolve(bounds, density)
        val edges = widths.toPixels(density)
        val inner = outer.inset(edges)
        val outline = Path().apply { addRoundRect(outer) }
        val innerOutline = Path().apply { addRoundRect(inner) }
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
    return this.drawWithCache {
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

private const val MAX_SHADOW_BITMAP_DIM = 2048
private const val MAX_SHADOW_BITMAP_PIXELS = 2_097_152L

// BlurMaskFilter needs a software canvas. Store the result in the draw cache, then
// composite it on either a hardware or a software canvas.
internal class CachedShadow(
    val shadow: KilnShadow,
    private val path: android.graphics.Path,
    private val paint: android.graphics.Paint,
    density: Float,
) {
    private val bounds = android.graphics.RectF().also { path.computeBounds(it, true) }
    // Inset shadows already inflate their outer cutout path by blurPad; do not expand twice.
    private val pad = if (shadow.inset) 0f else ceil(shadow.blur * density * 2 + 1)
    private val left = floor(bounds.left - pad)
    private val top = floor(bounds.top - pad)
    private val right = ceil(bounds.right + pad)
    private val bottom = ceil(bounds.bottom + pad)
    private val rawWidth = (right - left).toInt()
    private val rawHeight = (bottom - top).toInt()
    private val destRect = android.graphics.RectF(left, top, right, bottom)
    private val bitmapPaint = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
    private val bitmap: android.graphics.Bitmap? = if (shadow.blur > 0 && rawWidth > 0 && rawHeight > 0) {
        val dimScale = min(
            1f,
            min(
                MAX_SHADOW_BITMAP_DIM.toFloat() / rawWidth,
                MAX_SHADOW_BITMAP_DIM.toFloat() / rawHeight,
            ),
        )
        val area = rawWidth.toDouble() * rawHeight.toDouble() * dimScale * dimScale
        val scale = if (area > MAX_SHADOW_BITMAP_PIXELS) {
            dimScale * kotlin.math.sqrt(MAX_SHADOW_BITMAP_PIXELS / area).toFloat()
        } else dimScale
        val width = (rawWidth * scale).toInt().coerceAtLeast(1)
        val height = (rawHeight * scale).toInt().coerceAtLeast(1)
        KilnShadowStats.bitmapCreations++
        android.graphics.Bitmap.createBitmap(
            width,
            height,
            android.graphics.Bitmap.Config.ARGB_8888,
        ).also { image ->
            image.density = android.graphics.Bitmap.DENSITY_NONE
            android.graphics.Canvas(image).apply {
                if (scale < 1f) scale(scale, scale)
                translate(-left, -top)
                drawPath(path, paint)
            }
        }
    } else null

    fun draw(canvas: android.graphics.Canvas) {
        val image = bitmap
        if (image == null || image.isRecycled) canvas.drawPath(path, paint)
        else if (image.width == rawWidth && image.height == rawHeight) canvas.drawBitmap(image, left, top, null)
        else canvas.drawBitmap(image, null, destRect, bitmapPaint)
    }

    fun recycle() {
        val image = bitmap
        if (image != null && !image.isRecycled) {
            image.recycle()
            KilnShadowStats.bitmapRecycles++
        }
    }
}

private data class BorderSide(
    val area: Path, val width: Float, val paint: KilnBorder, val start: Offset, val end: Offset,
)

private fun side(a: Offset, b: Offset, c: Offset, d: Offset, width: Float, paint: KilnBorder) =
    BorderSide(Path().apply {
        moveTo(a.x, a.y)
        lineTo(b.x, b.y)
        lineTo(c.x, c.y)
        lineTo(d.x, d.y)
        close()
    }, width, paint, a, b)

internal fun LayoutEdges<Double>.toPixels(density: Float) =
    LayoutEdges(top.toFloat() * density, right.toFloat() * density, bottom.toFloat() * density, left.toFloat() * density)

internal fun RoundRect.inset(edges: LayoutEdges<Float>): RoundRect {
    fun CornerRadius.reduce(x: Float, y: Float) = CornerRadius((this.x - x).coerceAtLeast(0f), (this.y - y).coerceAtLeast(0f))
    val x = min(left + edges.left, right)
    val y = min(top + edges.top, bottom)
    return RoundRect(
        Rect(x, y, (right - edges.right).coerceAtLeast(x), (bottom - edges.bottom).coerceAtLeast(y)),
        topLeftCornerRadius.reduce(edges.left, edges.top), topRightCornerRadius.reduce(edges.right, edges.top),
        bottomRightCornerRadius.reduce(edges.right, edges.bottom), bottomLeftCornerRadius.reduce(edges.left, edges.bottom),
    )
}

private val RoundRect.topLeft get() = Offset(left, top)
private val RoundRect.topRight get() = Offset(right, top)
private val RoundRect.bottomLeft get() = Offset(left, bottom)
private val RoundRect.bottomRight get() = Offset(right, bottom)
