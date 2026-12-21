package app.kiln.runtime

import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.RadialGradient
import android.graphics.Shader
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.toArgb
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

data class KilnGradientStop(val color: Color, val position: LayoutLength? = null)

sealed interface KilnGradient {
    val stops: List<KilnGradientStop>
    data class Linear(val degrees: Double = 180.0, override val stops: List<KilnGradientStop>) : KilnGradient
    data class Radial(
        val center: KilnPosition = KilnPosition(), val circle: Boolean = false,
        val radiusX: LayoutLength? = null, val radiusY: LayoutLength? = radiusX,
        override val stops: List<KilnGradientStop>,
    ) : KilnGradient
}

data class KilnBackground(
    val gradient: KilnGradient,
    val position: KilnPosition = KilnPosition(LayoutLength(), LayoutLength()),
    val width: LayoutLength? = null,
    val height: LayoutLength? = null,
    val repeat: Boolean = true,
)

private data class Stop(val color: Color, val point: Float)

private fun stops(source: List<KilnGradientStop>, length: Float, density: Float): List<Stop> {
    val positions = source.map { it.position?.resolve(length.toDouble() / density)?.times(density)?.toFloat() }.toMutableList()
    if (positions[0] == null) positions[0] = 0f
    if (positions.last() == null) positions[positions.lastIndex] = length
    var previous = 0
    for (index in 1..positions.lastIndex) {
        val explicit = positions[index] ?: continue
        val from = positions[previous]!!
        val to = maxOf(from, explicit)
        for (gap in previous + 1..index) positions[gap] = from + (to - from) * (gap - previous) / (index - previous)
        previous = index
    }
    return source.zip(positions) { stop, position -> Stop(stop.color, position!!) }
}

internal fun KilnBackground.brush(size: Size, density: Float): Pair<Offset, ShaderBrush>? {
    fun resolve(length: LayoutLength, extent: Float) =
        (length.resolve(extent.toDouble() / density)!! * density).toFloat()
    val w = width?.let { resolve(it, size.width) } ?: size.width
    val h = height?.let { resolve(it, size.height) } ?: size.height
    if (w <= 0 || h <= 0) return null
    val origin = Offset(resolve(position.x, size.width - w), resolve(position.y, size.height - h))
    val shader = object : ShaderBrush() {
        override fun createShader(size: Size): Shader = when (val layer = gradient) {
            is KilnGradient.Linear -> {
                val angle = layer.degrees * PI / 180
                val x = sin(angle).toFloat()
                val y = -cos(angle).toFloat()
                val length = abs(w * x) + abs(h * y)
                val positions = stops(layer.stops, length, density)
                val start = positions.first().point - length / 2
                val end = maxOf(start + 0.001f, positions.last().point - length / 2)
                LinearGradient(w / 2 + x * start, h / 2 + y * start, w / 2 + x * end, h / 2 + y * end,
                    positions.map { it.color.toArgb() }.toIntArray(),
                    positions.map { ((it.point - length / 2 - start) / (end - start)).coerceIn(0f, 1f) }.toFloatArray(),
                    Shader.TileMode.CLAMP)
            }
            is KilnGradient.Radial -> {
                val cx = resolve(layer.center.x, w)
                val cy = resolve(layer.center.y, h)
                val farX = maxOf(abs(cx), abs(w - cx))
                val farY = maxOf(abs(cy), abs(h - cy))
                val radiusX = (layer.radiusX?.let { resolve(it, w) }
                    ?: if (layer.circle) hypot(farX, farY) else farX * 1.41421356f).coerceAtLeast(.001f)
                val radiusY = (layer.radiusY?.let { resolve(it, h) }
                    ?: if (layer.circle) radiusX else farY * 1.41421356f).coerceAtLeast(.001f)
                val positions = stops(layer.stops, radiusX, density)
                val end = maxOf(radiusX, positions.last().point)
                RadialGradient(cx, cy, end, positions.map { it.color.toArgb() }.toIntArray(),
                    positions.map { (it.point / end).coerceIn(0f, 1f) }.toFloatArray(), Shader.TileMode.CLAMP)
                    .apply { setLocalMatrix(Matrix().apply { setScale(1f, radiusY / radiusX, cx, cy) }) }
            }
        }
    }
    return origin to shader
}
