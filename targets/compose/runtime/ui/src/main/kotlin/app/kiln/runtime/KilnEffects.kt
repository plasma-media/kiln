package app.kiln.runtime

import android.graphics.Matrix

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

internal fun transformMatrix(
    transform: List<KilnTransform>,
    origin: KilnPosition,
    width: Float,
    height: Float,
    density: Float,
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
