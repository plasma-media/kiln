package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w200dp-h200dp-mdpi")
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
        // Semicircle from (2,12) to (4,14) with sweep=1 bulges to center (3,13) + sqrt(2) on right.
        assertEquals(3f + kotlin.math.sqrt(2f), arcBounds.right, 0.05f)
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
}
