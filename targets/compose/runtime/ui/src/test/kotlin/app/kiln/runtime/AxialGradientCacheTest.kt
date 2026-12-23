package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.IntSize
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * KILN-17 follow-up:
 * 1. два вызова [axialStrip] с равными параметрами дают один и тот же [androidx.compose.ui.graphics.ImageBitmap] из общего LRU;
 * 2. пиксельный паритет полосы с штатным [Brush]: 1232×720, 144×1080, 37×11; два направления,
 *    reverse, полупрозрачный и трёхцветный градиенты; отличие ≤ 2/255.
 *
 * Пункт 2 рисуется на голом [Canvas] под Robolectric NATIVE без [androidx.compose.ui.platform.ComposeView]:
 * ComposeView заводит кадр в процессный AndroidUiDispatcher и помнит флаг «кадр запланирован», из-за чего
 * следующий тест (FocusPaintTest) не получал кадра. Прямой Canvas этот флаг не поднимает.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AxialGradientCacheTest {
    private val semiTransparent = listOf(0f to Color(0xE60A0A0F), 1f to Color.Transparent)
    private val threeColor = listOf(0f to Color(0xFFFF0000), 0.48f to Color(0xFF00FF00), 1f to Color(0xFF0000FF))
    private val sizes = listOf(IntSize(1232, 720), IntSize(144, 1080), IntSize(37, 11))

    @Test
    fun equalParametersShareOneStrip() {
        val first = axialStrip(semiTransparent, horizontal = false, reverse = false, longEdge = 720)
        val second = axialStrip(semiTransparent.toList(), horizontal = false, reverse = false, longEdge = 720)
        assertSame("равные параметры должны давать одну полоску из общего кэша", first, second)
        val otherEdge = axialStrip(semiTransparent, horizontal = false, reverse = false, longEdge = 721)
        assertNotSame("другая длина — другая полоска", first, otherEdge)
        val otherDirection = axialStrip(semiTransparent, horizontal = true, reverse = false, longEdge = 720)
        assertNotSame("другое направление — другая полоска", first, otherDirection)
        assertEquals(null, axialStrip(listOf(0f to Color.Red), horizontal = false, reverse = false, longEdge = 100))
        assertEquals(null, axialStrip(semiTransparent, horizontal = false, reverse = false, longEdge = 0))
    }

    @Test
    fun reverseStripPutsFirstStopAtBottom() {
        // KILN-17-FIX: 0deg парсится в угол 0 → reverse = true; первая остановка должна оказаться внизу.
        val stops = listOf(0f to Color(0xFFFF0000), 1f to Color(0xFF0000FF))
        val bitmap = requireNotNull(axialStripBitmap(stops, horizontal = false, reverse = true, longEdge = 100)) {
            "полоска для reverse должна рисоваться"
        }
        try {
            assertEquals(1, bitmap.width)
            assertEquals(100, bitmap.height)
            val top = bitmap.getPixel(0, 0)
            val bottom = bitmap.getPixel(0, 99)
            // Шейдер даёт ±1 на краях (плавающая интерполяция), поэтому сравниваем доминирование канала.
            assertTrue("верх = последняя остановка (синий доминирует), получено $top",
                android.graphics.Color.blue(top) >= 250 && android.graphics.Color.blue(top) > android.graphics.Color.red(top))
            assertTrue("низ = первая остановка (красный доминирует), получено $bottom",
                android.graphics.Color.red(bottom) >= 250 && android.graphics.Color.red(bottom) > android.graphics.Color.blue(bottom))
            // Контроль: без reverse первая остановка была бы наверху — здесь наверху синий, значит порядок перевёрнут.
            val forward = requireNotNull(axialStripBitmap(stops, horizontal = false, reverse = false, longEdge = 100))
            try {
                val fTop = forward.getPixel(0, 0)
                assertTrue("прямой порядок: первая остановка (красный) наверху",
                    android.graphics.Color.red(fTop) >= 250)
            } finally {
                forward.recycle()
            }
        } finally {
            bitmap.recycle()
        }
    }

    @Test
    fun stripMatchesBrushWithinTwoPer255() {
        val failures = mutableListOf<String>()
        var checked = 0
        for (size in sizes) {
            for (horizontal in listOf(false, true)) {
                for (reverse in listOf(false, true)) {
                    for ((name, stops) in listOf("semi" to semiTransparent, "tri" to threeColor)) {
                        val longEdge = if (horizontal) size.width else size.height
                        // Полоса: тот же renderAxialStrip, что использует кэш kilnAxialGradient, растянутый
                        // один-в-один (ближайший сосед, как drawImage с FilterQuality.None).
                        val strip = requireNotNull(axialStripBitmap(stops, horizontal, reverse, longEdge))
                        val stripCanvas = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
                        stripCanvas.eraseColor(android.graphics.Color.WHITE)
                        val stretchPaint = Paint().apply { isFilterBitmap = false }
                        Canvas(stripCanvas).drawBitmap(strip, null, Rect(0, 0, size.width, size.height), stretchPaint)
                        strip.recycle()
                        // Штатный Brush: тот же аксиальный Skia LinearGradient-шейдер с той же геометрией,
                        // что и Compose Brush.linearGradient / renderAxialStrip, нарисованный прямо на rect.
                        val brushCanvas = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
                        brushCanvas.eraseColor(android.graphics.Color.WHITE)
                        val colors = IntArray(stops.size) { stops[it].second.toArgb() }
                        val positions = FloatArray(stops.size) { stops[it].first }
                        val brushShader = if (horizontal) {
                            if (reverse) android.graphics.LinearGradient(size.width.toFloat(), 0f, 0f, 0f, colors, positions, android.graphics.Shader.TileMode.CLAMP)
                            else android.graphics.LinearGradient(0f, 0f, size.width.toFloat(), 0f, colors, positions, android.graphics.Shader.TileMode.CLAMP)
                        } else if (reverse) {
                            android.graphics.LinearGradient(0f, size.height.toFloat(), 0f, 0f, colors, positions, android.graphics.Shader.TileMode.CLAMP)
                        } else {
                            android.graphics.LinearGradient(0f, 0f, 0f, size.height.toFloat(), colors, positions, android.graphics.Shader.TileMode.CLAMP)
                        }
                        val brushPaint = Paint().apply { shader = brushShader }
                        Canvas(brushCanvas).drawRect(RectF(0f, 0f, size.width.toFloat(), size.height.toFloat()), brushPaint)
                        var maxDelta = 0
                        for (y in 0 until size.height) {
                            for (x in 0 until size.width) {
                                val delta = channelDelta(stripCanvas.getPixel(x, y), brushCanvas.getPixel(x, y))
                                if (delta > maxDelta) maxDelta = delta
                            }
                        }
                        stripCanvas.recycle()
                        brushCanvas.recycle()
                        checked++
                        if (maxDelta > 2) {
                            failures += "$size ${if (horizontal) "h" else "v"}${if (reverse) "-rev" else ""} $name: Δ=$maxDelta"
                        }
                        println("AXIAL-GRADIENT ${size.width}×${size.height} ${if (horizontal) "horizontal" else "vertical"}${if (reverse) " reverse" else ""} $name | maxDelta=$maxDelta")
                    }
                }
            }
        }
        assertEquals(24, checked)
        assertTrue("Полоса расходится с Brush более чем на 2/255:\n${failures.joinToString("\n")}", failures.isEmpty())
    }

    private fun channelDelta(a: Int, b: Int): Int =
        listOf(
            abs(android.graphics.Color.red(a) - android.graphics.Color.red(b)),
            abs(android.graphics.Color.green(a) - android.graphics.Color.green(b)),
            abs(android.graphics.Color.blue(a) - android.graphics.Color.blue(b)),
            abs(android.graphics.Color.alpha(a) - android.graphics.Color.alpha(b)),
        ).max()
}