package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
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
                kilnUiMount(
                    listOf(
                        kilnUiNode(
                            tag = "Image",
                            rules = listOf(
                                KilnUiRule("poster", "base", emptyMap(), mapOf(
                                    "width" to "150px",
                                    "height" to "225px",
                                    "object-fit" to "cover",
                                )),
                            ),
                            classes = listOf("poster"),
                            children = emptyList(),
                            src = "https://example.invalid/poster.jpg",
                            alt = "Test Poster",
                            onLoad = { loaded++ },
                        ),
                    ),
                )
            }
        }
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Test Poster").assertExists()
        assertEquals(1, loaded)
    }
}
