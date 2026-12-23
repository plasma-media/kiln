package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.util.LruCache
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.IntSize

/**
 * KILN-17 item 3: an axial linear-gradient background drawn as a stretched bitmap strip instead
 * of a per-pixel shader fill. The strip is rendered at exactly the element's long-edge pixel size
 * (1×H for vertical, W×1 for horizontal), so `drawImage` maps destination rows onto source rows
 * one to one — the result matches the shader gradient pixel for pixel
 * (docs/evidence/tv-kiln-plasma-2026-12-23.md), while each frame only samples a cached bitmap.
 *
 * `horizontal = false` paints a gradient along a 1×height strip stretched across the width;
 * `horizontal = true` paints a width×1 strip stretched across the height. `reverse` flips the
 * shader axis (CSS 0/270 deg) so stop fraction 0 lands on the CSS start edge. Stop fractions run
 * 0..1 along the gradient direction.
 *
 * Strips are shared through [axialStripCache]: the emitter passes `listOf(...)` per element, so
 * each rebuild creates a new `drawWithCache` lambda and its own cache; the global LRU keyed by
 * the structural gradient parameters plus the long edge keeps the bitmap (and its GPU upload)
 * across rebuilds and across elements with the same gradient. `Bitmap.Config.HARDWARE` is not
 * used: the strip is painted with a `LinearGradient` shader on a CPU `Canvas`, which hardware
 * bitmaps do not support; ARGB_8888 strips are tiny (1×H ≈ a few KB) and capped at 32 entries.
 */
fun Modifier.kilnAxialGradient(stops: List<Pair<Float, Color>>, horizontal: Boolean, reverse: Boolean = false): Modifier =
    drawWithCache {
        val size = IntSize(size.width.toInt(), size.height.toInt())
        val longEdge = if (horizontal) size.width else size.height
        val strip = if (longEdge > 0 && stops.size >= 2) axialStrip(stops, horizontal, reverse, longEdge) else null
        onDrawBehind {
            if (strip != null) {
                drawImage(strip, dstSize = size, filterQuality = FilterQuality.None)
            }
        }
    }

/** Structural cache key: list equality on stops makes rebuilds with equal parameters hit the cache. */
internal data class AxialStripKey(
    val stops: List<Pair<Float, Color>>,
    val horizontal: Boolean,
    val reverse: Boolean,
    val longEdge: Int,
)

/** Shared 32-entry strip cache; `LruCache` is synchronized internally, draws happen on the UI thread. */
internal val axialStripCache = object : LruCache<AxialStripKey, ImageBitmap>(32) {
    override fun create(key: AxialStripKey): ImageBitmap {
        val size = if (key.horizontal) IntSize(key.longEdge, 1) else IntSize(1, key.longEdge)
        return renderAxialStrip(key.stops, key.horizontal, key.reverse, size).asImageBitmap()
    }
}

/** Returns the shared strip for the gradient, or null when it cannot be drawn (no stops, zero edge). */
internal fun axialStrip(stops: List<Pair<Float, Color>>, horizontal: Boolean, reverse: Boolean, longEdge: Int): ImageBitmap? {
    if (longEdge <= 0 || stops.size < 2) return null
    return axialStripCache.get(AxialStripKey(stops, horizontal, reverse, longEdge))
}

/** Test-only: renders the strip bitmap directly (bypasses the cache) for pixel assertions. */
internal fun axialStripBitmap(stops: List<Pair<Float, Color>>, horizontal: Boolean, reverse: Boolean, longEdge: Int): Bitmap? =
    if (longEdge <= 0 || stops.size < 2) null
    else renderAxialStrip(stops, horizontal, reverse, if (horizontal) IntSize(longEdge, 1) else IntSize(1, longEdge))

private fun renderAxialStrip(
    stops: List<Pair<Float, Color>>,
    horizontal: Boolean,
    reverse: Boolean,
    size: IntSize,
): Bitmap {
    val width = if (horizontal) size.width else 1
    val height = if (horizontal) 1 else size.height
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val colors = IntArray(stops.size) { stops[it].second.toArgb() }
    val positions = FloatArray(stops.size) { stops[it].first }
    val shader = if (horizontal) {
        if (reverse) LinearGradient(width.toFloat(), 0f, 0f, 0f, colors, positions, Shader.TileMode.CLAMP)
        else LinearGradient(0f, 0f, width.toFloat(), 0f, colors, positions, Shader.TileMode.CLAMP)
    } else if (reverse) {
        LinearGradient(0f, height.toFloat(), 0f, 0f, colors, positions, Shader.TileMode.CLAMP)
    } else {
        LinearGradient(0f, 0f, 0f, height.toFloat(), colors, positions, Shader.TileMode.CLAMP)
    }
    val paint = Paint()
    paint.shader = shader
    Canvas(bitmap).drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
    return bitmap
}