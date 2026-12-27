package app.kiln.runtime

import androidx.compose.foundation.layout.Spacer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

@Immutable
sealed interface KilnSvgColor {
    data object None : KilnSvgColor
    data object CurrentColor : KilnSvgColor
    data class Fixed(val color: Color) : KilnSvgColor
}

/** The gradients of one drawn icon; see [rememberKilnSvgBrushes]. */
interface KilnSvgBrushes {
    /** The brush of the fill of [shape]; null when a colour or nothing fills it. */
    fun brush(shape: KilnSvgShape, current: Color): Brush?
}

@Immutable
data class KilnSvgPaint(
    val fill: KilnSvgColor = KilnSvgColor.Fixed(Color.Black),
    val evenOdd: Boolean = false,
    val stroke: KilnSvgColor = KilnSvgColor.None,
    val strokeWidth: Float = 1f,
    val strokeCap: StrokeCap = StrokeCap.Butt,
    val strokeJoin: StrokeJoin = StrokeJoin.Miter,
    val strokeMiter: Float = 4f,
    val opacity: Float = 1f,
    val fillOpacity: Float = 1f,
    val strokeOpacity: Float = 1f,
)

@Immutable
sealed class KilnSvgShape(val paint: KilnSvgPaint) {
    /** Built once per hoisted [KilnSvgIcon] and reused across all instances and frames. */
    val path: Path by lazy(LazyThreadSafetyMode.PUBLICATION) { buildPath() }
    protected abstract fun buildPath(): Path

    class Group(val opacity: Float, val children: List<KilnSvgShape>) : KilnSvgShape(KilnSvgPaint()) {
        override fun buildPath(): Path = Path()
    }

    class PathData(val d: String, paint: KilnSvgPaint) : KilnSvgShape(paint) {
        override fun buildPath(): Path = parseSvgPathData(d).apply {
            fillType = if (paint.evenOdd) PathFillType.EvenOdd else PathFillType.NonZero
        }
    }

    class Circle(val cx: Float, val cy: Float, val r: Float, paint: KilnSvgPaint) : KilnSvgShape(paint) {
        override fun buildPath(): Path = Path().apply {
            fillType = if (paint.evenOdd) PathFillType.EvenOdd else PathFillType.NonZero
            addOval(Rect(cx - r, cy - r, cx + r, cy + r))
        }
    }

    class Ellipse(val cx: Float, val cy: Float, val rx: Float, val ry: Float, paint: KilnSvgPaint) : KilnSvgShape(paint) {
        override fun buildPath(): Path = Path().apply {
            fillType = if (paint.evenOdd) PathFillType.EvenOdd else PathFillType.NonZero
            addOval(Rect(cx - rx, cy - ry, cx + rx, cy + ry))
        }
    }

    class Rectangle(
        val x: Float, val y: Float, val width: Float, val height: Float,
        val rx: Float, val ry: Float, paint: KilnSvgPaint,
    ) : KilnSvgShape(paint) {
        override fun buildPath(): Path = Path().apply {
            fillType = if (paint.evenOdd) PathFillType.EvenOdd else PathFillType.NonZero
            if (rx > 0f || ry > 0f) {
                addRoundRect(RoundRect(x, y, x + width, y + height, CornerRadius(rx, ry)))
            } else {
                addRect(Rect(x, y, x + width, y + height))
            }
        }
    }

    class Line(val x1: Float, val y1: Float, val x2: Float, val y2: Float, paint: KilnSvgPaint) : KilnSvgShape(paint) {
        override fun buildPath(): Path = Path().apply {
            moveTo(x1, y1)
            lineTo(x2, y2)
        }
    }

    class Polyline(val points: FloatArray, val closed: Boolean, paint: KilnSvgPaint) : KilnSvgShape(paint) {
        override fun buildPath(): Path = Path().apply {
            fillType = if (paint.evenOdd) PathFillType.EvenOdd else PathFillType.NonZero
            if (points.size >= 2) {
                moveTo(points[0], points[1])
                var i = 2
                while (i + 1 < points.size) {
                    lineTo(points[i], points[i + 1])
                    i += 2
                }
                if (closed) close()
            }
        }
    }
}

@Immutable
class KilnSvgIcon(
    val minX: Float,
    val minY: Float,
    val width: Float,
    val height: Float,
    val shapes: List<KilnSvgShape>,
)

@Composable
fun KilnSvg(
    icon: KilnSvgIcon,
    modifier: Modifier = Modifier,
    color: (() -> Color)? = null,
    contentDescription: String? = null,
    brushes: KilnSvgBrushes? = null,
) {
    val inherited = if (color == null) LocalKilnTextStyle.current else null
    val colorState = rememberUpdatedState(color ?: { inherited!!.paint })
    var mod = modifier
    if (contentDescription != null) {
        mod = mod.semantics {
            role = Role.Image
            this.contentDescription = contentDescription
        }
    }
    Spacer(
        modifier = mod.drawBehind {
            if (icon.width <= 0f || icon.height <= 0f || size.width <= 0f || size.height <= 0f) return@drawBehind
            val current = colorState.value()
            val scale = min(size.width / icon.width, size.height / icon.height)
            val dx = (size.width - icon.width * scale) / 2f - icon.minX * scale
            val dy = (size.height - icon.height * scale) / 2f - icon.minY * scale
            val layerBounds = Rect(-dx / scale, -dy / scale, (size.width - dx) / scale, (size.height - dy) / scale)
            // Browsers clip <svg> to its element box (overflow: hidden by default).
            clipRect(left = 0f, top = 0f, right = size.width, bottom = size.height) {
                withTransform({
                    translate(left = dx, top = dy)
                    scale(scaleX = scale, scaleY = scale, pivot = Offset.Zero)
                }) {
                    for (shape in icon.shapes) drawSvgShape(shape, current, layerBounds, brushes)
                }
            }
        },
    )
}

private fun DrawScope.drawSvgShape(shape: KilnSvgShape, current: Color, layerBounds: Rect, brushes: KilnSvgBrushes?) {
    if (shape is KilnSvgShape.Group) {
        if (shape.opacity <= 0f) return
        if (shape.opacity < 1f) {
            drawIntoCanvas { canvas ->
                val layerPaint = Paint().apply { alpha = shape.opacity }
                canvas.saveLayer(layerBounds, layerPaint)
                try {
                    for (child in shape.children) drawSvgShape(child, current, layerBounds, brushes)
                } finally {
                    canvas.restore()
                }
            }
        } else {
            for (child in shape.children) drawSvgShape(child, current, layerBounds, brushes)
        }
        return
    }
    val p = shape.paint
    if (p.opacity <= 0f) return
    val path = shape.path
    val hasFill = p.fill != KilnSvgColor.None && shape !is KilnSvgShape.Line
    val hasStroke = p.stroke != KilnSvgColor.None && p.strokeWidth > 0f
    if (p.opacity < 1f && hasFill && hasStroke) {
        // Composite fill + stroke once, then apply opacity as a group (matches SVG spec).
        drawIntoCanvas { canvas ->
            val layerPaint = Paint().apply { alpha = p.opacity }
            canvas.saveLayer(layerBounds, layerPaint)
            try {
                fillSvgShape(shape, path, current, p.fillOpacity, brushes)
                resolveSvgColor(p.stroke, current, p.strokeOpacity)?.let {
                    drawPath(
                        path = path,
                        color = it,
                        style = Stroke(width = p.strokeWidth, miter = p.strokeMiter, cap = p.strokeCap, join = p.strokeJoin),
                    )
                }
            } finally {
                canvas.restore()
            }
        }
    } else {
        // Single paint (or opacity == 1): no offscreen layer needed.
        if (hasFill) fillSvgShape(shape, path, current, p.opacity * p.fillOpacity, brushes)
        if (hasStroke) {
            resolveSvgColor(p.stroke, current, p.opacity * p.strokeOpacity)?.let {
                drawPath(
                    path = path,
                    color = it,
                    style = Stroke(width = p.strokeWidth, miter = p.strokeMiter, cap = p.strokeCap, join = p.strokeJoin),
                )
            }
        }
    }
}

private fun DrawScope.fillSvgShape(
    shape: KilnSvgShape, path: Path, current: Color, alpha: Float, brushes: KilnSvgBrushes?,
) {
    val brush = brushes?.brush(shape, current)
    if (brush != null) {
        drawPath(path = path, brush = brush, alpha = alpha.coerceIn(0f, 1f), style = Fill)
    } else {
        resolveSvgColor(shape.paint.fill, current, alpha)?.let { drawPath(path = path, color = it, style = Fill) }
    }
}

private fun resolveSvgColor(spec: KilnSvgColor, currentColor: Color, alphaFactor: Float): Color? {
    val base = when (spec) {
        KilnSvgColor.None -> return null
        KilnSvgColor.CurrentColor -> currentColor
        is KilnSvgColor.Fixed -> spec.color
        // A gradient is a brush.
        else -> return null
    }
    val finalAlpha = (base.alpha * alphaFactor).coerceIn(0f, 1f)
    return if (finalAlpha == base.alpha) base else base.copy(alpha = finalAlpha)
}

/** Parses full SVG 1.1/2 path `d` syntax including compact notation and glued arc flags. */
internal fun parseSvgPathData(d: String): Path {
    val path = Path()
    val len = d.length
    var i = 0
    fun skipWs() {
        while (i < len && (d[i].isWhitespace() || d[i] == ',')) i++
    }
    fun readFloat(): Float {
        skipWs()
        val start = i
        if (i < len && (d[i] == '+' || d[i] == '-')) i++
        var hasDot = false
        while (i < len && (d[i].isDigit() || (!hasDot && d[i] == '.'))) {
            if (d[i] == '.') hasDot = true
            i++
        }
        if (i < len && (d[i] == 'e' || d[i] == 'E')) {
            val expStart = i
            i++
            if (i < len && (d[i] == '+' || d[i] == '-')) i++
            if (i < len && d[i].isDigit()) {
                while (i < len && d[i].isDigit()) i++
            } else {
                i = expStart
            }
        }
        return if (i > start) d.substring(start, i).toFloatOrNull() ?: 0f else 0f
    }
    fun readFlag(): Boolean {
        skipWs()
        if (i < len && (d[i] == '0' || d[i] == '1')) {
            val v = d[i] == '1'
            i++
            return v
        }
        return false
    }

    var cmd = '\u0000'
    var prevCmd = '\u0000'
    var cx = 0f
    var cy = 0f
    var sx = 0f
    var sy = 0f
    var ctrlX = 0f
    var ctrlY = 0f

    skipWs()
    while (i < len) {
        val ch = d[i]
        if (ch.isLetter()) {
            cmd = ch
            i++
        } else {
            if (cmd == 'M') cmd = 'L'
            else if (cmd == 'm') cmd = 'l'
        }
        when (cmd) {
            'M', 'm' -> {
                val x = readFloat()
                val y = readFloat()
                if (cmd == 'm') { cx += x; cy += y } else { cx = x; cy = y }
                path.moveTo(cx, cy)
                sx = cx; sy = cy
                ctrlX = cx; ctrlY = cy
            }
            'L', 'l' -> {
                val x = readFloat()
                val y = readFloat()
                if (cmd == 'l') { cx += x; cy += y } else { cx = x; cy = y }
                path.lineTo(cx, cy)
                ctrlX = cx; ctrlY = cy
            }
            'H', 'h' -> {
                val x = readFloat()
                cx = if (cmd == 'h') cx + x else x
                path.lineTo(cx, cy)
                ctrlX = cx; ctrlY = cy
            }
            'V', 'v' -> {
                val y = readFloat()
                cy = if (cmd == 'v') cy + y else y
                path.lineTo(cx, cy)
                ctrlX = cx; ctrlY = cy
            }
            'C', 'c' -> {
                val x1 = readFloat(); val y1 = readFloat()
                val x2 = readFloat(); val y2 = readFloat()
                val x = readFloat(); val y = readFloat()
                val ax1 = if (cmd == 'c') cx + x1 else x1
                val ay1 = if (cmd == 'c') cy + y1 else y1
                val ax2 = if (cmd == 'c') cx + x2 else x2
                val ay2 = if (cmd == 'c') cy + y2 else y2
                val ax = if (cmd == 'c') cx + x else x
                val ay = if (cmd == 'c') cy + y else y
                path.cubicTo(ax1, ay1, ax2, ay2, ax, ay)
                ctrlX = ax2; ctrlY = ay2
                cx = ax; cy = ay
            }
            'S', 's' -> {
                val x2 = readFloat(); val y2 = readFloat()
                val x = readFloat(); val y = readFloat()
                val ax1 = if (prevCmd in "CcSs") 2f * cx - ctrlX else cx
                val ay1 = if (prevCmd in "CcSs") 2f * cy - ctrlY else cy
                val ax2 = if (cmd == 's') cx + x2 else x2
                val ay2 = if (cmd == 's') cy + y2 else y2
                val ax = if (cmd == 's') cx + x else x
                val ay = if (cmd == 's') cy + y else y
                path.cubicTo(ax1, ay1, ax2, ay2, ax, ay)
                ctrlX = ax2; ctrlY = ay2
                cx = ax; cy = ay
            }
            'Q', 'q' -> {
                val x1 = readFloat(); val y1 = readFloat()
                val x = readFloat(); val y = readFloat()
                val ax1 = if (cmd == 'q') cx + x1 else x1
                val ay1 = if (cmd == 'q') cy + y1 else y1
                val ax = if (cmd == 'q') cx + x else x
                val ay = if (cmd == 'q') cy + y else y
                path.quadraticTo(ax1, ay1, ax, ay)
                ctrlX = ax1; ctrlY = ay1
                cx = ax; cy = ay
            }
            'T', 't' -> {
                val x = readFloat(); val y = readFloat()
                val ax1 = if (prevCmd in "QqTt") 2f * cx - ctrlX else cx
                val ay1 = if (prevCmd in "QqTt") 2f * cy - ctrlY else cy
                val ax = if (cmd == 't') cx + x else x
                val ay = if (cmd == 't') cy + y else y
                path.quadraticTo(ax1, ay1, ax, ay)
                ctrlX = ax1; ctrlY = ay1
                cx = ax; cy = ay
            }
            'A', 'a' -> {
                val rx = readFloat(); val ry = readFloat()
                val rot = readFloat()
                val largeArc = readFlag(); val sweep = readFlag()
                val x = readFloat(); val y = readFloat()
                val ax = if (cmd == 'a') cx + x else x
                val ay = if (cmd == 'a') cy + y else y
                arcToBezier(path, cx.toDouble(), cy.toDouble(), rx.toDouble(), ry.toDouble(), rot.toDouble(), largeArc, sweep, ax.toDouble(), ay.toDouble())
                cx = ax; cy = ay
                ctrlX = cx; ctrlY = cy
            }
            'Z', 'z' -> {
                path.close()
                cx = sx; cy = sy
                ctrlX = cx; ctrlY = cy
            }
            else -> break
        }
        prevCmd = cmd
        skipWs()
    }
    return path
}

/** W3C SVG F.6.5/F.6.6 endpoint-to-center elliptical arc converted to cubic Bezier segments. */
private fun arcToBezier(
    path: Path, x0: Double, y0: Double, rxIn: Double, ryIn: Double,
    angleDeg: Double, largeArc: Boolean, sweep: Boolean, x: Double, y: Double,
) {
    if (x0 == x && y0 == y) return
    var rx = abs(rxIn)
    var ry = abs(ryIn)
    if (rx == 0.0 || ry == 0.0) {
        path.lineTo(x.toFloat(), y.toFloat())
        return
    }
    val phi = angleDeg * PI / 180.0
    val cosPhi = cos(phi)
    val sinPhi = sin(phi)
    val dx2 = (x0 - x) / 2.0
    val dy2 = (y0 - y) / 2.0
    val x1p = cosPhi * dx2 + sinPhi * dy2
    val y1p = -sinPhi * dx2 + cosPhi * dy2

    val lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
    if (lambda > 1.0) {
        val scale = sqrt(lambda)
        rx *= scale
        ry *= scale
    }
    val rxSq = rx * rx
    val rySq = ry * ry
    val x1pSq = x1p * x1p
    val y1pSq = y1p * y1p
    val num = (rxSq * rySq - rxSq * y1pSq - rySq * x1pSq).coerceAtLeast(0.0)
    val den = rxSq * y1pSq + rySq * x1pSq
    val factor = if (den == 0.0) 0.0 else sqrt(num / den) * if (largeArc == sweep) -1.0 else 1.0
    val cxp = factor * rx * y1p / ry
    val cyp = -factor * ry * x1p / rx

    val cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2.0
    val cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2.0

    fun vecAngle(ux: Double, uy: Double, vx: Double, vy: Double): Double {
        val dot = ux * vx + uy * vy
        val len = sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy))
        val c = if (len == 0.0) 1.0 else (dot / len).coerceIn(-1.0, 1.0)
        val sign = if (ux * vy - uy * vx < 0.0) -1.0 else 1.0
        return sign * acos(c)
    }

    val theta1 = vecAngle(1.0, 0.0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    var dTheta = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
    if (!sweep && dTheta > 0) dTheta -= 2.0 * PI
    else if (sweep && dTheta < 0) dTheta += 2.0 * PI

    val segments = ceil(abs(dTheta) / (PI / 2.0)).toInt().coerceAtLeast(1)
    val delta = dTheta / segments
    val alpha = 4.0 / 3.0 * tan(delta / 4.0)

    var t = theta1
    for (s in 0 until segments) {
        val tNext = t + delta
        val cosT = cos(t); val sinT = sin(t)
        val cosN = cos(tNext); val sinN = sin(tNext)
        val p1x = cosT - alpha * sinT; val p1y = sinT + alpha * cosT
        val p2x = cosN + alpha * sinN; val p2y = sinN - alpha * cosN

        fun mapX(ux: Double, uy: Double) = (cosPhi * rx * ux - sinPhi * ry * uy + cx).toFloat()
        fun mapY(ux: Double, uy: Double) = (sinPhi * rx * ux + cosPhi * ry * uy + cy).toFloat()

        path.cubicTo(
            mapX(p1x, p1y), mapY(p1x, p1y),
            mapX(p2x, p2y), mapY(p2x, p2y),
            mapX(cosN, sinN), mapY(cosN, sinN),
        )
        t = tNext
    }
}
