package app.kiln.runtime

import android.graphics.BitmapFactory
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.RoborazziTaskType
import com.github.takahirom.roborazzi.captureRoboImage
import java.io.File
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w200dp-h100dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MaskImageTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun maskImageLinearGradientFadesLeftEdgeWithDstIn() {
        val paint = paintStyle(mapOf(
            "background-color" to "#ffffff",
            "mask-image" to "linear-gradient(90deg, transparent 40px, #000000 100px)",
        ))
        assertNotNull("maskImage must parse linear-gradient", paint.maskImage)

        compose.setContent {
            Box(Modifier.size(200.dp, 100.dp).background(Color(0xFF0A0A0F))) {
                KilnLayout(
                    LayoutNode(
                        key = "masked-row",
                        style = LayoutStyle(
                            width = LayoutLength(dp = 200.0),
                            height = LayoutLength(dp = 100.0),
                        ),
                        paint = paint,
                    ),
                )
            }
        }
        compose.waitForIdle()

        val capture = File.createTempFile("kiln-mask-image-", ".png")
        try {
            compose.onRoot().captureRoboImage(
                filePath = capture.absolutePath,
                roborazziOptions = RoborazziOptions(taskType = RoborazziTaskType.Record),
            )
            val bitmap = requireNotNull(BitmapFactory.decodeFile(capture.absolutePath))
            val leftR = android.graphics.Color.red(bitmap.getPixel(10, 50))
            val midR = android.graphics.Color.red(bitmap.getPixel(70, 50))
            val rightR = android.graphics.Color.red(bitmap.getPixel(150, 50))
            assertTrue("Left masked pixel should show background (#0A), got red=$leftR", leftR < 25)
            assertTrue("Mid fade pixel should be partially blended, got red=$midR", midR in 80..185)
            assertTrue("Right unmasked pixel should show full white (#FF), got red=$rightR", rightR > 240)
        } finally {
            capture.delete()
        }
    }
}
