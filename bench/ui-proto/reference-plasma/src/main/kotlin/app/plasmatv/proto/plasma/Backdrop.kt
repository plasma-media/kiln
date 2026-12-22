// Перенесено из Plasma (GPLv3), файл Backdrop.kt. Стенд, не входит в библиотеку Kiln.
// Только ScreenBackground и bakeBackdrop (Backdrop/BackdropFrame стенду не нужны:
// скримы героя запечены в картинку, пофреймовых градиентов нет).
package app.plasmatv.proto.plasma

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb

val ScreenBackground = PlasmaColors.Bg

/**
 * Home banner artwork with the [BackdropFrame] scrims painted in once: centre-cropped [source] at
 * [width]×[height], side scrim up to [fadeEndX], bottom scrim over the lower half. Runs off the main
 * thread; the result is moved to a hardware bitmap so the texture upload does not land in a UI frame.
 * Keep the stops in sync with [BackdropFrame].
 */
internal fun bakeBackdrop(source: android.graphics.Bitmap, width: Int, height: Int, fadeEndX: Float): androidx.compose.ui.graphics.ImageBitmap {
    val out = android.graphics.Bitmap.createBitmap(width, height, android.graphics.Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(out)
    val scale = maxOf(width.toFloat() / source.width, height.toFloat() / source.height)
    val w = source.width * scale; val h = source.height * scale
    val left = (width - w) / 2; val top = (height - h) / 2
    canvas.drawBitmap(source, null, android.graphics.RectF(left, top, left + w, top + h),
        android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
    val bg = ScreenBackground.toArgb()
    val bg88 = ScreenBackground.copy(alpha = .88f).toArgb()
    val clear = Color.Transparent.toArgb()
    val side = android.graphics.Paint().apply {
        shader = android.graphics.LinearGradient(0f, 0f, fadeEndX, 0f, intArrayOf(bg, bg88, clear), floatArrayOf(0f, .48f, 1f),
            android.graphics.Shader.TileMode.CLAMP)
    }
    canvas.drawRect(0f, 0f, minOf(fadeEndX, width.toFloat()), height.toFloat(), side)
    val fadeStartY = height / 2f
    val bottom = android.graphics.Paint().apply {
        shader = android.graphics.LinearGradient(0f, fadeStartY, 0f, height.toFloat(), clear, bg, android.graphics.Shader.TileMode.CLAMP)
    }
    canvas.drawRect(0f, fadeStartY, width.toFloat(), height.toFloat(), bottom)
    val hardware = out.copy(android.graphics.Bitmap.Config.HARDWARE, false)
    if (hardware != null) out.recycle()
    return (hardware ?: out).asImageBitmap()
}