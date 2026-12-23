package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.painter.BitmapPainter
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import java.io.File
import java.lang.ref.WeakReference
import kotlin.math.abs
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-22: `fixtures/paint-cover` compiled with `KILN_PAINT=none|cull|bake|all`, the four screens
 * drawn under each other with one clock. Every frame must look like `none`, and the events of the
 * runtime show that the work was really left out.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w100dp-h240dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class KilnPaintCoverTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val modes = listOf("none", "cull", "bake", "all")
    private var previous by mutableStateOf("")
    private var current by mutableStateOf("")
    private val events = modes.associateWith { mutableListOf<String>() }

    private fun picture(seed: Int, alpha: Int = 255): Bitmap {
        // Wider than the element, so that the crop matters.
        val bitmap = Bitmap.createBitmap(144, 45, Bitmap.Config.ARGB_8888)
        for (x in 0 until bitmap.width) for (y in 0 until bitmap.height) {
            bitmap.setPixel(x, y, Color.argb(alpha, (x * 2 + seed * 70) % 256, (y * 5 + seed * 110) % 256, (x + y + seed * 40) % 256))
        }
        bitmap.setHasAlpha(alpha != 255)
        return bitmap
    }

    private val pictures = mapOf("a" to picture(1), "b" to picture(2), "c" to picture(3), "glass" to picture(4, 120))
    private val pending = CompletableDeferred<Unit>()
    private val none = object : Painter() {
        override val intrinsicSize = Size.Unspecified
        override fun DrawScope.onDraw() {}
    }

    private val loader = KilnPictureLoader { _, src, _, _ ->
        if (src.startsWith("late-")) pending.await()
        pictures[src.removePrefix("late-")]?.let { KilnLoadedPicture(it, cached = true) }
    }

    private val pipelines = modes.associateWith {
        KilnPicturePipeline(loader, Dispatchers.Unconfined, { it.copy(Bitmap.Config.ARGB_8888, false) })
    }
    private val observers = modes.associateWith { mode -> { event: String -> events.getValue(mode).add(event); Unit } }

    @Composable
    private fun Screen(mode: String) {
        CompositionLocalProvider(
            LocalKilnImage provides { src ->
                if (mode != "none") null
                else when {
                    src.startsWith("late-") && !pending.isCompleted -> none
                    else -> pictures[src.removePrefix("late-")]?.let { BitmapPainter(it.asImageBitmap()) } ?: none
                }
            },
            LocalKilnPictures provides pipelines.getValue(mode),
            LocalKilnPaintObserver provides observers.getValue(mode),
        ) {
            Box(Modifier.size(96.dp, 54.dp)) {
                when (mode) {
                    "none" -> kiln.generated.paint_none.m_screens.m_Cover_2e_tsx.Screen_Cover(previous, current)
                    "cull" -> kiln.generated.paint_cull.m_screens.m_Cover_2e_tsx.Screen_Cover(previous, current)
                    "bake" -> kiln.generated.paint_bake.m_screens.m_Cover_2e_tsx.Screen_Cover(previous, current)
                    else -> kiln.generated.paint_all.m_screens.m_Cover_2e_tsx.Screen_Cover(previous, current)
                }
            }
        }
    }

    private lateinit var view: View

    private fun start() {
        compose.mainClock.autoAdvance = false
        compose.setContent { Column { modes.forEach { Screen(it) } } }
        view = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
    }

    private fun frames(count: Int = 1) {
        compose.runOnUiThread { androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }
        repeat(count) { compose.mainClock.advanceTimeByFrame() }
    }

    private fun capture(): Bitmap {
        events.values.forEach { it.clear() }
        lateinit var bitmap: Bitmap
        compose.runOnUiThread {
            bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
        }
        return bitmap
    }

    /** Compares every mode with `none`; returns the `none` picture. */
    private fun assertSame(step: String): List<Int> {
        val bitmap = capture()
        val reference = (0 until 54).flatMap { y -> (0 until 96).map { x -> bitmap.getPixel(x, y) } }
        modes.drop(1).forEachIndexed { index, mode ->
            var worst = 0
            var at = ""
            for (y in 0 until 54) for (x in 0 until 96) {
                val a = reference[y * 96 + x]
                val b = bitmap.getPixel(x, y + 54 * (index + 1))
                val difference = maxOf(abs(Color.red(a) - Color.red(b)), abs(Color.green(a) - Color.green(b)),
                    abs(Color.blue(a) - Color.blue(b)))
                if (difference > worst) { worst = difference; at = "$x,$y ${Integer.toHexString(a)} ${Integer.toHexString(b)}" }
            }
            assertTrue("$step, $mode: $worst at $at; events ${events[mode]}", worst <= 2)
        }
        return reference
    }

    private fun has(mode: String, event: String) =
        assertTrue("$mode: $event in ${events[mode]}", event in events.getValue(mode))

    private fun hasNot(mode: String, event: String) =
        assertTrue("$mode: no $event in ${events[mode]}", event !in events.getValue(mode))

    @Test
    fun transitionLooksTheSameAndCoveredLayersAreLeftOut() {
        previous = "b"
        start()
        frames(3)
        current = "a"
        frames(2)
        val seen = mutableListOf<List<Int>>()
        for (quarter in 1..3) {
            frames(6)
            seen += assertSame("${quarter * 25} %")
            has("all", "baked:0"); has("all", "baked:1"); has("all", "scrim-skip"); hasNot("all", "scrim")
            has("bake", "scrim-skip"); hasNot("cull", "scrim-skip")
            // The previous picture stays under the new one until the transition ends.
            hasNot("all", "skip:0"); hasNot("cull", "skip:0")
        }
        assertEquals("the transition is visible", 3, seen.distinct().size)
        frames(20)
        assertSame("after the transition")
        has("all", "skip:0"); has("all", "fill-skip"); has("all", "baked:1"); has("all", "scrim-skip")
        has("cull", "skip:0"); has("cull", "fill-skip"); hasNot("cull", "scrim-skip")
        hasNot("bake", "skip:0"); has("bake", "scrim-skip")
        hasNot("none", "skip:0")
    }

    @Test
    fun beforeLoadAndOnErrorTheScrimsLieOverTheBackground() {
        previous = "late-b"
        current = "late-a"
        start()
        frames(30)
        assertSame("nothing loaded")
        has("all", "scrim"); has("all", "fill"); hasNot("all", "scrim-skip")
        previous = "b"
        current = "missing"
        frames(30)
        assertSame("error over a loaded picture")
        has("all", "baked:0"); has("all", "scrim-skip")
        previous = ""
        frames(3)
        assertSame("error only")
        has("all", "scrim"); has("all", "fill")
    }

    @Test
    fun aPictureArrivingLateDoesNotDoubleTheScrims() {
        current = "a"
        previous = "late-b"
        start()
        frames(10)
        assertSame("current fading, previous not loaded")
        has("all", "scrim"); has("all", "original:1")
        frames(30)
        pending.complete(Unit)
        frames(3)
        assertSame("both loaded")
        has("all", "scrim-skip")
    }

    @Test
    fun aPictureWithAlphaIsNotBakedAndCoversNothing() {
        previous = "b"
        current = "glass"
        start()
        frames(40)
        assertSame("alpha over a picture")
        has("all", "scrim"); has("all", "original:0"); hasNot("all", "skip:0")
        previous = ""
        frames(3)
        assertSame("alpha over the background")
        has("all", "scrim"); has("all", "fill")
    }

    @Test
    fun threeQuickSwitchesDoNotBlink() {
        current = "a"
        start()
        frames(40)
        assertSame("first")
        for (next in listOf("b", "c", "a")) {
            previous = current
            current = next
            repeat(4) { frame ->
                frames()
                assertSame("switch to $next, frame $frame")
            }
        }
        frames(40)
        assertSame("settled")
        has("all", "skip:0"); has("all", "scrim-skip")
    }

    @Test
    fun aLoadedPictureFadesInBeforeItCovers() {
        val log = mutableListOf<String>()
        val pipeline = KilnPicturePipeline({ _, _, _, _ -> KilnLoadedPicture(pictures.getValue("a")) },
            Dispatchers.Unconfined, { it })
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(LocalKilnPictures provides pipeline, LocalKilnPaintObserver provides { log.add(it) }) {
                kiln.generated.paint_all.m_screens.m_Cover_2e_tsx.Screen_Cover("b", "")
            }
        }
        view = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
        frames(4)
        log.clear(); capture()
        assertTrue("during the fade: $log", "fill" in log && "scrim" in log)
        frames(20)
        log.clear(); capture()
        assertTrue("after the fade: $log", "fill-skip" in log && "scrim-skip" in log)
    }

    @Test
    fun coilLoadsAFileAndBakingRunsOffTheMainThread() {
        val file = File.createTempFile("kiln-paint", ".png")
        file.outputStream().use { pictures.getValue("a").compress(Bitmap.CompressFormat.PNG, 100, it) }
        // Robolectric has no `ImageDecoder` for files; the request itself is the one of the runtime.
        coil3.SingletonImageLoader.setUnsafe(coil3.ImageLoader.Builder(compose.activity)
            .components { add(coil3.decode.BitmapFactoryDecoder.Factory()) }.build())
        val threads = java.util.Collections.synchronizedList(mutableListOf<Thread>())
        val log = java.util.Collections.synchronizedList(mutableListOf<String>())
        val pipeline = KilnPicturePipeline(upload = { threads.add(Thread.currentThread()); it.copy(Bitmap.Config.ARGB_8888, false) })
        compose.setContent {
            CompositionLocalProvider(LocalKilnPictures provides pipeline, LocalKilnPaintObserver provides { log.add(it) }) {
                kiln.generated.paint_all.m_screens.m_Cover_2e_tsx.Screen_Cover(file.absolutePath, "")
            }
        }
        view = compose.activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
        compose.waitUntil(10_000) {
            shadowOf(Looper.getMainLooper()).idle()
            pipeline.cachedBytes > 0
        }
        compose.waitForIdle()
        capture()
        assertTrue(log.toString(), "baked:0" in log)
        assertEquals("the picture and its baked copy", 2, threads.size)
        assertTrue(threads.none { it === Looper.getMainLooper().thread })
        file.delete()
    }

    @Test
    fun twoHundredSwitchesKeepNoBitmaps() {
        val made = mutableListOf<WeakReference<Bitmap>>()
        val entry = 96 * 36 * 4 * 2
        val pipeline = KilnPicturePipeline(
            { _, _, _, _ -> KilnLoadedPicture(Bitmap.createBitmap(96, 36, Bitmap.Config.ARGB_8888).apply { setHasAlpha(false) }, true) },
            Dispatchers.Unconfined,
            { it.copy(Bitmap.Config.ARGB_8888, false).also { copy -> made.add(WeakReference(copy)) } },
            cacheBytes = entry * 4,
        )
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(LocalKilnPictures provides pipeline) {
                kiln.generated.paint_all.m_screens.m_Cover_2e_tsx.Screen_Cover(previous, current)
            }
        }
        repeat(200) {
            previous = current
            current = "picture-$it"
            frames(2)
        }
        assertEquals(400, made.size)
        assertTrue("cache ${pipeline.cachedBytes}", pipeline.cachedBytes in 1..entry * 4)
        var alive = made.size
        for (attempt in 1..20) {
            System.gc()
            Thread.sleep(50)
            alive = made.count { it.get() != null }
            if (alive <= 12) break
        }
        // Four cached entries of two bitmaps, and what the two slots on screen hold.
        assertTrue("$alive bitmaps alive", alive <= 12)
    }

    private fun shadowOf(looper: Looper) = org.robolectric.Shadows.shadowOf(looper)
}
