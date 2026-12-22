package app.kiln.runtime

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas

data class KilnPosition(
    val x: LayoutLength = LayoutLength(percent = 50.0),
    val y: LayoutLength = LayoutLength(percent = 50.0),
)

sealed interface KilnTransform {
    data class Translate(val x: LayoutLength, val y: LayoutLength = LayoutLength()) : KilnTransform
    data class Scale(val x: Float, val y: Float = x) : KilnTransform
    data class Rotate(val degrees: Float) : KilnTransform
}

/** Filter and polygon clipping can require an offscreen pass. */
sealed interface KilnFilter {
    val amount: Float
    data class Brightness(override val amount: Float) : KilnFilter
    data class Saturate(override val amount: Float) : KilnFilter
}

internal val KilnPaint.groupsContent: Boolean
    get() = opacity != 1f || transform.isNotEmpty() || filters.isNotEmpty() || clipPolygon.isNotEmpty() || maskImage != null

internal fun KilnPaint.effectModifier(): Modifier {
    if (!groupsContent) return Modifier
    val mask = maskImage
    val maskModifier = if (mask != null) {
        Modifier
            .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
            .drawWithCache {
                val maskBrush = KilnBackground(gradient = mask).brush(size, density)?.second
                onDrawWithContent {
                    drawContent()
                    if (maskBrush != null) {
                        drawRect(brush = maskBrush, blendMode = BlendMode.DstIn)
                    }
                }
            }
    } else Modifier
    val hasCanvasEffects = opacity != 1f || transform.isNotEmpty() || filters.isNotEmpty() || clipPolygon.isNotEmpty()
    if (!hasCanvasEffects) return maskModifier
    return maskModifier.drawWithCache {
        fun coordinate(length: LayoutLength, extent: Float) =
            (length.resolve(extent.toDouble() / density)!! * density).toFloat()
        val affine = transformMatrix(transform, transformOrigin, size.width, size.height, density)
        val polygon = if (clipPolygon.isEmpty()) null else android.graphics.Path().apply {
            for ((index, point) in clipPolygon.withIndex()) {
                val x = coordinate(point.x, size.width)
                val y = coordinate(point.y, size.height)
                if (index == 0) moveTo(x, y) else lineTo(x, y)
            }
            close()
        }
        val filter = filters.fold(ColorMatrix()) { result, effect ->
            val amount = effect.amount
            val matrix = when (effect) {
                is KilnFilter.Brightness -> ColorMatrix().apply { setScale(amount, amount, amount, 1f) }
                is KilnFilter.Saturate -> ColorMatrix(floatArrayOf(
                    .213f + .787f * amount, .715f - .715f * amount, .072f - .072f * amount, 0f, 0f,
                    .213f - .213f * amount, .715f + .285f * amount, .072f - .072f * amount, 0f, 0f,
                    .213f - .213f * amount, .715f - .715f * amount, .072f + .928f * amount, 0f, 0f,
                    0f, 0f, 0f, 1f, 0f,
                ))
            }
            result.apply { postConcat(matrix) }
        }
        val layerPaint = if (opacity == 1f && filters.isEmpty()) null else android.graphics.Paint().apply {
            alpha = (opacity.coerceIn(0f, 1f) * 255 + .5f).toInt()
            if (filters.isNotEmpty()) colorFilter = ColorMatrixColorFilter(filter)
        }
        onDrawWithContent {
            if (opacity > 0f) drawIntoCanvas { canvas ->
                val native = canvas.nativeCanvas
                val restore = native.save()
                try {
                    if (!affine.isIdentity) native.concat(affine)
                    if (polygon != null) native.clipPath(polygon)
                    if (layerPaint != null) native.saveLayer(null, layerPaint)
                    drawContent()
                } finally {
                    native.restoreToCount(restore)
                }
            }
        }
    }
}

internal fun transformMatrix(
    transform: List<KilnTransform>, origin: KilnPosition, width: Float, height: Float, density: Float,
): Matrix {
    fun coordinate(length: LayoutLength, extent: Float) =
        (length.resolve(extent.toDouble() / density)!! * density).toFloat()
    val pivotX = coordinate(origin.x, width)
    val pivotY = coordinate(origin.y, height)
    return Matrix().apply {
        preTranslate(pivotX, pivotY)
        for (operation in transform) when (operation) {
            is KilnTransform.Translate -> preTranslate(coordinate(operation.x, width), coordinate(operation.y, height))
            is KilnTransform.Scale -> preScale(operation.x, operation.y)
            is KilnTransform.Rotate -> preRotate(operation.degrees)
        }
        preTranslate(-pivotX, -pivotY)
    }
}
