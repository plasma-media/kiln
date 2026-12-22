package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalFlexBoxApi
import androidx.compose.foundation.layout.FlexAlignContent
import androidx.compose.foundation.layout.FlexAlignItems
import androidx.compose.foundation.layout.FlexAlignSelf
import androidx.compose.foundation.layout.FlexBasis
import androidx.compose.foundation.layout.FlexBox
import androidx.compose.foundation.layout.FlexBoxConfig
import androidx.compose.foundation.layout.FlexBoxScope
import androidx.compose.foundation.layout.FlexDirection as ComposeFlexDirection
import androidx.compose.foundation.layout.FlexJustifyContent
import androidx.compose.foundation.layout.FlexWrap
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection as ComposeLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * KILN-10 repeated FlexBox probe (probe code only):
 * 1) All 59 Chromium layout golden cases: raw FlexBox vs FlexBox + all meaning-preserving stock Compose lowerings
 *    (BoxWithConstraints, computed aspect-ratio, Spacer/alignSelf for auto margins, Box alignment for absolute,
 *     compile-time border+padding floor, absolutePadding for RTL, outer Box + inner widthIn/heightIn for min/max).
 *    Zero custom Layout / MeasurePolicy / Modifier.layout used in any lowering.
 * 2) 6 real screen cases (ellipsis title + badge, overflow:hidden title + badge, two texts baseline,
 *    flex:1 + max-width text block + button, wrapping chip row, aspect-ratio cards with overlay) vs Chromium.
 * 3) Performance & measurement/intrinsic call count: FlexBox vs stock Row/Column on TV Home card, row, hero
 *    and nesting depths 1, 3, 5.
 */
@OptIn(ExperimentalFlexBoxApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class FlexBoxProbeTest {

    private data class ProbeNode(
        val id: String,
        val style: LayoutStyle,
        val children: List<ProbeNode>,
        val intrinsic: LayoutIntrinsic?,
        val text: KilnText?,
        val argb: Int,
    )

    // =========================================================================
    // 1. All 59 Chromium layout golden cases: raw FlexBox vs lowered FlexBox
    // =========================================================================
    @Test
    fun probe59CasesRawVsLowered() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val golden = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")
        val flVer = System.getProperty("kiln.probe.flVersion") ?: "1.12.1"

        var total = 0
        var rawPass1 = 0
        var rawPass4 = 0
        var lowPass1 = 0
        var lowPass4 = 0

        println("=== FLEXBOX ($flVer) 59-CASE PROBE: RAW vs LOWERED ===")
        println("IDX | NAME | RAW_DP | LOW_DP | RAW_PROBES | LOW_PROBES | STATUS | LOWERINGS | DETAIL")

        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val name = case.getString("name")
            if (case.has("pixelProbes")) continue
            val viewport = case.getJSONArray("viewport")
            val colors = linkedMapOf<Int, String>()
            val root = parseNode(case.getJSONObject("root"), colors)
            if (hasAnyText(root)) continue
            total++

            val probes = case.optJSONArray("probes")
            val reference = golden.getJSONObject(name)
            val expectedRects = reference.getJSONObject("rects")
            val hidden = reference.optJSONArray("hidden")?.let { ids -> List(ids.length(), ids::getString).toSet() }.orEmpty()
            val visible = expectedRects.keys().asSequence().toSet() - hidden
            val expectedHits = reference.optJSONArray("hits")?.let { hits ->
                List(hits.length()) { if (hits.isNull(it)) null else hits.getString(it) }
            }.orEmpty()

            // Run RAW (no lowerings)
            val rawRects = linkedMapOf<String, List<Double>>()
            val rawObs = renderComposable(viewport, probes) {
                Box(Modifier.width(viewport.getInt(0).dp).height(viewport.getInt(1).dp), contentAlignment = Alignment.TopStart) {
                    RenderRawFlexBox(root, parentIsRow = true, isRoot = true, inFlexScope = null, rects = rawRects)
                }
            }
            val rawHits = if (probes == null) emptyList() else rawObs.map(colors::get)
            val (rawErr, _) = computeError(visible, expectedRects, rawRects)
            val rawProbesOk = probes == null || rawHits == expectedHits
            if (rawErr <= 1.0 && rawProbesOk) rawPass1++
            if (rawErr <= 4.0 && rawProbesOk) rawPass4++

            // Run LOWERED (all meaning-preserving stock Compose lowerings)
            val lowRects = linkedMapOf<String, List<Double>>()
            val usedLowerings = linkedSetOf<String>()
            var lowCrash: String? = null
            var lowObs: List<Int> = emptyList()
            try {
                lowObs = renderComposable(viewport, probes) {
                    val vpW = viewport.getInt(0).dp
                    val vpH = viewport.getInt(1).dp
                    Box(Modifier.width(vpW).height(vpH), contentAlignment = Alignment.TopStart) {
                        val rootAutoInline = root.style.margin.left == null && root.style.margin.right == null
                        if (rootAutoInline) {
                            usedLowerings += "root-Box-center"
                            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                                RenderLoweredFlexBox(
                                    node = root,
                                    parentIsRow = true,
                                    parentAlignItems = LayoutAlignment.Start,
                                    parentBasisW = viewport.getDouble(0),
                                    parentBasisH = viewport.getDouble(1),
                                    isRoot = true,
                                    inFlexScope = null,
                                    rects = lowRects,
                                    usedLowerings = usedLowerings,
                                )
                            }
                        } else {
                            RenderLoweredFlexBox(
                                node = root,
                                parentIsRow = true,
                                parentAlignItems = LayoutAlignment.Start,
                                parentBasisW = viewport.getDouble(0),
                                parentBasisH = viewport.getDouble(1),
                                isRoot = true,
                                inFlexScope = null,
                                rects = lowRects,
                                usedLowerings = usedLowerings,
                            )
                        }
                    }
                }
            } catch (t: Throwable) {
                lowCrash = "${t.javaClass.simpleName}: ${t.message}"
            }
            val lowHits = if (probes == null || lowCrash != null) emptyList() else lowObs.map(colors::get)
            val (lowErr, lowDetail) = if (lowCrash != null) Double.POSITIVE_INFINITY to lowCrash else computeError(visible, expectedRects, lowRects)
            val lowProbesOk = probes == null || lowHits == expectedHits
            if (lowErr <= 1.0 && lowProbesOk) lowPass1++
            if (lowErr <= 4.0 && lowProbesOk) lowPass4++

            val status = when {
                lowErr <= 1.0 && lowProbesOk -> "PASS_1DP"
                lowErr <= 4.0 && lowProbesOk -> "PASS_4DP"
                lowErr <= 4.0 && !lowProbesOk -> "FAIL_PROBES"
                else -> "FAIL_RECT"
            }
            val rawStr = if (rawErr.isFinite()) String.format("%.2f", rawErr) else "INF"
            val lowStr = if (lowErr.isFinite()) String.format("%.2f", lowErr) else "INF"
            val rpStr = if (probes == null) "-" else if (rawProbesOk) "OK" else "FAIL"
            val lpStr = if (probes == null) "-" else if (lowProbesOk) "OK" else "FAIL(exp=$expectedHits,got=$lowHits)"
            val det = if (status.startsWith("PASS")) "" else lowDetail
            println("${index + 1} | $name | $rawStr | $lowStr | $rpStr | $lpStr | $status | ${usedLowerings.joinToString(",")} | $det")
        }
        println("=== SUMMARY ($flVer): total=$total | RAW pass<=1dp=$rawPass1 pass<=4dp=$rawPass4 | LOWERED pass<=1dp=$lowPass1 pass<=4dp=$lowPass4 ===")
    }

    // =========================================================================
    // 2. Six real screen cases vs Chromium 145
    // =========================================================================
    @Test
    fun probe6RealScreenCases() {
        val flVer = System.getProperty("kiln.probe.flVersion") ?: "1.12.1"
        val realPath = System.getProperty("kiln.probe.realScreenGolden")
            ?: "/home/alternativ/.config/orca/agy-sessions/cb1e2b6f1056a4fc393a6a1aed710500/brain/f2bd4a61-2a2a-4e24-b1b3-4b90e13e2526/scratch/real-screen.golden.json"
        val doc = JSONObject(File(realPath).readText())
        val fixtures = doc.getJSONArray("fixtures")
        val goldenCases = doc.getJSONObject("cases")

        println("=== REAL SCREEN CASES ($flVer) vs Chromium ${doc.getString("chromium")} ===")
        println("CASE | RAW_DP | LOW_DP | STATUS | LOWERINGS | DETAIL")

        for (i in 0 until fixtures.length()) {
            val c = fixtures.getJSONObject(i)
            val name = c.getString("name")
            val viewport = c.getJSONArray("viewport")
            val colors = linkedMapOf<Int, String>()
            val root = parseNode(c.getJSONObject("root"), colors)
            val expectedRects = goldenCases.getJSONObject(name).getJSONObject("rects")
            val visible = expectedRects.keys().asSequence().toSet()

            // RAW
            val rawRects = linkedMapOf<String, List<Double>>()
            renderComposable(viewport, null) {
                val ff = rememberKilnFontFamily()
                CompositionLocalProvider(LocalKilnFontFamily provides ff) {
                    Box(Modifier.width(viewport.getInt(0).dp).height(viewport.getInt(1).dp), contentAlignment = Alignment.TopStart) {
                        RenderRawFlexBox(root, parentIsRow = true, isRoot = true, inFlexScope = null, rects = rawRects)
                    }
                }
            }
            val (rawErr, rawDet) = computeError(visible, expectedRects, rawRects)

            // LOWERED
            val lowRects = linkedMapOf<String, List<Double>>()
            val used = linkedSetOf<String>()
            renderComposable(viewport, null) {
                val ff = rememberKilnFontFamily()
                CompositionLocalProvider(LocalKilnFontFamily provides ff) {
                    Box(Modifier.width(viewport.getInt(0).dp).height(viewport.getInt(1).dp), contentAlignment = Alignment.TopStart) {
                        RenderLoweredFlexBox(
                            node = root,
                            parentIsRow = true,
                            parentAlignItems = LayoutAlignment.Start,
                            parentBasisW = viewport.getDouble(0),
                            parentBasisH = viewport.getDouble(1),
                            isRoot = true,
                            inFlexScope = null,
                            rects = lowRects,
                            usedLowerings = used,
                        )
                    }
                }
            }
            val (lowErr, lowDet) = computeError(visible, expectedRects, lowRects)
            val status = if (lowErr <= 4.0) "PASS_4DP" else "FAIL_RECT"
            println("$name | ${String.format("%.2f", rawErr)} | ${String.format("%.2f", lowErr)} | $status | ${used.joinToString(",")} | ${if (lowErr > 4.0) lowDet else "ok (rawDet=$rawDet)"}")
        }
    }

    // =========================================================================
    // 3. Performance + child measurement & intrinsic call count benchmark
    // =========================================================================
    private class CallCounters {
        val measures = AtomicInteger(0)
        val minIntW = AtomicInteger(0)
        val maxIntW = AtomicInteger(0)
        val minIntH = AtomicInteger(0)
        val maxIntH = AtomicInteger(0)
        val totalIntrinsics get() = minIntW.get() + maxIntW.get() + minIntH.get() + maxIntH.get()
        fun reset() {
            measures.set(0); minIntW.set(0); maxIntW.set(0); minIntH.set(0); maxIntH.set(0)
        }
    }

    @Composable
    private fun CountingLeaf(wDp: Int, hDp: Int, counters: CallCounters, modifier: Modifier = Modifier) {
        Layout(
            content = {},
            modifier = modifier,
            measurePolicy = object : MeasurePolicy {
                override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
                    counters.measures.incrementAndGet()
                    val w = wDp.dp.roundToPx().coerceIn(constraints.minWidth, constraints.maxWidth)
                    val h = hDp.dp.roundToPx().coerceIn(constraints.minHeight, constraints.maxHeight)
                    return layout(w, h) {}
                }
                override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int {
                    counters.minIntW.incrementAndGet(); return wDp.dp.roundToPx()
                }
                override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int {
                    counters.maxIntW.incrementAndGet(); return wDp.dp.roundToPx()
                }
                override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int {
                    counters.minIntH.incrementAndGet(); return hDp.dp.roundToPx()
                }
                override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int {
                    counters.maxIntH.incrementAndGet(); return hDp.dp.roundToPx()
                }
            },
        )
    }

    @Test
    fun probePerformanceAndCallCounts() {
        val flVer = System.getProperty("kiln.probe.flVersion") ?: "1.12.1"
        println("=== PERF & CALL COUNTS ($flVer): FlexBox vs Row/Column/Box (JVM Robolectric, ${Runtime.getRuntime().availableProcessors()} cores, ${System.getProperty("os.arch")}) ===")
        println("SCENARIO | ENGINE | LEAF_MEASURES | INTRINSICS (minW/maxW/minH/maxH) | MEDIAN_US | MEAN_US")

        fun bench(name: String, engine: String, width: Int, height: Int, content: @Composable (CallCounters) -> Unit) {
            val counters = CallCounters()
            Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
                val activity = controller.setup().get()
                val view = ComposeView(activity).apply { setContent { content(counters) } }
                activity.setContentView(view, ViewGroup.LayoutParams(width, height))
                shadowOf(Looper.getMainLooper()).idle()

                // Exact single-pass counts (toggle width by 1px to force real re-measure/re-layout)
                val wA = View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY)
                val hA = View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY)
                val wB = View.MeasureSpec.makeMeasureSpec(width - 1, View.MeasureSpec.EXACTLY)
                view.measure(wB, hA); view.layout(0, 0, width - 1, height)
                counters.reset()
                view.measure(wA, hA); view.layout(0, 0, width, height)
                val mCount = counters.measures.get()
                val iMinW = counters.minIntW.get()
                val iMaxW = counters.maxIntW.get()
                val iMinH = counters.minIntH.get()
                val iMaxH = counters.maxIntH.get()
                val iTot = counters.totalIntrinsics

                // Warm-up 40 passes, then measure 100 passes alternating width by 1px to prevent Android View measure cache hit
                repeat(40) { i ->
                    val w = if (i % 2 == 0) width - 1 else width
                    view.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), hA)
                    view.layout(0, 0, w, height)
                }
                val samples = LongArray(100)
                for (i in samples.indices) {
                    val w = if (i % 2 == 0) width - 1 else width
                    val t0 = System.nanoTime()
                    view.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), hA)
                    view.layout(0, 0, w, height)
                    samples[i] = System.nanoTime() - t0
                }
                samples.sort()
                val medianUs = samples[samples.size / 2] / 1000.0
                val meanUs = samples.average() / 1000.0
                println("$name | $engine | $mCount | $iTot ($iMinW/$iMaxW/$iMinH/$iMaxH) | ${String.format("%.1f", medianUs)} | ${String.format("%.1f", meanUs)}")
            }
        }

        // A. TV Home PosterCard (150x225, 4 overlay children: shimmer, poster, scrim, caption)
        bench("tv-poster-card", "Box", 150, 225) { c ->
            Box(Modifier.size(150.dp, 225.dp)) {
                CountingLeaf(150, 225, c, Modifier.matchParentSize())
                CountingLeaf(150, 225, c, Modifier.matchParentSize())
                CountingLeaf(150, 124, c, Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(124.dp))
                CountingLeaf(134, 36, c, Modifier.align(Alignment.BottomCenter).padding(8.dp))
            }
        }
        bench("tv-poster-card", "FlexBox+Box", 150, 225) { c ->
            Box(Modifier.size(150.dp, 225.dp)) {
                FlexBox(Modifier.matchParentSize()) {}
                CountingLeaf(150, 225, c, Modifier.matchParentSize())
                CountingLeaf(150, 225, c, Modifier.matchParentSize())
                CountingLeaf(150, 124, c, Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(124.dp))
                CountingLeaf(134, 36, c, Modifier.align(Alignment.BottomCenter).padding(8.dp))
            }
        }

        // B. TV Home Row (Column: title + Row of 6 PosterCards, each card has 4 leaves = 25 leaves total)
        bench("tv-home-row", "Row+Column", 960, 300) { c ->
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                CountingLeaf(200, 24, c)
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    repeat(6) {
                        Box(Modifier.size(150.dp, 225.dp)) {
                            CountingLeaf(150, 225, c, Modifier.matchParentSize())
                            CountingLeaf(150, 225, c, Modifier.matchParentSize())
                            CountingLeaf(150, 124, c, Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(124.dp))
                            CountingLeaf(134, 36, c, Modifier.align(Alignment.BottomCenter).padding(8.dp))
                        }
                    }
                }
            }
        }
        bench("tv-home-row", "FlexBox", 960, 300) { c ->
            FlexBox(
                Modifier.fillMaxWidth(),
                config = FlexBoxConfig { direction(ComposeFlexDirection.Column); rowGap(12.dp) },
            ) {
                CountingLeaf(200, 24, c, Modifier.flex { basis(24.dp); alignSelf(FlexAlignSelf.Start) })
                FlexBox(
                    Modifier.flex { basis(225.dp); alignSelf(FlexAlignSelf.Stretch) },
                    config = FlexBoxConfig { direction(ComposeFlexDirection.Row); columnGap(16.dp) },
                ) {
                    repeat(6) {
                        Box(Modifier.flex { basis(150.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) }.height(225.dp)) {
                            CountingLeaf(150, 225, c, Modifier.matchParentSize())
                            CountingLeaf(150, 225, c, Modifier.matchParentSize())
                            CountingLeaf(150, 124, c, Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(124.dp))
                            CountingLeaf(134, 36, c, Modifier.align(Alignment.BottomCenter).padding(8.dp))
                        }
                    }
                }
            }
        }

        // C. TV Home Hero (Column: title, meta row of 3 chips, body text, buttons row of 2 buttons = 7 leaves)
        bench("tv-home-hero", "Row+Column", 800, 300) { c ->
            Column(Modifier.size(800.dp, 300.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                CountingLeaf(480, 44, c)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CountingLeaf(60, 20, c); CountingLeaf(80, 20, c); CountingLeaf(50, 20, c)
                }
                CountingLeaf(520, 44, c)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    CountingLeaf(112, 44, c); CountingLeaf(120, 44, c)
                }
            }
        }
        bench("tv-home-hero", "FlexBox", 800, 300) { c ->
            FlexBox(
                Modifier.size(800.dp, 300.dp),
                config = FlexBoxConfig { direction(ComposeFlexDirection.Column); rowGap(12.dp) },
            ) {
                CountingLeaf(480, 44, c, Modifier.flex { basis(44.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                FlexBox(
                    Modifier.flex { shrink(0f); alignSelf(FlexAlignSelf.Start) },
                    config = FlexBoxConfig { direction(ComposeFlexDirection.Row); columnGap(8.dp) },
                ) {
                    CountingLeaf(60, 20, c, Modifier.flex { basis(60.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                    CountingLeaf(80, 20, c, Modifier.flex { basis(80.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                    CountingLeaf(50, 20, c, Modifier.flex { basis(50.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                }
                CountingLeaf(520, 44, c, Modifier.flex { basis(44.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                FlexBox(
                    Modifier.flex { shrink(0f); alignSelf(FlexAlignSelf.Start) },
                    config = FlexBoxConfig { direction(ComposeFlexDirection.Row); columnGap(12.dp) },
                ) {
                    CountingLeaf(112, 44, c, Modifier.flex { basis(112.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                    CountingLeaf(120, 44, c, Modifier.flex { basis(120.dp); shrink(0f); alignSelf(FlexAlignSelf.Start) })
                }
            }
        }

        // D. Nesting depths 1, 3, 5 (alternating Row/Column with 2 children per level -> 2, 8, 32 leaves; auto-sized children!)
        for (depth in listOf(1, 3, 5)) {
            @Composable
            fun NestedStock(d: Int, c: CallCounters) {
                if (d == 0) {
                    CountingLeaf(40, 20, c)
                } else if (d % 2 == 1) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        NestedStock(d - 1, c); NestedStock(d - 1, c)
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        NestedStock(d - 1, c); NestedStock(d - 1, c)
                    }
                }
            }

            @Composable
            fun NestedFlexBox(d: Int, c: CallCounters, mod: Modifier = Modifier) {
                if (d == 0) {
                    CountingLeaf(40, 20, c, mod)
                } else {
                    val isRow = d % 2 == 1
                    FlexBox(
                        modifier = mod,
                        config = FlexBoxConfig {
                            direction(if (isRow) ComposeFlexDirection.Row else ComposeFlexDirection.Column)
                            if (isRow) columnGap(4.dp) else rowGap(4.dp)
                        },
                    ) {
                        NestedFlexBox(d - 1, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                        NestedFlexBox(d - 1, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                    }
                }
            }

            bench("nest-depth-$depth-auto", "Row/Column", 960, 720) { c -> NestedStock(depth, c) }
            bench("nest-depth-$depth-auto", "FlexBox", 960, 720) { c -> NestedFlexBox(depth, c) }
        }
    }

    // =========================================================================
    // RAW FlexBox renderer (no lowerings — baseline)
    // =========================================================================
    @Composable
    private fun RenderRawFlexBox(
        node: ProbeNode,
        parentIsRow: Boolean,
        isRoot: Boolean = false,
        inFlexScope: FlexBoxScope?,
        rects: MutableMap<String, List<Double>>,
    ) {
        val s = node.style
        if (s.display == LayoutDisplay.None) return

        var mod: Modifier = Modifier
        if (inFlexScope != null && s.position != LayoutPosition.Absolute) {
            mod = with(inFlexScope) {
                mod.flex {
                    grow(s.grow.toFloat())
                    shrink(s.shrink.toFloat())
                    val mainLen = s.basis ?: if (parentIsRow) s.width else s.height
                    when {
                        mainLen == null -> basis(FlexBasis.Auto)
                        mainLen.percent != null && mainLen.dp == 0.0 -> basis(FlexBasis.Percent((mainLen.percent / 100.0).toFloat()))
                        mainLen.percent == null -> basis(mainLen.dp.dp)
                        else -> basis(FlexBasis.Percent((mainLen.percent / 100.0).toFloat()))
                    }
                    alignSelf(
                        when (s.alignSelf) {
                            LayoutAlignment.Start -> FlexAlignSelf.Start
                            LayoutAlignment.End -> FlexAlignSelf.End
                            LayoutAlignment.Center -> FlexAlignSelf.Center
                            LayoutAlignment.Stretch -> FlexAlignSelf.Stretch
                            LayoutAlignment.Baseline -> FlexAlignSelf.Baseline
                            else -> FlexAlignSelf.Auto
                        },
                    )
                }
            }
        }
        if (s.zIndex != null) mod = mod.zIndex(s.zIndex.toFloat())
        if (s.position == LayoutPosition.Relative) {
            mod = mod.offset(
                (s.inset.left?.dp ?: s.inset.right?.dp?.unaryMinus() ?: 0.0).dp,
                (s.inset.top?.dp ?: s.inset.bottom?.dp?.unaryMinus() ?: 0.0).dp,
            )
        }
        val mL = (s.margin.left?.dp ?: 0.0).coerceAtLeast(0.0).dp
        val mT = (s.margin.top?.dp ?: 0.0).coerceAtLeast(0.0).dp
        val mR = (s.margin.right?.dp ?: 0.0).coerceAtLeast(0.0).dp
        val mB = (s.margin.bottom?.dp ?: 0.0).coerceAtLeast(0.0).dp
        if (mL > 0.dp || mT > 0.dp || mR > 0.dp || mB > 0.dp) mod = mod.padding(start = mL, top = mT, end = mR, bottom = mB)

        val isFlexChild = inFlexScope != null && s.position != LayoutPosition.Absolute
        val wByBasis = isFlexChild && parentIsRow && (s.basis != null || s.width != null)
        val hByBasis = isFlexChild && !parentIsRow && (s.basis != null || s.height != null)
        if (!wByBasis && s.width != null) {
            if (s.width.percent != null && s.width.dp == 0.0) mod = mod.fillMaxWidth((s.width.percent / 100.0).toFloat().coerceIn(0f, 1f))
            else if (s.width.percent == null) mod = mod.width(s.width.dp.dp)
        } else if (isRoot && s.width == null && s.display != LayoutDisplay.InlineFlex && s.display != LayoutDisplay.InlineBlock) {
            mod = mod.fillMaxWidth()
        }
        if (!hByBasis && s.height != null) {
            if (s.height.percent != null && s.height.dp == 0.0) mod = mod.fillMaxHeight((s.height.percent / 100.0).toFloat().coerceIn(0f, 1f))
            else if (s.height.percent == null) mod = mod.height(s.height.dp.dp)
        }
        val minW = s.minWidth?.takeIf { it.percent == null }?.dp?.dp ?: Dp.Unspecified
        val maxW = s.maxWidth?.takeIf { it.percent == null }?.dp?.dp ?: Dp.Unspecified
        if (minW != Dp.Unspecified || maxW != Dp.Unspecified) {
            val effMax = if (minW != Dp.Unspecified && maxW != Dp.Unspecified && maxW < minW) minW else maxW
            mod = mod.widthIn(min = minW, max = effMax)
        }
        val minH = s.minHeight?.takeIf { it.percent == null }?.dp?.dp ?: Dp.Unspecified
        val maxH = s.maxHeight?.takeIf { it.percent == null }?.dp?.dp ?: Dp.Unspecified
        if (minH != Dp.Unspecified || maxH != Dp.Unspecified) {
            val effMax = if (minH != Dp.Unspecified && maxH != Dp.Unspecified && maxH < minH) minH else maxH
            mod = mod.heightIn(min = minH, max = effMax)
        }
        if (s.aspectRatio != null && !(s.width != null && s.height != null)) {
            mod = mod.aspectRatio(s.aspectRatio.toFloat(), matchHeightConstraintsFirst = s.height != null && s.width == null)
        }
        mod = mod.onGloballyPositioned {
            val p = it.positionInRoot()
            rects[node.id] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
        }.drawBehind { drawRect(Color(node.argb)) }
        if (s.overflow == LayoutOverflow.Hidden) mod = mod.clipToBounds()

        val pL = (s.padding.left.dp + s.border.left).coerceAtLeast(0.0).dp
        val pT = (s.padding.top.dp + s.border.top).coerceAtLeast(0.0).dp
        val pR = (s.padding.right.dp + s.border.right).coerceAtLeast(0.0).dp
        val pB = (s.padding.bottom.dp + s.border.bottom).coerceAtLeast(0.0).dp
        val padded = if (pL > 0.dp || pT > 0.dp || pR > 0.dp || pB > 0.dp) mod.padding(start = pL, top = pT, end = pR, bottom = pB) else mod

        val body: @Composable () -> Unit = {
            when {
                node.text != null -> RenderProbeText(node.text, padded)
                node.intrinsic != null && node.children.isEmpty() -> RenderIntrinsicLeaf(node.intrinsic, padded)
                else -> {
                    val thisIsRow = s.direction == FlexDirection.Row
                    val cfg = FlexBoxConfig {
                        direction(if (thisIsRow) ComposeFlexDirection.Row else ComposeFlexDirection.Column)
                        wrap(if (s.wrap) FlexWrap.Wrap else FlexWrap.NoWrap)
                        justifyContent(mapJustify(s.justifyContent))
                        if (s.alignItems == LayoutAlignment.Baseline) alignItems(FirstBaseline)
                        else alignItems(mapAlignItems(s.alignItems))
                        alignContent(mapAlignContent(s.alignContent))
                        if (s.rowGap != 0.0) rowGap(s.rowGap.dp)
                        if (s.columnGap != 0.0) columnGap(s.columnGap.dp)
                    }
                    FlexBox(modifier = padded, config = cfg) {
                        for (ch in node.children) RenderRawFlexBox(ch, parentIsRow = thisIsRow, inFlexScope = this, rects = rects)
                    }
                }
            }
        }
        if (s.layoutDirection != null) {
            CompositionLocalProvider(
                LocalLayoutDirection provides if (s.layoutDirection == LayoutDirection.Rtl) ComposeLayoutDirection.Rtl else ComposeLayoutDirection.Ltr,
            ) { body() }
        } else body()
    }

    // =========================================================================
    // LOWERED FlexBox renderer (ALL meaning-preserving stock Compose APIs only;
    // ZERO custom Layout / MeasurePolicy / Modifier.layout!)
    // =========================================================================
    private fun needsPercentResolution(children: List<ProbeNode>): Boolean = children.any { ch ->
        val cs = ch.style
        listOfNotNull(
            cs.width, cs.height, cs.minWidth, cs.minHeight, cs.maxWidth, cs.maxHeight, cs.basis,
            cs.padding.top, cs.padding.right, cs.padding.bottom, cs.padding.left,
            cs.margin.top, cs.margin.right, cs.margin.bottom, cs.margin.left,
            cs.inset.top, cs.inset.right, cs.inset.bottom, cs.inset.left,
        ).any { it.percent != null } || (cs.aspectRatio != null && cs.position == LayoutPosition.Absolute)
    }

    @Composable
    private fun RenderLoweredFlexBox(
        node: ProbeNode,
        parentIsRow: Boolean,
        parentAlignItems: LayoutAlignment = LayoutAlignment.Stretch,
        parentBasisW: Double?,
        parentBasisH: Double?,
        isRoot: Boolean = false,
        absStretchW: Boolean = false,
        absStretchH: Boolean = false,
        inFlexScope: FlexBoxScope?,
        rects: MutableMap<String, List<Double>>,
        usedLowerings: MutableSet<String>,
    ) {
        val s = node.style
        if (s.display == LayoutDisplay.None) return

        // Resolve padding & border (in CSS, % padding ALWAYS uses containing block WIDTH)
        val pTopDp = (s.padding.top.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val pRightDp = (s.padding.right.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val pBottomDp = (s.padding.bottom.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val pLeftDp = (s.padding.left.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        if (listOf(s.padding.top, s.padding.right, s.padding.bottom, s.padding.left).any { it.percent != null }) {
            usedLowerings += "BWC-pct-padding"
        }
        val edgeH = pLeftDp + pRightDp + s.border.left + s.border.right
        val edgeV = pTopDp + pBottomDp + s.border.top + s.border.bottom

        fun resolveOuter(len: LayoutLength?, basis: Double?, horiz: Boolean): Double? {
            val raw = len?.resolve(basis) ?: return null
            if (len.percent != null) usedLowerings += if (len.dp != 0.0) "BWC-calc" else "BWC-pct"
            val extra = if (horiz) edgeH else edgeV
            return if (s.boxSizing == LayoutBoxSizing.ContentBox) {
                usedLowerings += "content-box"
                max(0.0, raw) + extra
            } else {
                if (raw < extra) usedLowerings += "border-pad-floor"
                max(raw, extra)
            }
        }

        // Resolve min/max with CSS rule: min beats max when min > max
        val rawMinW = resolveOuter(s.minWidth, parentBasisW, true)
        val rawMaxW = resolveOuter(s.maxWidth, parentBasisW, true)
        val effMinW = rawMinW?.let { max(it, edgeH) }
        val effMaxW = rawMaxW?.let { max(it, effMinW ?: edgeH) }
        if (rawMinW != null && rawMaxW != null && rawMinW > rawMaxW) usedLowerings += "min>max-clamp"

        val rawMinH = resolveOuter(s.minHeight, parentBasisH, false)
        val rawMaxH = resolveOuter(s.maxHeight, parentBasisH, false)
        val effMinH = rawMinH?.let { max(it, edgeV) }
        val effMaxH = rawMaxH?.let { max(it, effMinH ?: edgeV) }
        if (rawMinH != null && rawMaxH != null && rawMinH > rawMaxH) usedLowerings += "min>max-clamp"

        var resolvedW = resolveOuter(s.width, parentBasisW, true)?.let { w ->
            w.coerceIn(effMinW ?: edgeH, effMaxW ?: Double.POSITIVE_INFINITY)
        }
        var resolvedH = resolveOuter(s.height, parentBasisH, false)?.let { h ->
            h.coerceIn(effMinH ?: edgeV, effMaxH ?: Double.POSITIVE_INFINITY)
        }
        // Lowering: computed size for aspect-ratio when one axis is known!
        if (s.aspectRatio != null) {
            if (resolvedW != null && resolvedH == null) {
                usedLowerings += "computed-aspect-ratio"
                val innerW = if (s.boxSizing == LayoutBoxSizing.BorderBox) resolvedW else max(0.0, resolvedW - edgeH)
                val rawH = innerW / s.aspectRatio
                val h = if (s.boxSizing == LayoutBoxSizing.BorderBox) max(rawH, edgeV) else max(0.0, rawH) + edgeV
                resolvedH = h.coerceIn(effMinH ?: edgeV, effMaxH ?: Double.POSITIVE_INFINITY)
            } else if (resolvedH != null && resolvedW == null) {
                usedLowerings += "computed-aspect-ratio"
                val innerH = if (s.boxSizing == LayoutBoxSizing.BorderBox) resolvedH else max(0.0, resolvedH - edgeV)
                val rawW = innerH * s.aspectRatio
                val w = if (s.boxSizing == LayoutBoxSizing.BorderBox) max(rawW, edgeH) else max(0.0, rawW) + edgeH
                resolvedW = w.coerceIn(effMinW ?: edgeH, effMaxW ?: Double.POSITIVE_INFINITY)
            }
        }

        val mLeftDp = (s.margin.left?.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val mTopDp = (s.margin.top?.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val mRightDp = (s.margin.right?.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val mBottomDp = (s.margin.bottom?.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val mainMarginDp = if (parentIsRow) mLeftDp + mRightDp else mTopDp + mBottomDp

        // Cross-axis margin: auto -> alignSelf lowering
        val crossAutoBefore = if (parentIsRow) s.margin.top == null else s.margin.left == null
        val crossAutoAfter = if (parentIsRow) s.margin.bottom == null else s.margin.right == null
        if (inFlexScope != null && (crossAutoBefore || crossAutoAfter)) usedLowerings += "cross-auto-alignSelf"

        // Main-axis basis (including margin when emulated via outer absolutePadding!)
        val isFlexChild = inFlexScope != null && s.position != LayoutPosition.Absolute
        val basisParent = if (parentIsRow) parentBasisW else parentBasisH
        val resolvedBasis: Double? = s.basis?.resolve(basisParent)?.let { raw ->
            val extra = if (s.boxSizing == LayoutBoxSizing.ContentBox) (if (parentIsRow) edgeH else edgeV) else 0.0
            val b = max(0.0, raw) + extra
            val mn = if (parentIsRow) effMinW else effMinH
            val mx = if (parentIsRow) effMaxW else effMaxH
            b.coerceIn(mn ?: 0.0, mx ?: Double.POSITIVE_INFINITY)
        }
        val effectiveMainDp: Double? = when {
            s.basis != null -> resolvedBasis // Note: if s.basis is indefinite %, resolvedBasis is null -> falls back to Auto (content)!
            parentIsRow -> resolvedW
            else -> resolvedH
        }
        val effectiveCrossDp: Double? = if (parentIsRow) resolvedH else resolvedW

        // Check if we need outer-Box + inner-widthIn/heightIn wrapper for min/max on flexing/stretched items
        val hasMaxMain = if (parentIsRow) effMaxW != null else effMaxH != null
        val hasMaxCross = if (parentIsRow) effMaxH != null else effMaxW != null
        val effectiveAlign = if (s.alignSelf == LayoutAlignment.Auto) parentAlignItems else s.alignSelf
        val needsInnerClampBox = isFlexChild && (
            (hasMaxMain && (s.grow > 0.0 || s.shrink > 0.0)) ||
                (hasMaxCross && effectiveAlign == LayoutAlignment.Stretch && effectiveCrossDp == null)
            )
        if (needsInnerClampBox) usedLowerings += "outer+inner-maxClamp"

        // Flex modifier on the direct child of FlexBox
        var flexOuterMod: Modifier = Modifier
        if (isFlexChild) {
            flexOuterMod = with(inFlexScope!!) {
                flexOuterMod.flex {
                    grow(s.grow.toFloat())
                    shrink(s.shrink.toFloat())
                    if (effectiveMainDp != null) {
                        basis((effectiveMainDp + mainMarginDp).dp)
                    } else if (s.basis != null && s.basis.percent != null && basisParent == null) {
                        // Indefinite % basis -> Auto
                        basis(FlexBasis.Auto)
                    } else {
                        basis(FlexBasis.Auto)
                    }
                    val resolvedAlignSelf = when {
                        crossAutoBefore && crossAutoAfter -> FlexAlignSelf.Center
                        crossAutoBefore -> FlexAlignSelf.End
                        crossAutoAfter -> FlexAlignSelf.Start
                        effectiveAlign == LayoutAlignment.Stretch && effectiveCrossDp != null -> {
                            usedLowerings += "explicit-alignSelf"
                            FlexAlignSelf.Start
                        }
                        effectiveAlign == LayoutAlignment.Start -> FlexAlignSelf.Start
                        effectiveAlign == LayoutAlignment.End -> FlexAlignSelf.End
                        effectiveAlign == LayoutAlignment.Center -> FlexAlignSelf.Center
                        effectiveAlign == LayoutAlignment.Stretch -> FlexAlignSelf.Stretch
                        effectiveAlign == LayoutAlignment.Baseline -> FlexAlignSelf.Baseline
                        else -> FlexAlignSelf.Start
                    }
                    alignSelf(resolvedAlignSelf)
                }
            }
        }
        if (s.zIndex != null) flexOuterMod = flexOuterMod.zIndex(s.zIndex.toFloat())
        if (s.position == LayoutPosition.Relative) {
            val dx = (s.inset.left?.resolve(parentBasisW) ?: s.inset.right?.resolve(parentBasisW)?.unaryMinus() ?: 0.0).dp
            val dy = (s.inset.top?.resolve(parentBasisH) ?: s.inset.bottom?.resolve(parentBasisH)?.unaryMinus() ?: 0.0).dp
            if (dx != 0.dp || dy != 0.dp) flexOuterMod = flexOuterMod.offset(dx, dy)
        }
        // Lowering: absolutePadding for physical CSS margins (never mirrored in RTL!)
        if (mLeftDp > 0.0 || mTopDp > 0.0 || mRightDp > 0.0 || mBottomDp > 0.0) {
            if (s.layoutDirection == LayoutDirection.Rtl || LocalLayoutDirection.current == ComposeLayoutDirection.Rtl) {
                usedLowerings += "absolutePadding-rtl"
            }
            flexOuterMod = flexOuterMod.absolutePadding(left = mLeftDp.dp, top = mTopDp.dp, right = mRightDp.dp, bottom = mBottomDp.dp)
        }

        // Inner border-box modifier
        val renderBorderBox: @Composable (Modifier) -> Unit = { startMod ->
            var boxMod: Modifier = startMod
            val widthHandledByBasis = isFlexChild && !needsInnerClampBox && parentIsRow && (effectiveMainDp != null || s.basis != null)
            val heightHandledByBasis = isFlexChild && !needsInnerClampBox && !parentIsRow && (effectiveMainDp != null || s.basis != null)

            if (needsInnerClampBox) {
                if (hasMaxMain && parentIsRow) boxMod = boxMod.widthIn(min = effMinW?.dp ?: Dp.Unspecified, max = effMaxW?.dp ?: Dp.Unspecified).fillMaxWidth()
                if (hasMaxMain && !parentIsRow) boxMod = boxMod.heightIn(min = effMinH?.dp ?: Dp.Unspecified, max = effMaxH?.dp ?: Dp.Unspecified).fillMaxHeight()
                if (hasMaxCross && parentIsRow && effectiveCrossDp == null) boxMod = boxMod.heightIn(min = effMinH?.dp ?: Dp.Unspecified, max = effMaxH?.dp ?: Dp.Unspecified).fillMaxHeight()
                if (hasMaxCross && !parentIsRow && effectiveCrossDp == null) boxMod = boxMod.widthIn(min = effMinW?.dp ?: Dp.Unspecified, max = effMaxW?.dp ?: Dp.Unspecified).fillMaxWidth()
            }

            if (!widthHandledByBasis && !(needsInnerClampBox && parentIsRow && hasMaxMain) && resolvedW != null) {
                boxMod = boxMod.width(resolvedW.dp)
            } else if (absStretchW) {
                boxMod = boxMod.fillMaxWidth()
            } else if (isRoot && resolvedW == null && s.display != LayoutDisplay.InlineFlex && s.display != LayoutDisplay.InlineBlock) {
                boxMod = boxMod.fillMaxWidth()
            }
            if (!heightHandledByBasis && !(needsInnerClampBox && !parentIsRow && hasMaxMain) && resolvedH != null) {
                boxMod = boxMod.height(resolvedH.dp)
            } else if (absStretchH) {
                boxMod = boxMod.fillMaxHeight()
            }

            if (effMinW != null || effMaxW != null) {
                boxMod = boxMod.widthIn(min = effMinW?.dp ?: Dp.Unspecified, max = effMaxW?.dp ?: Dp.Unspecified)
            }
            if (effMinH != null || effMaxH != null) {
                boxMod = boxMod.heightIn(min = effMinH?.dp ?: Dp.Unspecified, max = effMaxH?.dp ?: Dp.Unspecified)
            }
            if (s.aspectRatio != null && resolvedW == null && resolvedH == null) {
                boxMod = boxMod.aspectRatio(s.aspectRatio.toFloat())
            }

            boxMod = boxMod
                .onGloballyPositioned {
                    val p = it.positionInRoot()
                    rects[node.id] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
                }
                .drawBehind { drawRect(Color(node.argb)) }
            if (s.overflow == LayoutOverflow.Hidden) boxMod = boxMod.clipToBounds()

            val padL = (pLeftDp + s.border.left).dp
            val padT = (pTopDp + s.border.top).dp
            val padR = (pRightDp + s.border.right).dp
            val padB = (pBottomDp + s.border.bottom).dp
            val paddedMod = if (padL > 0.dp || padT > 0.dp || padR > 0.dp || padB > 0.dp) {
                boxMod.absolutePadding(left = padL, top = padT, right = padR, bottom = padB)
            } else boxMod

            val thisIsRow = s.direction == FlexDirection.Row
            val flowChildren = node.children.filter { it.style.position != LayoutPosition.Absolute && it.style.display != LayoutDisplay.None }
            val absChildren = node.children.filter { it.style.position == LayoutPosition.Absolute && it.style.display != LayoutDisplay.None }

            val hasMainAutoMargin = flowChildren.any { ch ->
                if (thisIsRow) ch.style.margin.left == null || ch.style.margin.right == null
                else ch.style.margin.top == null || ch.style.margin.bottom == null
            }
            if (hasMainAutoMargin) usedLowerings += "Spacer-auto-margin"

            val childNeedBwc = needsPercentResolution(node.children)
            // If this container is stretched horizontally by a Column parent with known width, its inner width is known without nested BoxWithConstraints
            // (nested BoxWithConstraints inside an auto-sized FlexBox child crashes Compose because FlexBox queries intrinsics on SubcomposeLayout!).
            val stretchedWFromParent = if (isFlexChild && !parentIsRow && effectiveAlign == LayoutAlignment.Stretch && resolvedW == null && parentBasisW != null) {
                max(0.0, parentBasisW - mLeftDp - mRightDp)
            } else null
            val stretchedHFromParent = if (isFlexChild && parentIsRow && effectiveAlign == LayoutAlignment.Stretch && resolvedH == null && parentBasisH != null) {
                max(0.0, parentBasisH - mTopDp - mBottomDp)
            } else null
            val ownDefiniteW = (resolvedW ?: stretchedWFromParent)?.let { max(0.0, it - edgeH) }
            val ownDefiniteH = (resolvedH ?: stretchedHFromParent)?.let { max(0.0, it - edgeV) }

            val renderChildren: @Composable (Double?, Double?, Modifier) -> Unit = { childBasisW, childBasisH, innerMod ->
                when {
                    node.text != null -> RenderProbeText(node.text, innerMod)
                    node.intrinsic != null && node.children.isEmpty() -> RenderIntrinsicLeaf(node.intrinsic, innerMod)
                    else -> {
                        val cfg = FlexBoxConfig {
                            direction(if (thisIsRow) ComposeFlexDirection.Row else ComposeFlexDirection.Column)
                            wrap(if (s.wrap) FlexWrap.Wrap else FlexWrap.NoWrap)
                            justifyContent(if (hasMainAutoMargin) FlexJustifyContent.Start else mapJustify(s.justifyContent))
                            if (s.alignItems == LayoutAlignment.Baseline) alignItems(FirstBaseline)
                            else alignItems(mapAlignItems(s.alignItems))
                            // Avoid 1.12.1 alignContent=Stretch bug on nowrap containers
                            alignContent(if (s.wrap) mapAlignContent(s.alignContent) else FlexAlignContent.Start)
                            if (s.rowGap != 0.0) rowGap(s.rowGap.dp)
                            if (s.columnGap != 0.0) columnGap(s.columnGap.dp)
                        }
                        FlexBox(modifier = innerMod, config = cfg) {
                            for (ch in flowChildren) {
                                val autoBefore = if (thisIsRow) ch.style.margin.left == null else ch.style.margin.top == null
                                val autoAfter = if (thisIsRow) ch.style.margin.right == null else ch.style.margin.bottom == null
                                if (autoBefore) Spacer(Modifier.flex { grow(1f); shrink(0f); basis(0.dp) })
                                RenderLoweredFlexBox(
                                    node = ch,
                                    parentIsRow = thisIsRow,
                                    parentAlignItems = s.alignItems,
                                    parentBasisW = childBasisW,
                                    parentBasisH = childBasisH,
                                    inFlexScope = this,
                                    rects = rects,
                                    usedLowerings = usedLowerings,
                                )
                                if (autoAfter) Spacer(Modifier.flex { grow(1f); shrink(0f); basis(0.dp) })
                            }
                        }
                    }
                }
            }

            val renderWithAbs: @Composable () -> Unit = {
                val canUseBwc = !isFlexChild || effectiveMainDp != null // FlexBox queries intrinsics on auto-sized children -> SubcomposeLayout throws!
                if (absChildren.isEmpty()) {
                    if (childNeedBwc && (ownDefiniteW == null || ownDefiniteH == null) && canUseBwc) {
                        usedLowerings += "BoxWithConstraints"
                        BoxWithConstraints(modifier = paddedMod) {
                            val bwcW = ownDefiniteW ?: if (constraints.hasBoundedWidth) maxWidth.value.toDouble() else null
                            val bwcH = ownDefiniteH ?: if (constraints.hasFixedHeight && resolvedH != null) maxHeight.value.toDouble() else null
                            renderChildren(bwcW, bwcH, Modifier.fillMaxWidth().let { if (resolvedH != null || absStretchH) it.fillMaxHeight() else it })
                        }
                    } else {
                        if (childNeedBwc && (stretchedWFromParent != null || stretchedHFromParent != null)) usedLowerings += "propagated-BWC-size"
                        renderChildren(ownDefiniteW, ownDefiniteH, paddedMod)
                    }
                } else {
                    usedLowerings += "Box-absolute"
                    val containerPadBoxMod = boxMod
                    val renderAbsContainer: @Composable androidx.compose.foundation.layout.BoxScope.(Double?, Double?) -> Unit = { padBoxW, padBoxH ->
                        val cW = padBoxW?.let { max(0.0, it - pLeftDp - pRightDp) }
                        val cH = padBoxH?.let { max(0.0, it - pTopDp - pBottomDp) }
                        renderChildren(
                            cW,
                            cH,
                            Modifier.matchParentSize().absolutePadding(left = padL, top = padT, right = padR, bottom = padB),
                        )
                        for (absChild in absChildren) {
                            RenderAbsoluteChild(
                                absChild = absChild,
                                parentStyle = s,
                                padBoxW = padBoxW,
                                padBoxH = padBoxH,
                                pLeft = pLeftDp,
                                pTop = pTopDp,
                                pRight = pRightDp,
                                pBottom = pBottomDp,
                                rects = rects,
                                usedLowerings = usedLowerings,
                            )
                        }
                    }
                    if ((childNeedBwc || ownDefiniteW == null || ownDefiniteH == null) && canUseBwc) {
                        BoxWithConstraints(modifier = containerPadBoxMod) {
                            val pbW = max(0.0, maxWidth.value.toDouble() - s.border.left - s.border.right)
                            val pbH = max(0.0, maxHeight.value.toDouble() - s.border.top - s.border.bottom)
                            renderAbsContainer(pbW, pbH)
                        }
                    } else {
                        Box(modifier = containerPadBoxMod) {
                            val pbW = (resolvedW ?: stretchedWFromParent)?.let { max(0.0, it - s.border.left - s.border.right) }
                            val pbH = (resolvedH ?: stretchedHFromParent)?.let { max(0.0, it - s.border.top - s.border.bottom) }
                            renderAbsContainer(pbW, pbH)
                        }
                    }
                }
            }

            if (s.layoutDirection != null) {
                CompositionLocalProvider(
                    LocalLayoutDirection provides if (s.layoutDirection == LayoutDirection.Rtl) ComposeLayoutDirection.Rtl else ComposeLayoutDirection.Ltr,
                ) { renderWithAbs() }
            } else {
                renderWithAbs()
            }
        }

        if (needsInnerClampBox) {
            Box(modifier = flexOuterMod, contentAlignment = Alignment.TopStart) {
                renderBorderBox(Modifier)
            }
        } else {
            renderBorderBox(flexOuterMod)
        }
    }

    @Composable
    private fun androidx.compose.foundation.layout.BoxScope.RenderAbsoluteChild(
        absChild: ProbeNode,
        parentStyle: LayoutStyle,
        padBoxW: Double?,
        padBoxH: Double?,
        pLeft: Double,
        pTop: Double,
        pRight: Double,
        pBottom: Double,
        rects: MutableMap<String, List<Double>>,
        usedLowerings: MutableSet<String>,
    ) {
        val cs = absChild.style
        val bL = parentStyle.border.left
        val bT = parentStyle.border.top
        val bR = parentStyle.border.right
        val bB = parentStyle.border.bottom

        val left = cs.inset.left?.resolve(padBoxW)
        val right = cs.inset.right?.resolve(padBoxW)
        val top = cs.inset.top?.resolve(padBoxH)
        val bottom = cs.inset.bottom?.resolve(padBoxH)
        if (listOfNotNull(cs.inset.left, cs.inset.right, cs.inset.top, cs.inset.bottom).any { it.percent != null }) {
            usedLowerings += "BWC-pct-inset"
        }

        val dualX = left != null && right != null
        val dualY = top != null && bottom != null
        val autoMX = cs.margin.left == null || cs.margin.right == null
        val autoMY = cs.margin.top == null || cs.margin.bottom == null
        val staticPos = left == null && right == null && top == null && bottom == null

        var wrapper: Modifier = Modifier.absolutePadding(left = bL.dp, top = bT.dp, right = bR.dp, bottom = bB.dp)
        if (cs.zIndex != null) wrapper = wrapper.zIndex(cs.zIndex.toFloat())

        if (staticPos) {
            usedLowerings += "Box-abs-static-align"
            val row = parentStyle.direction == FlexDirection.Row
            val hAlign = mapHorizontalAlignment(if (row) parentStyle.justifyContent else if (cs.alignSelf != LayoutAlignment.Auto) cs.alignSelf else parentStyle.alignItems)
            val vAlign = mapVerticalAlignment(if (!row) parentStyle.justifyContent else if (cs.alignSelf != LayoutAlignment.Auto) cs.alignSelf else parentStyle.alignItems)
            val align = combineAlignment(hAlign, vAlign)
            Box(
                modifier = wrapper.matchParentSize().absolutePadding(left = pLeft.dp, top = pTop.dp, right = pRight.dp, bottom = pBottom.dp),
                contentAlignment = align,
            ) {
                RenderLoweredFlexBox(absChild, parentIsRow = row, parentBasisW = padBoxW, parentBasisH = padBoxH, inFlexScope = null, rects = rects, usedLowerings = usedLowerings)
            }
            return
        }

        // Compute stretch / alignment for dual insets (including auto margins & aspect-ratio)
        val explicitW = cs.width?.resolve(padBoxW)
        val explicitH = cs.height?.resolve(padBoxH)
        val blockStretch = cs.alignSelf == LayoutAlignment.Auto || (cs.alignSelf == LayoutAlignment.Stretch && cs.margin.top != null && cs.margin.bottom != null)
        val stretchH = dualY && explicitH == null && blockStretch && (cs.aspectRatio == null || cs.alignSelf == LayoutAlignment.Stretch || (!dualX && explicitW == null))
        val stretchW = dualX && explicitW == null && (cs.aspectRatio == null || (!stretchH && explicitH == null))

        if (dualX || dualY) {
            if (autoMX || autoMY) usedLowerings += "Box-abs-auto-margin"
            if (cs.alignSelf != LayoutAlignment.Auto) usedLowerings += "Box-abs-dual-align"
            if (cs.aspectRatio != null) usedLowerings += "Box-abs-ratio"

            val hAlign = when {
                dualX && cs.margin.left == null && cs.margin.right == null -> Alignment.CenterHorizontally
                dualX && cs.margin.left == null -> Alignment.End
                right != null && left == null -> Alignment.End
                else -> Alignment.Start
            }
            val vAlign = when {
                dualY && cs.margin.top == null && cs.margin.bottom == null -> Alignment.CenterVertically
                dualY && cs.margin.top == null -> Alignment.Bottom
                dualY && cs.alignSelf != LayoutAlignment.Auto && cs.alignSelf != LayoutAlignment.Stretch -> mapVerticalAlignment(cs.alignSelf)
                bottom != null && top == null -> Alignment.Bottom
                else -> Alignment.Top
            }
            // Note: negative margins / overflowing auto-margins need unbounded wrapContentSize
            val overflowsV = dualY && explicitH != null && padBoxH != null && (padBoxH - (top ?: 0.0) - (bottom ?: 0.0)) < explicitH
            val overflowsH = dualX && explicitW != null && padBoxW != null && (padBoxW - (left ?: 0.0) - (right ?: 0.0)) < explicitW
            // Compute aspect-ratio override when dual insets give one stretched axis and ratio determines the other
            val computedRatioNode = if (cs.aspectRatio != null && (stretchW != stretchH) && padBoxW != null && padBoxH != null) {
                val sw = if (stretchW) max(0.0, padBoxW - (left ?: 0.0) - (right ?: 0.0)) else null
                val sh = if (stretchH) max(0.0, padBoxH - (top ?: 0.0) - (bottom ?: 0.0)) else null
                val newW = sw ?: sh?.let { it * cs.aspectRatio }
                val newH = sh ?: sw?.let { it / cs.aspectRatio }
                absChild.copy(style = cs.copy(width = newW?.let { LayoutLength(it) } ?: cs.width, height = newH?.let { LayoutLength(it) } ?: cs.height))
            } else absChild
            val ratioOverflowsV = cs.aspectRatio != null && dualY && computedRatioNode.style.height?.resolve(padBoxH)?.let { h ->
                padBoxH != null && h > padBoxH - (top ?: 0.0) - (bottom ?: 0.0)
            } == true

            val padMod = wrapper.matchParentSize().absolutePadding(
                left = (left ?: 0.0).coerceAtLeast(0.0).dp,
                top = (top ?: 0.0).coerceAtLeast(0.0).dp,
                right = (right ?: 0.0).coerceAtLeast(0.0).dp,
                bottom = (bottom ?: 0.0).coerceAtLeast(0.0).dp,
            )

            if (overflowsV || overflowsH || ratioOverflowsV) {
                if (autoMX || autoMY) {
                    // CSS: horizontal negative auto margins clamp to start (0), vertical negative auto margins center
                    val effectiveH = if (overflowsH && autoMX) Alignment.Start else hAlign
                    val alignBox = combineAlignment(effectiveH, vAlign)
                    Box(modifier = padMod, contentAlignment = alignBox) {
                        Box(modifier = Modifier.wrapContentSize(align = alignBox, unbounded = true)) {
                            RenderLoweredFlexBox(
                                computedRatioNode,
                                parentIsRow = parentStyle.direction == FlexDirection.Row,
                                parentBasisW = padBoxW,
                                parentBasisH = padBoxH,
                                absStretchW = stretchW && computedRatioNode.style.width == null,
                                absStretchH = stretchH && computedRatioNode.style.height == null,
                                inFlexScope = null,
                                rects = rects,
                                usedLowerings = usedLowerings,
                            )
                        }
                    }
                } else if (ratioOverflowsV) {
                    val alignBox = combineAlignment(hAlign, Alignment.Top)
                    Box(modifier = padMod, contentAlignment = alignBox) {
                        Box(modifier = Modifier.wrapContentSize(align = Alignment.TopStart, unbounded = true)) {
                            RenderLoweredFlexBox(
                                computedRatioNode,
                                parentIsRow = parentStyle.direction == FlexDirection.Row,
                                parentBasisW = padBoxW,
                                parentBasisH = padBoxH,
                                absStretchW = false,
                                absStretchH = false,
                                inFlexScope = null,
                                rects = rects,
                                usedLowerings = usedLowerings,
                            )
                        }
                    }
                } else {
                    // Dual-inset overflow with explicit align-self (e.g. #53 c): clamp aligned y into [0, available - used]
                    val availH = padBoxH ?: 0.0
                    val usedH = explicitH ?: 0.0
                    val freeY = availH - usedH - (top ?: 0.0) - (bottom ?: 0.0)
                    val alignedY = (top ?: 0.0) + when (cs.alignSelf) {
                        LayoutAlignment.End -> freeY
                        LayoutAlignment.Center -> freeY / 2.0
                        else -> 0.0
                    }
                    val clampedY = alignedY.coerceIn(0.0, max(0.0, availH - usedH))
                    Box(
                        modifier = wrapper.matchParentSize().offset(x = (left ?: 0.0).dp, y = clampedY.dp),
                        contentAlignment = Alignment.TopStart,
                    ) {
                        RenderLoweredFlexBox(
                            computedRatioNode,
                            parentIsRow = parentStyle.direction == FlexDirection.Row,
                            parentBasisW = padBoxW,
                            parentBasisH = padBoxH,
                            absStretchW = stretchW && computedRatioNode.style.width == null,
                            absStretchH = false,
                            inFlexScope = null,
                            rects = rects,
                            usedLowerings = usedLowerings,
                        )
                    }
                }
            } else {
                Box(modifier = padMod, contentAlignment = combineAlignment(hAlign, vAlign)) {
                    RenderLoweredFlexBox(
                        computedRatioNode,
                        parentIsRow = parentStyle.direction == FlexDirection.Row,
                        parentBasisW = padBoxW,
                        parentBasisH = padBoxH,
                        absStretchW = stretchW && computedRatioNode.style.width == null,
                        absStretchH = stretchH && computedRatioNode.style.height == null,
                        inFlexScope = null,
                        rects = rects,
                        usedLowerings = usedLowerings,
                    )
                }
            }
        } else {
            // Single-sided insets: use offset so overflowing absolute child keeps its full explicit width/height (e.g. #52)
            val align = when {
                right != null && bottom != null -> Alignment.BottomEnd
                right != null -> Alignment.TopEnd
                bottom != null -> Alignment.BottomStart
                else -> Alignment.TopStart
            }
            val ox = (left ?: right?.unaryMinus() ?: 0.0).dp
            val oy = (top ?: bottom?.unaryMinus() ?: 0.0).dp
            Box(
                modifier = wrapper.matchParentSize().offset(x = ox, y = oy),
                contentAlignment = align,
            ) {
                Box(modifier = Modifier.wrapContentSize(align = align, unbounded = true)) {
                    RenderLoweredFlexBox(
                        absChild,
                        parentIsRow = parentStyle.direction == FlexDirection.Row,
                        parentBasisW = padBoxW,
                        parentBasisH = padBoxH,
                        inFlexScope = null,
                        rects = rects,
                        usedLowerings = usedLowerings,
                    )
                }
            }
        }
    }

    // =========================================================================
    // Helpers
    // =========================================================================
    @Composable
    private fun RenderProbeText(t: KilnText, modifier: Modifier) {
        val ff = LocalKilnFontFamily.current ?: rememberKilnFontFamily()
        val ws = t.whiteSpace
        val txt = when (ws) {
            KilnWhiteSpace.PreLine -> kilnCollapseWhitespace(t.value, preLine = true)
            else -> kilnCollapseWhitespace(t.value, preLine = false)
        }
        BasicText(
            text = txt,
            modifier = modifier,
            style = TextStyle(
                fontFamily = ff,
                fontSize = t.size.sp,
                lineHeight = (t.lineHeight ?: (t.size * 1.2f)).sp,
                fontWeight = FontWeight(t.weight),
                letterSpacing = t.letterSpacing.sp,
                textAlign = t.align,
                lineHeightStyle = LineHeightStyle(
                    alignment = LineHeightStyle.Alignment.Center,
                    trim = LineHeightStyle.Trim.None,
                    mode = LineHeightStyle.Mode.Tight,
                ),
                platformStyle = KilnDefaultPlatformTextStyle,
            ),
            softWrap = ws != KilnWhiteSpace.Nowrap,
            overflow = if (t.ellipsis) TextOverflow.Ellipsis else TextOverflow.Clip,
            maxLines = t.maxLines ?: if (ws == KilnWhiteSpace.Nowrap) 1 else Int.MAX_VALUE,
        )
    }

    @Composable
    private fun RenderIntrinsicLeaf(intrinsic: LayoutIntrinsic, modifier: Modifier) {
        val iw = intrinsic.maxWidth.roundToInt()
        val ih = intrinsic.height(null).roundToInt()
        Layout(
            content = {},
            modifier = modifier,
            measurePolicy = object : MeasurePolicy {
                override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints) =
                    layout(iw.coerceIn(constraints.minWidth, constraints.maxWidth), ih.coerceIn(constraints.minHeight, constraints.maxHeight)) {}
                override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int) = iw
                override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int) = iw
                override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int) = ih
                override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int) = ih
            },
        )
    }

    private fun mapJustify(a: LayoutAlignment) = when (a) {
        LayoutAlignment.End -> FlexJustifyContent.End
        LayoutAlignment.Center -> FlexJustifyContent.Center
        LayoutAlignment.SpaceBetween -> FlexJustifyContent.SpaceBetween
        LayoutAlignment.SpaceAround -> FlexJustifyContent.SpaceAround
        LayoutAlignment.SpaceEvenly -> FlexJustifyContent.SpaceEvenly
        else -> FlexJustifyContent.Start
    }

    private fun mapAlignItems(a: LayoutAlignment) = when (a) {
        LayoutAlignment.Start -> FlexAlignItems.Start
        LayoutAlignment.End -> FlexAlignItems.End
        LayoutAlignment.Center -> FlexAlignItems.Center
        else -> FlexAlignItems.Stretch
    }

    private fun mapAlignContent(a: LayoutAlignment) = when (a) {
        LayoutAlignment.Start -> FlexAlignContent.Start
        LayoutAlignment.End -> FlexAlignContent.End
        LayoutAlignment.Center -> FlexAlignContent.Center
        LayoutAlignment.SpaceBetween -> FlexAlignContent.SpaceBetween
        LayoutAlignment.SpaceAround -> FlexAlignContent.SpaceAround
        else -> FlexAlignContent.Stretch
    }

    private fun mapHorizontalAlignment(a: LayoutAlignment): Alignment.Horizontal = when (a) {
        LayoutAlignment.End -> Alignment.End
        LayoutAlignment.Center -> Alignment.CenterHorizontally
        else -> Alignment.Start
    }

    private fun mapVerticalAlignment(a: LayoutAlignment): Alignment.Vertical = when (a) {
        LayoutAlignment.End -> Alignment.Bottom
        LayoutAlignment.Center -> Alignment.CenterVertically
        else -> Alignment.Top
    }

    private fun combineAlignment(h: Alignment.Horizontal, v: Alignment.Vertical): Alignment = when {
        h == Alignment.Start && v == Alignment.Top -> Alignment.TopStart
        h == Alignment.CenterHorizontally && v == Alignment.Top -> Alignment.TopCenter
        h == Alignment.End && v == Alignment.Top -> Alignment.TopEnd
        h == Alignment.Start && v == Alignment.CenterVertically -> Alignment.CenterStart
        h == Alignment.CenterHorizontally && v == Alignment.CenterVertically -> Alignment.Center
        h == Alignment.End && v == Alignment.CenterVertically -> Alignment.CenterEnd
        h == Alignment.Start && v == Alignment.Bottom -> Alignment.BottomStart
        h == Alignment.CenterHorizontally && v == Alignment.Bottom -> Alignment.BottomCenter
        else -> Alignment.BottomEnd
    }

    private fun computeError(
        visible: Set<String>,
        expectedRects: JSONObject,
        actualRects: Map<String, List<Double>>,
    ): Pair<Double, String> {
        var maxError = 0.0
        var detail = ""
        for (id in visible) {
            val target = expectedRects.getJSONArray(id).let { r -> List(4, r::getDouble) }
            val got = actualRects[id] ?: return Double.POSITIVE_INFINITY to "$id missing"
            val err = got.zip(target).maxOf { (a, b) -> abs(a - b) }
            if (err > maxError) {
                maxError = err
                detail = "$id exp=$target got=$got"
            }
        }
        return maxError to detail
    }

    private fun renderComposable(
        viewport: JSONArray,
        probes: JSONArray?,
        content: @Composable () -> Unit,
    ): List<Int> {
        return Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val width = viewport.getInt(0)
            val height = viewport.getInt(1)
            val view = ComposeView(activity).apply { setContent { content() } }
            activity.setContentView(view, ViewGroup.LayoutParams(width, height))
            shadowOf(Looper.getMainLooper()).idle()
            view.measure(
                View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
            )
            view.layout(0, 0, width, height)
            shadowOf(Looper.getMainLooper()).idle()
            if (probes == null) emptyList() else {
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                try {
                    bitmap.eraseColor(android.graphics.Color.WHITE)
                    view.draw(Canvas(bitmap))
                    List(probes.length()) { index ->
                        val probe = probes.getJSONArray(index)
                        bitmap.getPixel(probe.getInt(0), probe.getInt(1))
                    }
                } finally {
                    bitmap.recycle()
                }
            }
        }
    }

    private fun hasAnyText(node: ProbeNode): Boolean = node.text != null || node.children.any(::hasAnyText)

    private fun parseNode(value: JSONObject, colors: MutableMap<Int, String>): ProbeNode {
        val id = value.getString("id")
        val argb = (0xff000000 or (colors.size + 1L) * 0x042315).toInt()
        colors[argb] = id
        val s = parseStyle(value.getJSONObject("style"))
        val children = value.optJSONArray("children")
        val intrinsic = value.optJSONArray("intrinsic")
        val text = value.optJSONObject("text")?.let {
            KilnText(
                value = it.getString("value"),
                size = it.getDouble("size").toFloat(),
                lineHeight = it.getDouble("lineHeight").toFloat(),
                weight = it.getInt("weight"),
                letterSpacing = it.optDouble("letterSpacing", 0.0).toFloat(),
                whiteSpace = when (it.optString("whiteSpace")) {
                    "pre-line" -> KilnWhiteSpace.PreLine
                    "nowrap" -> KilnWhiteSpace.Nowrap
                    else -> KilnWhiteSpace.Normal
                },
                align = if (it.optString("align") == "center") TextAlign.Center else TextAlign.Start,
                ellipsis = it.optBoolean("ellipsis"),
                maxLines = it.optInt("maxLines").takeIf { n -> n > 0 },
            )
        }
        return ProbeNode(
            id = id,
            style = s,
            children = children?.let { List(it.length()) { i -> parseNode(it.getJSONObject(i), colors) } }.orEmpty(),
            intrinsic = intrinsic?.let { LayoutIntrinsic(it.getDouble(0), it.getDouble(1)) },
            text = text,
            argb = argb,
        )
    }

    private fun parseStyle(css: JSONObject): LayoutStyle {
        fun value(name: String) = css.optString(name).ifEmpty { null }
        fun number(name: String, default: Double) = value(name)?.toDouble() ?: default
        fun length(name: String) = value(name)?.let(::parseLength)
        fun align(name: String, default: LayoutAlignment) = when (val keyword = value(name)) {
            null -> default
            "auto" -> LayoutAlignment.Auto
            "start", "flex-start" -> LayoutAlignment.Start
            "end", "flex-end" -> LayoutAlignment.End
            "center" -> LayoutAlignment.Center
            "stretch" -> LayoutAlignment.Stretch
            "baseline" -> LayoutAlignment.Baseline
            "space-between" -> LayoutAlignment.SpaceBetween
            "space-around" -> LayoutAlignment.SpaceAround
            "space-evenly" -> LayoutAlignment.SpaceEvenly
            else -> error("Unexpected alignment $keyword")
        }
        val sides = listOf("top", "right", "bottom", "left")
        fun <T> edges(read: (String) -> T): LayoutEdges<T> =
            sides.map(read).let { (top, right, bottom, left) -> LayoutEdges(top, right, bottom, left) }
        return LayoutStyle(
            display = when (value("display")) {
                null, "flex" -> LayoutDisplay.Flex
                "inline-flex" -> LayoutDisplay.InlineFlex
                "block" -> LayoutDisplay.Block
                "inline-block" -> LayoutDisplay.InlineBlock
                "none" -> LayoutDisplay.None
                else -> error("Unexpected display")
            },
            direction = if (value("flex-direction") == "column") FlexDirection.Column else FlexDirection.Row,
            wrap = value("flex-wrap") == "wrap",
            grow = number("flex-grow", 0.0), shrink = number("flex-shrink", 1.0), basis = length("flex-basis"),
            justifyContent = align("justify-content", LayoutAlignment.Start),
            alignItems = align("align-items", LayoutAlignment.Stretch),
            alignSelf = align("align-self", LayoutAlignment.Auto),
            alignContent = align("align-content", LayoutAlignment.Stretch),
            rowGap = length("row-gap")?.dp ?: 0.0, columnGap = length("column-gap")?.dp ?: 0.0,
            width = length("width"), height = length("height"),
            minWidth = length("min-width"), minHeight = length("min-height"),
            maxWidth = length("max-width"), maxHeight = length("max-height"),
            margin = edges { if (css.has("margin-$it")) length("margin-$it") else LayoutLength() },
            padding = edges { length("padding-$it") ?: LayoutLength() },
            border = edges {
                if (value("border-$it-style") in listOf(null, "none", "hidden")) 0.0
                else length("border-$it-width")?.dp ?: 3.0
            },
            boxSizing = if (value("box-sizing") == "content-box") LayoutBoxSizing.ContentBox else LayoutBoxSizing.BorderBox,
            aspectRatio = value("aspect-ratio")?.takeUnless { it == "auto" }?.split("/")?.let {
                it.first().trim().toDouble() / (it.getOrNull(1)?.trim()?.toDouble() ?: 1.0)
            },
            position = when (value("position")) {
                "relative" -> LayoutPosition.Relative
                "absolute" -> LayoutPosition.Absolute
                else -> LayoutPosition.Static
            },
            inset = edges { length(it) },
            overflow = if (value("overflow") == "hidden") LayoutOverflow.Hidden else LayoutOverflow.Visible,
            zIndex = value("z-index")?.takeUnless { it == "auto" }?.toInt(),
            layoutDirection = value("direction")?.let { if (it == "rtl") LayoutDirection.Rtl else LayoutDirection.Ltr },
        )
    }

    private fun parseLength(value: String): LayoutLength? {
        if (value == "auto" || value == "none") return null
        if (value == "0") return LayoutLength()
        val terms = value.removePrefix("calc(").removeSuffix(")").replace(" ", "")
        val matches = Regex("([+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+))(px|%)").findAll(terms).toList()
        return LayoutLength(
            matches.filter { it.groupValues[2] == "px" }.sumOf { it.groupValues[1].toDouble() },
            matches.filter { it.groupValues[2] == "%" }.takeIf { it.isNotEmpty() }
                ?.sumOf { it.groupValues[1].toDouble() },
        )
    }
}
