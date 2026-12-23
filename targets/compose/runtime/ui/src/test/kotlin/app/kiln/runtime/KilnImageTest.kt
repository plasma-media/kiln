package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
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

    /** KILN-24: a host may return a new painter on every composition; that is not a new load. */
    @Test
    fun aNewPainterOfTheSameSourceIsNotANewLoad() {
        var loaded = 0
        var turn by mutableStateOf(0)
        compose.setContent {
            val color = if (turn % 2 == 0) Color.Red else Color.Blue
            CompositionLocalProvider(LocalKilnImage provides { ColorPainter(color) }) {
                KilnImageContent("a.png", null, ContentScale.Crop, Modifier.size(20.dp), onLoad = { loaded++ })
            }
        }
        repeat(3) {
            turn++
            compose.waitForIdle()
        }
        assertEquals(1, loaded)
    }

    /** The real pipeline: no fade, and `onLoad` once, also from the memory cache. */
    @Test
    fun coilPictureIsWholeWhenLoadedAndAnnouncedOnce() {
        val file = java.io.File.createTempFile("kiln-image", ".png")
        val red = android.graphics.Bitmap.createBitmap(4, 4, android.graphics.Bitmap.Config.ARGB_8888)
        red.eraseColor(android.graphics.Color.RED)
        file.outputStream().use { red.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        coil3.SingletonImageLoader.setUnsafe(coil3.ImageLoader.Builder(compose.activity)
            .components { add(coil3.decode.BitmapFactoryDecoder.Factory()) }.build())
        var shown by mutableStateOf(true)
        var width by mutableStateOf(20)
        var loaded = 0
        compose.setContent {
            if (shown) KilnImageContent(file.absolutePath, "P", ContentScale.Crop, Modifier.size(width.dp, 20.dp), onLoad = { loaded++ })
        }
        fun load(count: Int) = compose.waitUntil(10_000) {
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
            loaded == count
        }
        // Written on the UI thread and announced, or the recomposer of an earlier test can miss it.
        fun set(change: () -> Unit) = compose.runOnUiThread {
            change()
            androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
        }
        fun pixel(): Int {
            lateinit var bitmap: android.graphics.Bitmap
            compose.runOnUiThread {
                val view = compose.activity.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0)
                bitmap = android.graphics.Bitmap.createBitmap(view.width, view.height, android.graphics.Bitmap.Config.ARGB_8888)
                view.draw(android.graphics.Canvas(bitmap))
            }
            return bitmap.getPixel(10, 10)
        }
        load(1)
        // A crossfade of Coil runs by the real time: it would still be at its beginning here.
        compose.waitForIdle()
        assertEquals(android.graphics.Color.RED, pixel())
        set { width = 40 }
        compose.waitForIdle()
        assertEquals(1, loaded)
        set { shown = false }
        compose.waitForIdle()
        set { shown = true }
        load(2)
        compose.waitForIdle()
        assertEquals(2, loaded)
        assertEquals(android.graphics.Color.RED, pixel())
        file.delete()
    }
}
