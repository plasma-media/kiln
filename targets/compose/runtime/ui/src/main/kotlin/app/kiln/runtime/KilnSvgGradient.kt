package app.kiln.runtime

import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Shader
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import kotlin.math.max
import kotlin.math.min

/**
 * `<linearGradient>` of an `<svg>`. An app without gradients never creates one, and R8 drops this file.
 */
@Immutable
class KilnSvgGradient(
    /** `gradientUnits="userSpaceOnUse"`; otherwise the coordinates are fractions of the box of the shape. */
    val userSpace: Boolean,
    val x1: Float,
    val y1: Float,
    val x2: Float,
    val y2: Float,
    val stops: List<KilnSvgStop>,
)

@Immutable
class KilnSvgStop(val offset: Float, val color: KilnSvgColor, val opacity: Float = 1f)

/** `fill="url(#id)"`. */
@Immutable
class KilnSvgGradientFill(val gradient: KilnSvgGradient) : KilnSvgColor

/** The themed colour number [index] of those given to [rememberKilnSvgBrushes]. */
@Immutable
class KilnSvgThemed(val index: Int) : KilnSvgColor

/** The brushes of one drawn `<svg>`: made again only when a colour of their stops changes. */
@Composable
fun rememberKilnSvgBrushes(icon: KilnSvgIcon, themed: List<KilnColorRef> = emptyList()): KilnSvgBrushes =
    remember(icon, themed) { KilnSvgGradientBrushes(icon, themed) }

private class KilnSvgGradientBrushes(
    private val icon: KilnSvgIcon,
    private val themed: List<KilnColorRef>,
) : KilnSvgBrushes {
    private class Cached(val current: Color, val themed: LongArray, val brush: Brush?)

    private val cache = HashMap<KilnSvgShape, Cached>()

    override fun brush(shape: KilnSvgShape, current: Color): Brush? {
        val gradient = (shape.paint.fill as? KilnSvgGradientFill)?.gradient ?: return null
        val cached = cache[shape]
        if (cached != null && cached.current == current && same(cached.themed)) return cached.brush
        val colors = LongArray(themed.size) { themed[it]().value.toLong() }
        val brush = build(shape, gradient, current)
        cache[shape] = Cached(current, colors, brush)
        return brush
    }

    private fun same(colors: LongArray): Boolean {
        for (i in colors.indices) if (themed[i]().value.toLong() != colors[i]) return false
        return true
    }

    private fun build(shape: KilnSvgShape, gradient: KilnSvgGradient, current: Color): Brush? {
        val stops = gradient.stops
        if (stops.isEmpty()) return null
        fun colorOf(stop: KilnSvgStop): Color {
            val base = when (val color = stop.color) {
                KilnSvgColor.CurrentColor -> current
                is KilnSvgColor.Fixed -> color.color
                is KilnSvgThemed -> themed[color.index]()
                else -> Color.Transparent
            }
            return base.copy(alpha = (base.alpha * stop.opacity).coerceIn(0f, 1f))
        }
        var bounds: Rect? = null
        if (!gradient.userSpace) {
            bounds = shape.bounds(max(icon.width, icon.height) / 4000f)
            // A box without width or height has no coordinate system: nothing is painted.
            if (bounds.width <= 0f || bounds.height <= 0f) return null
        }
        if (stops.size == 1 || gradient.x1 == gradient.x2 && gradient.y1 == gradient.y2) {
            return SolidColor(colorOf(stops.last()))
        }
        val colors = ArrayList<Int>(stops.size)
        val offsets = ArrayList<Float>(stops.size)
        var previous = colorOf(stops[0])
        for ((i, stop) in stops.withIndex()) {
            val color = colorOf(stop)
            if (i > 0 && needsSteps(previous, color) && stop.offset > stops[i - 1].offset) {
                // Android mixes premultiplied colours and SVG does not: close stops bring them together.
                val from = stops[i - 1].offset
                for (step in 1 until PremultipliedSteps) {
                    val t = step.toFloat() / PremultipliedSteps
                    colors.add(mix(previous, color, t))
                    offsets.add(from + (stop.offset - from) * t)
                }
            }
            colors.add(color.toArgb())
            offsets.add(stop.offset)
            previous = color
        }
        val shader = LinearGradient(
            gradient.x1, gradient.y1, gradient.x2, gradient.y2,
            colors.toIntArray(), offsets.toFloatArray(), Shader.TileMode.CLAMP,
        )
        if (bounds != null) {
            // The lines of one colour are slanted with the box, as in SVG: the whole gradient is scaled.
            shader.setLocalMatrix(Matrix().apply {
                setScale(bounds.width, bounds.height)
                postTranslate(bounds.left, bounds.top)
            })
        }
        return object : ShaderBrush() {
            override fun createShader(size: Size): Shader = shader
        }
    }
}

private const val PremultipliedSteps = 32

/** Premultiplied and straight mixing differ only when both the alpha and the colour change. */
private fun needsSteps(a: Color, b: Color): Boolean =
    a.alpha != b.alpha && (a.red != b.red || a.green != b.green || a.blue != b.blue)

/** Straight (not premultiplied) sRGB mix, as SVG defines it. */
private fun mix(a: Color, b: Color, t: Float): Int {
    fun channel(from: Float, to: Float) = ((from + (to - from) * t) * 255f + 0.5f).toInt().coerceIn(0, 255)
    return (channel(a.alpha, b.alpha) shl 24) or (channel(a.red, b.red) shl 16) or
        (channel(a.green, b.green) shl 8) or channel(a.blue, b.blue)
}

/** The box of the geometry, as `getBBox()`: not the box of the control points of its curves. */
private fun KilnSvgShape.bounds(error: Float): Rect = when (this) {
    is KilnSvgShape.Rectangle -> Rect(x, y, x + width, y + height)
    is KilnSvgShape.Circle -> Rect(cx - r, cy - r, cx + r, cy + r)
    is KilnSvgShape.Ellipse -> Rect(cx - rx, cy - ry, cx + rx, cy + ry)
    else -> {
        // Points (fraction, x, y) of the path flattened to within [error].
        val points = path.asAndroidPath().approximate(max(error, 1e-4f))
        var left = Float.POSITIVE_INFINITY
        var top = Float.POSITIVE_INFINITY
        var right = Float.NEGATIVE_INFINITY
        var bottom = Float.NEGATIVE_INFINITY
        var i = 0
        while (i + 2 < points.size) {
            left = min(left, points[i + 1])
            right = max(right, points[i + 1])
            top = min(top, points[i + 2])
            bottom = max(bottom, points[i + 2])
            i += 3
        }
        if (left > right) Rect.Zero else Rect(left, top, right, bottom)
    }
}
