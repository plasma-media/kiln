package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import org.robolectric.Shadows.shadowOf
import app.kiln.logic.KilnQueryClient
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.RoborazziTaskType
import com.github.takahirom.roborazzi.captureRoboImage
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.io.FileOutputStream
import java.net.InetSocketAddress
import kiln.generated.m_screens.m_Catalog_2e_tsx.Screen_Catalog
import kiln.generated.m_screens.m_Details_2e_tsx.Screen_Details
import kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home
import kiln.generated.scenario.Routes as ScenarioRoutes
import kiln.generated.scenario.routes as scenarioRoutes
import kiln.generated.scenario.setLocale as setScenarioLocale
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class RoborazziVisualGoldenTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun evidenceDir(): File = File(requireNotNull(System.getProperty("kiln.evidence.dir"))).apply { mkdirs() }

    private fun roborazziOptions(record: Boolean): RoborazziOptions = RoborazziOptions(
        taskType = if (record) RoborazziTaskType.Record else RoborazziTaskType.Verify,
        compareOptions = RoborazziOptions.CompareOptions(changeThreshold = 0.02f),
    )

    private fun verifyOrRecord(golden: File, record: Boolean) {
        if (!record) {
            assertTrue("Roborazzi golden missing (run with -Dkiln.roborazzi.record=true to record): ${golden.name}",
                golden.isFile && golden.length() > 0)
        }
        compose.onRoot().captureRoboImage(
            filePath = golden.absolutePath,
            roborazziOptions = roborazziOptions(record),
        )
        assertTrue("Roborazzi golden must exist: ${golden.name}", golden.isFile && golden.length() > 0)
    }

    private fun requireChromiumRects(dir: File, screen: String): JSONObject {
        val rectsFile = File(dir, "chromium-scenario-rects.json")
        assertTrue("Missing mandatory Chromium geometry fixture: ${rectsFile.name}", rectsFile.isFile && rectsFile.length() > 0)
        val json = JSONObject(rectsFile.readText())
        assertTrue("Missing '$screen' section in ${rectsFile.name}", json.has(screen))
        return json.getJSONObject(screen)
    }

    private fun requireChromiumPng(dir: File, name: String): File {
        val file = File(dir, name)
        assertTrue("Missing mandatory Chromium screenshot: $name", file.isFile && file.length() > 0)
        return file
    }

    private fun pixelDiffAndWriteMap(first: File, second: File, diffOut: File): Double {
        val a = requireNotNull(BitmapFactory.decodeFile(first.absolutePath)) { "Failed to decode ${first.name}" }
        val b = requireNotNull(BitmapFactory.decodeFile(second.absolutePath)) { "Failed to decode ${second.name}" }
        assertTrue(
            "Frame size mismatch between ${first.name} (${a.width}x${a.height}) and ${second.name} (${b.width}x${b.height})",
            a.width == b.width && a.height == b.height && a.width > 0 && a.height > 0,
        )
        val w = a.width
        val h = a.height
        val diffBitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        var diffPixels = 0L
        for (y in 0 until h) {
            for (x in 0 until w) {
                val p1 = a.getPixel(x, y)
                val p2 = b.getPixel(x, y)
                val dr = abs(android.graphics.Color.red(p1) - android.graphics.Color.red(p2))
                val dg = abs(android.graphics.Color.green(p1) - android.graphics.Color.green(p2))
                val db = abs(android.graphics.Color.blue(p1) - android.graphics.Color.blue(p2))
                if (dr > 16 || dg > 16 || db > 16) {
                    diffPixels++
                    diffBitmap.setPixel(x, y, android.graphics.Color.argb(255, 255, 0, 180))
                } else {
                    val gray = (android.graphics.Color.red(p1) + android.graphics.Color.green(p1) + android.graphics.Color.blue(p1)) / 6
                    diffBitmap.setPixel(x, y, android.graphics.Color.argb(255, gray, gray, gray))
                }
            }
        }
        FileOutputStream(diffOut).use { out ->
            diffBitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        return diffPixels.toDouble() / (w.toLong() * h.toLong()).toDouble()
    }

    private fun assertCompiledBoundsMatchChromium(screenName: String, expected: JSONObject, toleranceDp: Double = 4.0) {
        val density = compose.density.density.toDouble()
        val failures = mutableListOf<String>()
        val keys = expected.keys()
        var checked = 0
        while (keys.hasNext()) {
            val id = keys.next()
            val arr = expected.getJSONArray(id)
            val target = listOf(arr.getDouble(0), arr.getDouble(1), arr.getDouble(2), arr.getDouble(3))
            val node = runCatching { compose.onNodeWithTag(id, useUnmergedTree = true).fetchSemanticsNode() }.getOrNull()
            if (node == null) {
                failures += "$screenName/$id missing in Compose semantics tree"
                continue
            }
            val b = node.boundsInRoot
            val got = listOf(b.left / density, b.top / density, b.width / density, b.height / density)
            val delta = got.zip(target).maxOf { (g, t) -> abs(g - t) }
            if (delta > toleranceDp) {
                failures += "$screenName/$id expected $target; got $got (Δ %.2f dp)".format(delta)
            }
            checked++
        }
        assertTrue("Expected at least 1 box for $screenName", checked > 0)
        assertTrue("Compiled screen geometry failures for $screenName:\n" + failures.joinToString("\n"), failures.isEmpty())
        println("Compiled $screenName geometry parity: $checked boxes within ±$toleranceDp dp")
    }

    @OptIn(ExperimentalTestApi::class)
    @Test fun captureAndVerifyCompiledScreensWithRoborazzi() {
        val dir = evidenceDir()
        val record = System.getProperty("kiln.roborazzi.record") == "true"

        val catalogPng = File(dir, "compose-catalog.png")
        val detailsPng = File(dir, "compose-details.png")
        val catalogRects = requireChromiumRects(dir, "catalog")
        val detailsRects = requireChromiumRects(dir, "details")
        val chromiumCatalog = requireChromiumPng(dir, "chromium-catalog.png")
        val chromiumDetails = requireChromiumPng(dir, "chromium-details.png")

        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/catalog") { exchange ->
            val page = exchange.requestURI.rawQuery?.substringAfter("page=")?.toIntOrNull() ?: 1
            val body = when (page) {
                1 -> """{"page":1,"nextPage":2,"items":[{"id":"m1","title":"Alpha","kind":"card"},{"id":"m2","title":"Beta","kind":"card"},{"id":"m3","title":"Gamma","kind":"card"}]}"""
                else -> """{"page":2,"nextPage":null,"items":[{"id":"m4","title":"Delta","kind":"card"},{"id":"m5","title":"Epsilon","kind":"card"}]}"""
            }.toByteArray()
            exchange.responseHeaders.add("Content-Type", "application/json")
            exchange.sendResponseHeaders(200, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        server.start()
        val client = KilnQueryClient()
        try {
            val baseUrl = "http://127.0.0.1:${server.address.port}"
            setScenarioLocale("en")
            val router = KilnRouter(scenarioRoutes, ScenarioRoutes.root())
            compose.mainClock.autoAdvance = false
            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    KilnNavDisplay(router) { entry ->
                        when (entry.destination.to) {
                            "/" -> Screen_Catalog(apiBase = baseUrl)
                            "/details/\$id" -> Screen_Details()
                        }
                    }
                }
            }
            compose.waitUntil(5000) {
                compose.mainClock.advanceTimeBy(50)
                runCatching { compose.onNodeWithTag("m5").fetchSemanticsNode(); true }.getOrDefault(false)
            }
            // Switch InputModeManager to Keyboard mode (matching TV D-pad / Chromium focus) and focus m1
            compose.runOnUiThread {
                compose.activity.window.decorView.dispatchKeyEvent(
                    android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_TAB),
                )
            }
            compose.onNodeWithTag("m1").requestFocus()
            compose.runOnUiThread {
                shadowOf(Looper.getMainLooper()).idle()
                kilnUi_flush()
            }
            compose.waitUntil(3000) {
                compose.mainClock.advanceTimeBy(50)
                compose.runOnUiThread {
                    shadowOf(Looper.getMainLooper()).idle()
                    kilnUi_flush()
                }
                runCatching { compose.onNodeWithTag("focus-badge").fetchSemanticsNode(); true }.getOrDefault(false)
            }
            compose.mainClock.advanceTimeBy(350)
            verifyOrRecord(catalogPng, record)
            assertCompiledBoundsMatchChromium("catalog", catalogRects)

            // Navigate to Details and capture
            compose.runOnUiThread {
                router.navigate(ScenarioRoutes.to_details_2f__24_id("m1"))
                androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(700)
            verifyOrRecord(detailsPng, record)
            assertCompiledBoundsMatchChromium("details", detailsRects)

            val catalogRatio = pixelDiffAndWriteMap(catalogPng, chromiumCatalog, File(dir, "diff-catalog.png"))
            println("Roborazzi vs Chromium catalog pixel diff: %.2f%%".format(catalogRatio * 100))
            assertTrue("Cross-target catalog diff too high: %.2f%%".format(catalogRatio * 100), catalogRatio <= 0.03)

            val detailsRatio = pixelDiffAndWriteMap(detailsPng, chromiumDetails, File(dir, "diff-details.png"))
            println("Roborazzi vs Chromium details pixel diff: %.2f%%".format(detailsRatio * 100))
            assertTrue("Cross-target details diff too high: %.2f%%".format(detailsRatio * 100), detailsRatio <= 0.03)
        } finally {
            client.close()
            server.stop(0)
        }
    }

    @Test fun captureAndVerifyCompiledHomePosterWithRoborazzi() {
        val dir = evidenceDir()
        val record = System.getProperty("kiln.roborazzi.record") == "true"
        val homePng = File(dir, "compose-home.png")
        val homeRects = requireChromiumRects(dir, "home")
        val chromiumHome = requireChromiumPng(dir, "chromium-home.png")

        compose.setContent {
            Box(Modifier.fillMaxSize().background(Color.White)) {
                Screen_Home("Kiln")
            }
        }
        compose.waitForIdle()
        verifyOrRecord(homePng, record)
        assertCompiledBoundsMatchChromium("home", homeRects)
        val ratio = pixelDiffAndWriteMap(homePng, chromiumHome, File(dir, "diff-home.png"))
        println("Roborazzi vs Chromium home pixel diff: %.2f%%".format(ratio * 100))
        assertTrue("Cross-target home diff too high: %.2f%%".format(ratio * 100), ratio <= 0.03)
    }
}
