package app.kiln.runtime

import android.graphics.BitmapFactory
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import app.kiln.logic.KilnQueryClient
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.RoborazziTaskType
import com.github.takahirom.roborazzi.captureRoboImage
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import kiln.generated.m_screens.m_Catalog_2e_tsx.Screen_Catalog
import kiln.generated.m_screens.m_Details_2e_tsx.Screen_Details
import kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home
import kiln.generated.scenario.Routes as ScenarioRoutes
import kiln.generated.scenario.routes as scenarioRoutes
import kiln.generated.scenario.setLocale as setScenarioLocale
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

    private fun pixelDiffRatio(first: File, second: File): Double {
        val a = BitmapFactory.decodeFile(first.absolutePath) ?: return 1.0
        val b = BitmapFactory.decodeFile(second.absolutePath) ?: return 1.0
        val w = minOf(a.width, b.width)
        val h = minOf(a.height, b.height)
        if (w <= 0 || h <= 0) return 1.0
        var diffPixels = 0L
        for (y in 0 until h) {
            for (x in 0 until w) {
                val p1 = a.getPixel(x, y)
                val p2 = b.getPixel(x, y)
                val dr = abs(android.graphics.Color.red(p1) - android.graphics.Color.red(p2))
                val dg = abs(android.graphics.Color.green(p1) - android.graphics.Color.green(p2))
                val db = abs(android.graphics.Color.blue(p1) - android.graphics.Color.blue(p2))
                if (dr > 16 || dg > 16 || db > 16) diffPixels++
            }
        }
        return diffPixels.toDouble() / (w.toLong() * h.toLong()).toDouble()
    }

    @Test fun captureAndVerifyCompiledScreensWithRoborazzi() {
        val dir = evidenceDir()
        val record = System.getProperty("kiln.roborazzi.record") == "true"

        val homePng = File(dir, "compose-home.png")
        val catalogPng = File(dir, "compose-catalog.png")
        val detailsPng = File(dir, "compose-details.png")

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
                runCatching { compose.onNodeWithTag("m1").fetchSemanticsNode(); true }.getOrDefault(false)
            }
            compose.mainClock.advanceTimeBy(250)
            compose.onRoot().captureRoboImage(
                filePath = catalogPng.absolutePath,
                roborazziOptions = roborazziOptions(record || !catalogPng.exists()),
            )
            assertTrue("Roborazzi catalog golden must exist", catalogPng.isFile && catalogPng.length() > 0)

            // Navigate to Details and capture
            compose.runOnUiThread {
                router.navigate(ScenarioRoutes.to_details_2f__24_id("m1"))
                androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(700)
            compose.onRoot().captureRoboImage(
                filePath = detailsPng.absolutePath,
                roborazziOptions = roborazziOptions(record || !detailsPng.exists()),
            )
            assertTrue("Roborazzi details golden must exist", detailsPng.isFile && detailsPng.length() > 0)

            val chromiumCatalog = File(dir, "chromium-catalog.png")
            val chromiumDetails = File(dir, "chromium-details.png")
            if (chromiumCatalog.isFile) {
                val ratio = pixelDiffRatio(catalogPng, chromiumCatalog)
                println("Roborazzi vs Chromium catalog pixel diff: %.2f%%".format(ratio * 100))
                assertTrue("Cross-target catalog diff too high: $ratio", ratio <= 0.35)
            }
            if (chromiumDetails.isFile) {
                val ratio = pixelDiffRatio(detailsPng, chromiumDetails)
                println("Roborazzi vs Chromium details pixel diff: %.2f%%".format(ratio * 100))
                assertTrue("Cross-target details diff too high: $ratio", ratio <= 0.25)
            }
        } finally {
            client.close()
            server.stop(0)
        }
    }

    @Test fun captureAndVerifyCompiledHomePosterWithRoborazzi() {
        val dir = evidenceDir()
        val record = System.getProperty("kiln.roborazzi.record") == "true"
        val homePng = File(dir, "compose-home.png")
        compose.setContent { Screen_Home("Kiln") }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage(
            filePath = homePng.absolutePath,
            roborazziOptions = roborazziOptions(record || !homePng.exists()),
        )
        assertTrue("Roborazzi home golden must exist", homePng.isFile && homePng.length() > 0)
    }
}
