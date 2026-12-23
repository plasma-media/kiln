package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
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
 * of a per-pixel shader fill. The strip is rendered once per cache build (stops, direction, size)
 * at exactly the element's pixel height/width, so `drawImage` maps destination rows onto source
 * rows one to one — the result matches the shader gradient pixel for pixel
 * (docs/evidence/tv-kiln-plasma-2026-12-23.md), while each frame only samples a cached bitmap.
 *
 * `horizontal = false` paints a gradient along a 1×height strip stretched across the width;
 * `horizontal = true` paints a width×1 strip stretched across the height. `reverse` flips the
 * shader axis (CSS 0/270 deg) so stop fraction 0 lands on the CSS start edge. Stop fractions run
 * 0..1 along the gradient direction.
 */
fun Modifier.kilnAxialGradient(stops: List<Pair<Float, Color>>, horizontal: Boolean, reverse: Boolean = false): Modifier =
    drawWithCache {
        val strip = renderAxialStrip(stops, horizontal, reverse, IntSize(size.width.toInt(), size.height.toInt()))
        onDrawBehind {
            if (strip != null) {
                drawImage(strip, dstSize = IntSize(size.width.toInt(), size.height.toInt()), filterQuality = FilterQuality.None)
            }
        }
    }

private fun renderAxialStrip(
    stops: List<Pair<Float, Color>>,
    horizontal: Boolean,
    reverse: Boolean,
    size: IntSize,
): ImageBitmap? {
    val longEdge = if (horizontal) size.width else size.height
    if (longEdge <= 0 || stops.size < 2) return null
    val width = if (horizontal) longEdge else 1
    val height = if (horizontal) 1 else longEdge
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
    return bitmap.asImageBitmap()
}