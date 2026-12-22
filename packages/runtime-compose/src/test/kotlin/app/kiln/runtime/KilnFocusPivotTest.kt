package app.kiln.runtime

import androidx.compose.foundation.ExperimentalFoundationApi
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalFoundationApi::class)
class KilnFocusPivotTest {
    @Test fun subPixelShiftWithinHalfPixelReturnsZero() {
        val pivot = KilnFocusPivot(leadingPixels = 48.3f)
        // offset 48f -> raw distance -0.3f (|d| <= 0.5f)
        assertEquals(0f, pivot.calculateScrollDistance(offset = 48f, size = 100f, containerSize = 540f), 0f)
        // offset 48.6f -> raw distance +0.3f (|d| <= 0.5f)
        assertEquals(0f, pivot.calculateScrollDistance(offset = 48.6f, size = 100f, containerSize = 540f), 0f)

        val exactHalf = KilnFocusPivot(leadingPixels = 48f)
        // boundary: +0.5f and -0.5f
        assertEquals(0f, exactHalf.calculateScrollDistance(offset = 48.5f, size = 100f, containerSize = 540f), 0f)
        assertEquals(0f, exactHalf.calculateScrollDistance(offset = 47.5f, size = 100f, containerSize = 540f), 0f)
    }

    @Test fun shiftAboveHalfPixelIsPreservedAndPivotClamped() {
        val pivot = KilnFocusPivot(leadingPixels = 48f)
        assertEquals(0.51f, pivot.calculateScrollDistance(offset = 48.51f, size = 100f, containerSize = 540f), 1e-4f)
        assertEquals(-0.51f, pivot.calculateScrollDistance(offset = 47.49f, size = 100f, containerSize = 540f), 1e-4f)
        assertEquals(120f, pivot.calculateScrollDistance(offset = 168f, size = 100f, containerSize = 540f), 1e-4f)

        // When containerSize - size < leadingPixels, pivot clamps to (containerSize - size).coerceAtLeast(0f) = 20f
        assertEquals(0f, pivot.calculateScrollDistance(offset = 20.4f, size = 80f, containerSize = 100f), 0f)
        assertEquals(10f, pivot.calculateScrollDistance(offset = 30f, size = 80f, containerSize = 100f), 1e-4f)
    }
}
