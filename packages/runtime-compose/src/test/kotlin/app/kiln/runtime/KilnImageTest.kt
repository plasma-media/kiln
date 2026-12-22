package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w200dp-h100dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class KilnImageTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun imageUsesOverridePainterAndTriggersOnLoad() {
        var loaded = 0
        compose.setContent {
            CompositionLocalProvider(LocalKilnImage provides { src ->
                if (src == "https://example.invalid/poster.jpg") ColorPainter(Color.Red) else null
            }) {
                KilnImageContent(
                    src = "https://example.invalid/poster.jpg",
                    alt = "Test Poster",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(150.dp, 225.dp),
                    onLoad = { loaded++ },
                )
            }
        }
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Test Poster").assertExists()
        assertEquals(1, loaded)
    }
}
