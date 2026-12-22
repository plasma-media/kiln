package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.LayoutDirection as ComposeLayoutDirection
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs
import kotlin.math.max

/**
 * End-to-end parity test running ALL 59 Chromium layout cases, 6 real screen cases,
 * and 4 symbolic compiler cases through REAL Kotlin emitted by `packages/cli` on Compose 1.13.1.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledLayoutParityTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun collectTagRects(root: SemanticsNode, out: MutableMap<String, List<Double>>) {
        if (root.config.contains(SemanticsProperties.TestTag)) {
            val tag = root.config[SemanticsProperties.TestTag]
            val p = root.positionInRoot
            val sz = root.size
            out[tag] = listOf(p.x.toDouble(), p.y.toDouble(), sz.width.toDouble(), sz.height.toDouble())
        }
        for (ch in root.children) collectTagRects(ch, out)
    }

    private fun renderPaintProbes(case: CompiledParityCase, probes: JSONArray): List<String?> {
        return Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = androidx.compose.ui.platform.ComposeView(activity).apply {
                setContent {
                    Box(
                        Modifier.size(case.width.dp, case.height.dp),
                        contentAlignment = if (case.rootAutoInline) Alignment.TopCenter else Alignment.TopStart,
                    ) {
                        if (case.rtl) {
                            CompositionLocalProvider(LocalLayoutDirection provides ComposeLayoutDirection.Rtl) {
                                case.render()
                            }
                        } else {
                            case.render()
                        }
                    }
                }
            }
            activity.setContentView(view, ViewGroup.LayoutParams(case.width, case.height))
            shadowOf(Looper.getMainLooper()).idle()
            view.measure(
                View.MeasureSpec.makeMeasureSpec(case.width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(case.height, View.MeasureSpec.EXACTLY),
            )
            view.layout(0, 0, case.width, case.height)
            shadowOf(Looper.getMainLooper()).idle()
            val bitmap = Bitmap.createBitmap(case.width, case.height, Bitmap.Config.ARGB_8888)
            try {
                bitmap.eraseColor(android.graphics.Color.WHITE)
                view.draw(Canvas(bitmap))
                List(probes.length()) { idx ->
                    val pt = probes.getJSONArray(idx)
                    val px = bitmap.getPixel(pt.getInt(0), pt.getInt(1))
                    case.probeColors[px]
                }
            } finally {
                bitmap.recycle()
            }
        }
    }

    @Test
    fun allCompiledScreensMatchChromiumOnCompose1131() {
        val fixturesDir = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val rawFixtures = JSONArray(fixturesDir.resolve("fixtures.json").readText())
        val goldenCases = JSONObject(fixturesDir.resolve("chromium.golden.json").readText()).getJSONObject("cases")
        val extraDoc = JSONObject(
            requireNotNull(javaClass.classLoader?.getResourceAsStream("compiled-parity-extra.golden.json"))
                .bufferedReader().readText(),
        )
        val extraGolden = extraDoc.getJSONObject("cases")

        val probesByName = mutableMapOf<String, JSONArray>()
        for (i in 0 until rawFixtures.length()) {
            val c = rawFixtures.getJSONObject(i)
            c.optJSONArray("probes")?.let { probesByName[c.getString("name")] = it }
        }

        // `KilnFlex` (KILN-12 switch) has no KCSS0014/0016: those two cases are measured instead.
        val kiln = System.getProperty("kiln.flex.container", "flexbox") != "flexbox"
        // Verify all diagnostic-rejected cases were verified by the real compiler
        assertEquals(
            listOfNotNull(
                ("grow-refreeze-at-max" to "KCSS0014").takeUnless { kiln },
                "absolute-skips-static-ancestor" to "KCSS0002",
                ("nested-baseline" to "KCSS0016").takeUnless { kiln },
                "absolute-escapes-intervening-clip" to "KCSS0002",
                "negative-stack-behind-root" to "KCSS0017",
            ).toMap(),
            CompiledParityRegistry.verifiedDiagnostics,
        )

        var layout59Pass1 = 0
        var layout59Pass4 = 0
        var layout59Total = 0
        var real6Pass = 0
        var sym4Pass = 0
        val unexpectedFailures = mutableListOf<String>()

        println("=== REAL COMPILER EMITTED-CODE PARITY (COMPOSE 1.13.1) ===")
        var activeCase by mutableStateOf<CompiledParityCase?>(null)
        compose.setContent {
            val c = activeCase
            if (c != null) {
                key(c.name) {
                    Box(
                        Modifier.size(c.width.dp, c.height.dp),
                        contentAlignment = if (c.rootAutoInline) Alignment.TopCenter else Alignment.TopStart,
                    ) {
                        if (c.rtl) {
                            CompositionLocalProvider(LocalLayoutDirection provides ComposeLayoutDirection.Rtl) {
                                c.render()
                            }
                        } else {
                            c.render()
                        }
                    }
                }
            }
        }
        compose.waitForIdle()

        for (case in CompiledParityRegistry.cases) {
            val ref = if (case.group == "layout59") goldenCases.getJSONObject(case.name) else extraGolden.getJSONObject(case.name)
            val expectedRects = ref.getJSONObject("rects")
            val hidden = ref.optJSONArray("hidden")?.let { a -> List(a.length(), a::getString).toSet() }.orEmpty()
            val visible = expectedRects.keys().asSequence().toSet() - hidden

            val actualRects = linkedMapOf<String, List<Double>>()
            compose.runOnIdle { activeCase = case }
            compose.waitForIdle()
            collectTagRects(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode(), actualRects)

            var maxErr = 0.0
            var worstDetail = ""
            for (id in visible) {
                val exp = expectedRects.getJSONArray(id).let { List(4, it::getDouble) }
                val got = actualRects[id]
                if (got == null) {
                    maxErr = 999.0
                    worstDetail = "$id missing"
                    break
                }
                val err = exp.zip(got).maxOf { (a, b) -> abs(a - b) }
                if (err > maxErr) {
                    maxErr = err
                    worstDetail = "$id exp=$exp got=$got"
                }
            }

            var probesOk = true
            var probeDetail = ""
            val probes = probesByName[case.name]
            if (probes != null) {
                val expHits = ref.getJSONArray("hits").let { a -> List(a.length()) { if (a.isNull(it)) null else a.getString(it) } }
                val gotHits = renderPaintProbes(case, probes)
                probesOk = expHits == gotHits
                if (!probesOk) probeDetail = "probes exp=$expHits got=$gotHits"
            }

            val pass4 = maxErr <= 4.0 && probesOk
            val pass1 = maxErr <= 1.0 && probesOk
            when (case.group) {
                "layout59" -> {
                    layout59Total++
                    if (pass1) layout59Pass1++
                    if (pass4) layout59Pass4++
                    if (!pass4 && (kiln || case.name != "automatic-min-hidden")) {
                        unexpectedFailures += "${case.name}: err=${String.format("%.2f", maxErr)} $worstDetail $probeDetail"
                    }
                }
                "real6" -> {
                    if (pass4) real6Pass++
                    else unexpectedFailures += "${case.name}: err=${String.format("%.2f", maxErr)} $worstDetail"
                }
                "sym4" -> {
                    if (pass4) sym4Pass++
                    else unexpectedFailures += "${case.name}: err=${String.format("%.2f", maxErr)} $worstDetail"
                }
            }
            println("EMITTED [${case.group}] ${case.name} | err=${String.format("%.2f", maxErr)}dp | probes=${if (probes == null) "-" else if (probesOk) "OK" else "FAIL"} | ${if (pass4) "PASS" else "FAIL"} ${if (pass4) "" else "$worstDetail $probeDetail"}")
        }
        println("=== EMITTED SUMMARY: layout59=$layout59Pass4/57 valid (<=1dp: $layout59Pass1), real6=$real6Pass/6, sym4=$sym4Pass/4 ===")

        assertTrue("Expected >= 52/57 valid layout cases passing on emitted code, got $layout59Pass4", layout59Pass4 >= 52)
        assertEquals("All 6 real screen cases must pass <= 4 dp on emitted code", 6, real6Pass)
        assertEquals("All 4 symbolic compiler cases must pass <= 4 dp on emitted code", 4, sym4Pass)
        assertTrue("Unexpected emitted-code parity failures:\n${unexpectedFailures.joinToString("\n")}", unexpectedFailures.isEmpty())
    }
}
