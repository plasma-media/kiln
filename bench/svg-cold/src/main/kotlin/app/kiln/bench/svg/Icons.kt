package app.kiln.bench.svg

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import app.kiln.runtime.KilnSvgColor
import app.kiln.runtime.KilnSvgIcon
import app.kiln.runtime.KilnSvgPaint
import app.kiln.runtime.KilnSvgShape

// Own drawings for the measurement, hoisted the way the Compose emitter hoists <svg>.
private val stroke = KilnSvgPaint(fill = KilnSvgColor.None, stroke = KilnSvgColor.CurrentColor, strokeWidth = 2f, strokeCap = StrokeCap.Round, strokeJoin = StrokeJoin.Round)

private val IconHome = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.PathData("M3 11.5 12 4l9 7.500", stroke),
    KilnSvgShape.PathData("M5.500 10v8.500a1.500 1.500 0 0 0 1.500 1.500h10a1.500 1.500 0 0 0 1.500-1.500V10", stroke),
    KilnSvgShape.PathData("M10 20v-4.500a2 2 0 0 1 4 0V20", stroke),
))
private val IconSearch = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.Circle(10.5f, 10.5f, 6.5f, stroke),
    KilnSvgShape.PathData("m15.500 15.500 5 5", stroke),
))
private val IconFilms = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.Rectangle(3f, 5f, 18f, 14f, 2.5f, 2.5f, stroke),
    KilnSvgShape.PathData("M8 5v14M16 5v14M3 9.500h5M3 14.500h5M16 9.500h5M16 14.500h5", stroke),
))
private val IconStar = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.PathData("M12 3.500c.4 0 .75.23.92.58l2.2 4.46 4.92.72a1 1 0 0 1 .56 1.72l-3.56 3.47.84 4.9a1 1 0 0 1-1.46 1.06L12 18.100l-4.42 2.31a1 1 0 0 1-1.46-1.06l.84-4.9-3.56-3.47a1 1 0 0 1 .56-1.72l4.92-.72 2.2-4.46c.17-.35.52-.58.92-.58z", stroke),
))
private val IconClock = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.Circle(12f, 12f, 8.5f, stroke),
    KilnSvgShape.PathData("M12 7v5l3.500 2", stroke),
))
private val IconHeart = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.PathData("M12 20S3.500 15 3.500 9.200C3.500 6.500 5.500 4.800 7.800 4.800c1.8 0 3.3 1 4.2 2.600.9-1.600 2.400-2.600 4.200-2.600 2.3 0 4.300 1.700 4.300 4.400C20.500 15 12 20 12 20z", stroke),
))
private val IconTv = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.Rectangle(3f, 7f, 18f, 13f, 2.5f, 2.5f, stroke),
    KilnSvgShape.PathData("m8 3 4 4 4-4", stroke),
))
private val IconGear = KilnSvgIcon(0f, 0f, 24f, 24f, listOf(
    KilnSvgShape.Circle(12f, 12f, 3f, stroke),
    KilnSvgShape.PathData("M10.500 3h3l.5 2.400 1.700 1 2.300-.8 1.500 2.600-1.800 1.600v2.400l1.800 1.600-1.500 2.600-2.300-.8-1.700 1-.5 2.400h-3l-.5-2.400-1.700-1-2.300.8-1.500-2.600 1.800-1.600V9.800L4.500 8.200 6 5.600l2.3.8 1.700-1z", stroke),
))

internal val Icons = listOf(IconHome, IconSearch, IconFilms, IconStar, IconClock, IconHeart, IconTv, IconGear)

private fun fill(color: Long) = KilnSvgPaint(fill = KilnSvgColor.Fixed(Color(color)))

/** Multicolour logo: fixed fills, a translucent group, a currentColor mark and a circle cut by the box. */
internal val Logo = KilnSvgIcon(0f, 0f, 120f, 32f, listOf(
    KilnSvgShape.PathData("M4 8a6 6 0 0 1 6-6h12a6 6 0 0 1 6 6v16a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z", fill(0xFF5B5BD6)),
    KilnSvgShape.PathData("M12 9.500c0-1.200 1.300-1.900 2.300-1.300l9.400 6c.9.600.9 2 0 2.600l-9.400 6c-1 .6-2.300-.1-2.300-1.300z", fill(0xFFFFFFFF)),
    KilnSvgShape.Group(0.5f, listOf(
        KilnSvgShape.Circle(112f, 10f, 12f, fill(0xFFE5484D)),
        KilnSvgShape.Circle(104f, 20f, 9f, fill(0xFFF5A524)),
    )),
    KilnSvgShape.PathData("M36 6h4v9l8-9h5l-8.500 9.500L54 26h-5l-7-8-2 2.200V26h-4z", fill(0xFFF2F2F7)),
    KilnSvgShape.PathData("M58 12h4v14h-4zM60 5a2.500 2.500 0 1 1 0 5 2.500 2.500 0 1 1 0-5z", fill(0xFF30A46C)),
    KilnSvgShape.PathData("M68 6h4v20h-4z", fill(0xFFF2F2F7)),
    KilnSvgShape.PathData("M78 12h4v2c1.200-1.500 3-2.400 5.200-2.400 3.800 0 5.800 2.500 5.800 6.400v8h-4v-7.500c0-2.200-1-3.500-3-3.500s-4 1.500-4 4.200V26h-4z", KilnSvgPaint(fill = KilnSvgColor.CurrentColor)),
))
