package app.kiln.runtime

import android.graphics.BitmapFactory
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.RoborazziTaskType
import com.github.takahirom.roborazzi.captureRoboImage
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w200dp-h200dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class KilnSvgTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun parsesCompactPathAndGluedArcFlags() {
        val play = parseSvgPathData("M5 3l14 9-14 9z")
        assertFalse("play path must be non-empty", play.isEmpty)
        val playBounds = play.getBounds()
        assertEquals(5f, playBounds.left, 0.01f)
        assertEquals(3f, playBounds.top, 0.01f)
        assertEquals(19f, playBounds.right, 0.01f)
        assertEquals(21f, playBounds.bottom, 0.01f)

        val arc = parseSvgPathData("M2 12a1 1 0 012 2")
        assertFalse("glued arc path must be non-empty", arc.isEmpty)
        val arcBounds = arc.getBounds()
        assertEquals(2f, arcBounds.left, 0.05f)
        // Semicircle from (2,12) to (4,14) with sweep=1 bulges to 3 + sqrt(2) = 4.414 (Skia control hull = 4.552).
        assertTrue("arc right bound must be in 4.35..4.60, got ${arcBounds.right}", arcBounds.right in 4.35f..4.60f)
    }

    @Test
    fun hoistedIconReusesParsedPathAcrossHundredInstances() {
        val icon = KilnSvgIcon(
            0f, 0f, 24f, 24f,
            listOf(
                KilnSvgShape.PathData("M5 3l14 9-14 9z", KilnSvgPaint(fill = KilnSvgColor.CurrentColor)),
                KilnSvgShape.Circle(12f, 12f, 5f, KilnSvgPaint(fill = KilnSvgColor.None, stroke = KilnSvgColor.CurrentColor, strokeWidth = 2f)),
            ),
        )
        val firstPath = icon.shapes[0].path
        compose.setContent {
            Column {
                repeat(100) {
                    KilnSvg(icon = icon, modifier = Modifier.size(24.dp))
                }
            }
        }
        compose.waitForIdle()
        assertSame("same Path instance reused across all 100 cards", firstPath, icon.shapes[0].path)
    }

    @Test
    fun drawPhaseColorChangeCausesZeroParentRecompositions() {
        val icon = KilnSvgIcon(
            0f, 0f, 24f, 24f,
            listOf(KilnSvgShape.PathData("M0 0h24v24H0z", KilnSvgPaint(fill = KilnSvgColor.CurrentColor))),
        )
        val tint = mutableStateOf(Color(0xFFAAAAAA))
        var parentCompositions = 0
        compose.setContent {
            SideEffect { parentCompositions++ }
            Box(modifier = Modifier.size(48.dp)) {
                KilnSvg(icon = icon, modifier = Modifier.size(24.dp), color = { tint.value })
            }
        }
        compose.waitForIdle()
        val initial = parentCompositions

        repeat(50) { i ->
            compose.runOnIdle { tint.value = if (i % 2 == 0) Color.White else Color.Red }
            compose.waitForIdle()
        }
        assertEquals("color updates must not recompose parent", initial, parentCompositions)
    }

    @Test
    fun inheritsColorFromLocalKilnTextStyle() {
        val icon = KilnSvgIcon(
            0f, 0f, 24f, 24f,
            listOf(KilnSvgShape.Rectangle(0f, 0f, 24f, 24f, 4f, 4f, KilnSvgPaint(fill = KilnSvgColor.CurrentColor))),
        )
        val focused = mutableStateOf(false)
        compose.setContent {
            CompositionLocalProvider(
                LocalKilnTextStyle provides KilnInheritedTextStyle(color = if (focused.value) Color.White else Color.Gray),
            ) {
                KilnSvg(icon = icon, modifier = Modifier.size(24.dp), contentDescription = "Play")
            }
        }
        compose.waitForIdle()
        compose.runOnIdle { focused.value = true }
        compose.waitForIdle()
    }

    @Test
    fun clipsCircleExtendingOutsideViewBox() {
        // Circle centered at right edge (24, 12) with r=10 extends 10px outside the 24x24 box.
        val icon = KilnSvgIcon(
            0f, 0f, 24f, 24f,
            listOf(KilnSvgShape.Circle(24f, 12f, 10f, KilnSvgPaint(fill = KilnSvgColor.Fixed(Color.Red)))),
        )
        compose.setContent {
            Box(Modifier.size(64.dp).background(Color.Black).padding(16.dp)) {
                KilnSvg(icon = icon, modifier = Modifier.size(24.dp))
            }
        }
        compose.waitForIdle()
        val shot = File.createTempFile("kiln-svg-clip-", ".png")
        try {
            compose.onRoot().captureRoboImage(
                filePath = shot.absolutePath,
                roborazziOptions = RoborazziOptions(taskType = RoborazziTaskType.Record),
            )
            val bmp = requireNotNull(BitmapFactory.decodeFile(shot.absolutePath))
            // Inside SVG box (x=36, y=28 -> local x=20, y=12): red
            val insideR = android.graphics.Color.red(bmp.getPixel(36, 28))
            // Outside SVG box to the right (x=44, y=28 -> 4px past right edge of 24dp box): must be clipped to black!
            val outsideR = android.graphics.Color.red(bmp.getPixel(44, 28))
            assertTrue("pixel inside SVG must be red, got $insideR", insideR > 240)
            assertTrue("pixel outside SVG box must be clipped to black, got $outsideR", outsideR < 10)
        } finally {
            shot.delete()
        }
    }

    @Test
    fun groupedOpacityCompositesOverlappingShapesOnce() {
        // Two overlapping solid red shapes inside <g opacity="0.5"> on black background:
        // Correct SVG compositing: single-pass 50% red (R ~ 128), NOT double-blended 75% (R ~ 191).
        val groupIcon = KilnSvgIcon(
            0f, 0f, 40f, 40f,
            listOf(
                KilnSvgShape.Group(
                    0.5f,
                    listOf(
                        KilnSvgShape.Rectangle(0f, 0f, 30f, 40f, 0f, 0f, KilnSvgPaint(fill = KilnSvgColor.Fixed(Color.Red))),
                        KilnSvgShape.Rectangle(10f, 0f, 30f, 40f, 0f, 0f, KilnSvgPaint(fill = KilnSvgColor.Fixed(Color.Red))),
                    ),
                ),
            ),
        )
        // Single shape with opacity=0.5 AND both fill and stroke: stroke overlaps fill -> also R ~ 128!
        val fillStrokeIcon = KilnSvgIcon(
            0f, 0f, 40f, 40f,
            listOf(
                KilnSvgShape.Rectangle(
                    10f, 10f, 20f, 20f, 0f, 0f,
                    KilnSvgPaint(fill = KilnSvgColor.Fixed(Color.Red), stroke = KilnSvgColor.Fixed(Color.Red), strokeWidth = 8f, opacity = 0.5f),
                ),
            ),
        )
        compose.setContent {
            Column(Modifier.size(80.dp).background(Color.Black)) {
                KilnSvg(icon = groupIcon, modifier = Modifier.size(40.dp))
                KilnSvg(icon = fillStrokeIcon, modifier = Modifier.size(40.dp))
            }
        }
        compose.waitForIdle()
        val shot = File.createTempFile("kiln-svg-opacity-", ".png")
        try {
            compose.onRoot().captureRoboImage(
                filePath = shot.absolutePath,
                roborazziOptions = RoborazziOptions(taskType = RoborazziTaskType.Record),
            )
            val bmp = requireNotNull(BitmapFactory.decodeFile(shot.absolutePath))
            // Overlap of the two rectangles in groupIcon at (20, 20)
            val groupOverlapR = android.graphics.Color.red(bmp.getPixel(20, 20))
            // Overlap of fill and stroke on top edge of fillStrokeIcon at (20, 40 + 10 = 50)
            val fillStrokeOverlapR = android.graphics.Color.red(bmp.getPixel(20, 50))
            assertTrue("group overlap must be ~128 (single opacity pass), got $groupOverlapR", groupOverlapR in 120..136)
            assertTrue("fill+stroke overlap must be ~128 (single opacity pass), got $fillStrokeOverlapR", fillStrokeOverlapR in 120..136)
        } finally {
            shot.delete()
        }
    }
}
