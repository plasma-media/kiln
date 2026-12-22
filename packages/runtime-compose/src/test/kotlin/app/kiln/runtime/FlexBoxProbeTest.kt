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
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.ui.platform.LocalDensity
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
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * KILN-10 stock-only A/B/C container rule probe (probe code only, zero custom Layout/MeasurePolicy/Modifier.layout):
 *   Rule A: Row / Column when provably equivalent to CSS flex (indefinite main size with no grow, or definite main size
 *           with no shrink and fixed / flex:none / flex:N basis:0 children; single flex:N + max-width -> weight(N, fill=false) + widthIn(max)).
 *   Rule B: FlexBox when shrink, non-zero basis with grow/shrink, wrap, gap+space-*, align-content, or overflow-center can take effect.
 *   Rule C: Box for empty leaves & absolute children; BoxWithConstraints ONLY on containers with definite size.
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

    private sealed interface ParentScope {
        data object None : ParentScope
        data class InRow(val scope: RowScope, val definiteCross: Boolean) : ParentScope
        data class InColumn(val scope: ColumnScope, val definiteCross: Boolean) : ParentScope
        data class InFlexBox(val scope: FlexBoxScope, val wraps: Boolean) : ParentScope
    }

    private enum class PickedContainer { Box, Row, Column, FlexBox }

    private class RuleTrace {
        val picks = linkedMapOf<String, String>()
        var maxFlexBoxDepth = 0
        fun record(id: String, kind: String, flexDepth: Int) {
            picks[id] = kind
            if (flexDepth > maxFlexBoxDepth) maxFlexBoxDepth = flexDepth
        }
    }

    /**
     * Exact static predicate deciding Rule A (Row/Column) vs Rule B (FlexBox) vs Rule C (Box).
     * Returns Pair(PickedContainer, reason).
     */
    private fun pickContainer(
        node: ProbeNode,
        ownDefiniteW: Double?,
        ownDefiniteH: Double?,
        flowChildren: List<ProbeNode>,
    ): Pair<PickedContainer, String> {
        val s = node.style
        if (flowChildren.isEmpty()) return PickedContainer.Box to "empty/abs-only"

        val isRow = s.direction == FlexDirection.Row
        val mainGap = if (isRow) s.columnGap else s.rowGap
        val definiteMain = if (isRow) ownDefiniteW else ownDefiniteH
        val definiteCross = if (isRow) ownDefiniteH else ownDefiniteW

        // 1. Wrapping always needs FlexBox
        if (s.wrap) return PickedContainer.FlexBox to "wrap"

        // 2. Combined gap > 0 with SpaceBetween/SpaceAround/SpaceEvenly -> FlexBox
        val isSpaceJustify = s.justifyContent in setOf(
            LayoutAlignment.SpaceBetween, LayoutAlignment.SpaceAround, LayoutAlignment.SpaceEvenly,
        )
        if (mainGap > 0.0 && isSpaceJustify) return PickedContainer.FlexBox to "gap+space-justify"

        // 3. Auto main margins with gap > 0 -> FlexBox (Spacer would add extra gap)
        val hasMainAutoMargin = flowChildren.any { ch ->
            if (isRow) ch.style.margin.left == null || ch.style.margin.right == null
            else ch.style.margin.top == null || ch.style.margin.bottom == null
        }
        if (hasMainAutoMargin && mainGap > 0.0) return PickedContainer.FlexBox to "auto-margin+gap"

        // 4. Cross-axis stretch on auto-sized child when container cross size is indefinite -> FlexBox
        //    (stock Row/Column fillMaxHeight/fillMaxWidth on indefinite cross expands to parent max instead of sibling max)
        val hasIndefiniteStretch = definiteCross == null && flowChildren.any { ch ->
            val align = if (ch.style.alignSelf == LayoutAlignment.Auto) s.alignItems else ch.style.alignSelf
            val crossAuto = if (isRow) ch.style.height == null else ch.style.width == null
            align == LayoutAlignment.Stretch && crossAuto && ch.style.aspectRatio == null
        }
        if (hasIndefiniteStretch) return PickedContainer.FlexBox to "indefinite-cross-stretch"

        // 5. Non-text baseline alignment -> FlexBox (Compose Row.alignByBaseline only works on FirstBaseline providers)
        val hasBaseline = s.alignItems == LayoutAlignment.Baseline || flowChildren.any { it.style.alignSelf == LayoutAlignment.Baseline }
        if (hasBaseline && flowChildren.any { it.text == null }) {
            return PickedContainer.FlexBox to "non-text-baseline"
        }

        // 6. Indefinite main axis: nothing can shrink; if no child grows -> Rule A!
        if (definiteMain == null) {
            val anyGrow = flowChildren.any { it.style.grow > 0.0 }
            if (!anyGrow) {
                return (if (isRow) PickedContainer.Row else PickedContainer.Column) to "A:indefinite-main-no-grow"
            }
            return PickedContainer.FlexBox to "indefinite-main+grow"
        }

        // 7. Definite main axis: analyze grow / shrink / basis / overflow statically
        val growing = flowChildren.filter { it.style.grow > 0.0 }
        val totalGrow = growing.sumOf { it.style.grow }

        // 7a. Any grow with sum(grow) < 1.0 -> FlexBox (stock Row weight divides by sum, taking 100% of free space instead of sum*free)
        if (growing.isNotEmpty() && totalGrow < 1.0 - 1e-6) {
            return PickedContainer.FlexBox to "grow-sum<1"
        }

        // 7b. Growing children must have basis == 0 (0px or 0%) to map to stock weight(N)
        for (g in growing) {
            val b = g.style.basis
            val isZeroBasis = b != null && b.dp == 0.0 && (b.percent == null || b.percent == 0.0)
            if (!isZeroBasis) return PickedContainer.FlexBox to "grow+nonzero-basis"
        }

        // 7c. Min/max on growing children: allow SINGLE growing child with max-main (and no min-main) via weight(N, fill=false) + widthIn(max)
        val growingWithMinMax = growing.filter { g ->
            if (isRow) g.style.minWidth != null && g.style.minWidth.dp > 0.0 || g.style.maxWidth != null
            else g.style.minHeight != null && g.style.minHeight.dp > 0.0 || g.style.maxHeight != null
        }
        if (growingWithMinMax.isNotEmpty()) {
            val singleFlexMax = growing.size == 1 && growingWithMinMax.size == 1 && growingWithMinMax[0].let { g ->
                if (isRow) (g.style.minWidth == null || g.style.minWidth.dp == 0.0) && g.style.maxWidth != null
                else (g.style.minHeight == null || g.style.minHeight.dp == 0.0) && g.style.maxHeight != null
            }
            if (!singleFlexMax) return PickedContainer.FlexBox to "multi-grow+min/max"
        }

        // 7d. Check whether any non-growing child can shrink or overflow definiteMain
        var knownMainSum = mainGap * max(0, flowChildren.size - 1)
        var allFixedKnown = true
        for (ch in flowChildren) {
            if (ch in growing) continue
            val cs = ch.style
            val mainLen = cs.basis ?: if (isRow) cs.width else cs.height
            val resolved = mainLen?.resolve(definiteMain)
            val marginMain = if (isRow) (cs.margin.left?.resolve(ownDefiniteW) ?: 0.0) + (cs.margin.right?.resolve(ownDefiniteW) ?: 0.0)
            else (cs.margin.top?.resolve(ownDefiniteW) ?: 0.0) + (cs.margin.bottom?.resolve(ownDefiniteW) ?: 0.0)
            val padBorderMain = if (cs.boxSizing == LayoutBoxSizing.ContentBox) {
                if (isRow) (cs.padding.left.resolve(ownDefiniteW) ?: 0.0) + (cs.padding.right.resolve(ownDefiniteW) ?: 0.0) + cs.border.left + cs.border.right
                else (cs.padding.top.resolve(ownDefiniteW) ?: 0.0) + (cs.padding.bottom.resolve(ownDefiniteW) ?: 0.0) + cs.border.top + cs.border.bottom
            } else 0.0
            if (resolved != null) {
                knownMainSum += resolved + padBorderMain + marginMain
            } else {
                // Unknown intrinsic main size: if shrink > 0, it might shrink; unless all non-growing have shrink == 0
                allFixedKnown = false
                if (cs.shrink > 0.0) return PickedContainer.FlexBox to "unknown-size+shrink>0"
            }
        }
        // If known children overflow definiteMain -> ALWAYS FlexBox (even when shrink == 0):
        // stock Row/Column clamps overflowing children's maxWidth/maxHeight to remainingSpace,
        // whereas CSS flex (and FlexBox) measures them at full size and clips via overflow:hidden (#40).
        if (allFixedKnown && knownMainSum > definiteMain + 1e-6) {
            val why = when {
                flowChildren.any { it !in growing && it.style.shrink > 0.0 } -> "overflow+shrink"
                s.justifyContent == LayoutAlignment.Center || s.justifyContent == LayoutAlignment.End -> "overflow+center/end"
                else -> "overflow+no-clamp"
            }
            return PickedContainer.FlexBox to why
        }
        // Also if not allFixedKnown and justify is Center/End -> conservative FlexBox
        if (!allFixedKnown && (s.justifyContent == LayoutAlignment.Center || s.justifyContent == LayoutAlignment.End)) {
            return PickedContainer.FlexBox to "unknown-overflow+center/end"
        }

        // Check cross-axis max-height/max-width with stretch -> Row/Column outer+inner clamp handles it, same as FlexBox
        val reason = when {
            growingWithMinMax.isNotEmpty() -> "A:single-flex-max(weight,fill=false)"
            growing.isNotEmpty() -> "A:fixed+flex-zero-basis"
            allFixedKnown -> "A:all-fixed-no-overflow"
            else -> "A:flex-none-no-shrink"
        }
        return (if (isRow) PickedContainer.Row else PickedContainer.Column) to reason
    }

    // =========================================================================
    // 1. All 59 Chromium layout golden cases + A-vs-B equivalence audit
    // =========================================================================
    @Test
    fun probe59CasesRuleABC() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val golden = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        var total = 0
        var pass1 = 0
        var pass4 = 0
        var pickedARootCount = 0
        var anyRuleADiffFromB = 0

        println("=== STOCK-ONLY RULE A/B/C PROBE (59 LAYOUT CASES) ===")
        println("IDX | NAME | RULE_ABC_DP | PROBES | STATUS | MAX_FB_DEPTH | PICKS | A_VS_B_DIFF | DETAIL")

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

            // Run with Rule A/B/C
            val rectsABC = linkedMapOf<String, List<Double>>()
            val trace = RuleTrace()
            val obsABC = renderComposable(viewport, probes) {
                RenderRootRuleABC(root, viewport, rectsABC, trace, forceFlexBox = false)
            }
            val hitsABC = if (probes == null) emptyList() else obsABC.map(colors::get)
            val (errABC, detailABC) = computeError(visible, expectedRects, rectsABC)
            val probesOk = probes == null || hitsABC == expectedHits
            if (errABC <= 1.0 && probesOk) pass1++
            if (errABC <= 4.0 && probesOk) pass4++

            // Also run with Rule B forced (pure FlexBox) to detect ANY case where A and B produce different rectangles!
            val usedA = trace.picks.values.any { it.startsWith("Row(") || it.startsWith("Column(") }
            if (usedA) pickedARootCount++
            var abDiffStr = "-"
            if (usedA) {
                val rectsB = linkedMapOf<String, List<Double>>()
                val traceB = RuleTrace()
                renderComposable(viewport, null) {
                    RenderRootRuleABC(root, viewport, rectsB, traceB, forceFlexBox = true)
                }
                var maxAB = 0.0
                for (id in visible) {
                    val a = rectsABC[id] ?: continue
                    val b = rectsB[id] ?: continue
                    maxAB = max(maxAB, a.zip(b).maxOf { (x, y) -> abs(x - y) })
                }
                if (maxAB > 1.0) {
                    anyRuleADiffFromB++
                    abDiffStr = String.format("Δ=%.2f", maxAB)
                } else {
                    abDiffStr = "0.00"
                }
            }

            val status = when {
                errABC <= 1.0 && probesOk -> "PASS_1DP"
                errABC <= 4.0 && probesOk -> "PASS_4DP"
                errABC <= 4.0 && !probesOk -> "FAIL_PROBES"
                else -> "FAIL_RECT"
            }
            val probeStr = if (probes == null) "-" else if (probesOk) "OK" else "FAIL(exp=$expectedHits,got=$hitsABC)"
            val picksSummary = trace.picks.entries.joinToString("; ") { "${it.key}=${it.value}" }
            println("${index + 1} | $name | ${String.format("%.2f", errABC)} | $probeStr | $status | ${trace.maxFlexBoxDepth} | $picksSummary | $abDiffStr | ${if (status.startsWith("PASS")) "" else detailABC}")
        }
        println("=== RULE A/B/C SUMMARY: total=$total pass<=1dp=$pass1 pass<=4dp=$pass4 casesUsingRuleA=$pickedARootCount ruleADiffFromB(>1dp)=$anyRuleADiffFromB ===")
    }

    // =========================================================================
    // 2. Six real screen cases under Rule A/B/C vs Chromium 145
    // =========================================================================
    @Test
    fun probe6RealScreenCasesRuleABC() {
        val realPath = System.getProperty("kiln.probe.realScreenGolden")
            ?: "/home/alternativ/.config/orca/agy-sessions/cb1e2b6f1056a4fc393a6a1aed710500/brain/f2bd4a61-2a2a-4e24-b1b3-4b90e13e2526/scratch/real-screen.golden.json"
        val doc = JSONObject(File(realPath).readText())
        val fixtures = doc.getJSONArray("fixtures")
        val goldenCases = doc.getJSONObject("cases")

        println("=== REAL SCREEN CASES (RULE A/B/C) vs Chromium ${doc.getString("chromium")} ===")
        println("CASE | ERR_DP | STATUS | MAX_FB_DEPTH | PICKS | DETAIL")

        var pass4 = 0
        for (i in 0 until fixtures.length()) {
            val c = fixtures.getJSONObject(i)
            val name = c.getString("name")
            val viewport = c.getJSONArray("viewport")
            val colors = linkedMapOf<Int, String>()
            val root = parseNode(c.getJSONObject("root"), colors)
            val expectedRects = goldenCases.getJSONObject(name).getJSONObject("rects")
            val visible = expectedRects.keys().asSequence().toSet()

            val rects = linkedMapOf<String, List<Double>>()
            val trace = RuleTrace()
            renderComposable(viewport, null) {
                val ff = rememberKilnFontFamily()
                CompositionLocalProvider(LocalKilnFontFamily provides ff) {
                    RenderRootRuleABC(root, viewport, rects, trace, forceFlexBox = false)
                }
            }
            val (err, detail) = computeError(visible, expectedRects, rects)
            val ok = err <= 4.0
            if (ok) pass4++
            val picksSummary = trace.picks.entries.joinToString("; ") { "${it.key}=${it.value}" }
            println("$name | ${String.format("%.2f", err)} | ${if (ok) "PASS_4DP" else "FAIL_RECT"} | ${trace.maxFlexBoxDepth} | $picksSummary | ${if (ok) "" else detail}")
        }
        println("=== REAL SCREEN SUMMARY: $pass4 / ${fixtures.length()} PASS <= 4 dp ===")
    }

    // =========================================================================
    // 3. Performance + measure & intrinsic call counts: Rule A/B/C vs Row/Column vs pure FlexBox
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
    fun probePerformanceRuleABC() {
        println("=== PERF & CALL COUNTS (RULE A/B/C vs Plain Row/Column vs All-FlexBox, JVM Robolectric, ${Runtime.getRuntime().availableProcessors()} cores, ${System.getProperty("os.arch")}) ===")
        println("SCENARIO | ENGINE | MAX_FB_DEPTH | LEAF_MEASURES | INTRINSICS (minW/maxW/minH/maxH) | MEDIAN_US | MEAN_US")

        fun bench(name: String, engine: String, fbDepth: Int, width: Int, height: Int, content: @Composable (CallCounters) -> Unit) {
            val counters = CallCounters()
            Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
                val activity = controller.setup().get()
                val view = ComposeView(activity).apply { setContent { content(counters) } }
                activity.setContentView(view, ViewGroup.LayoutParams(width, height))
                shadowOf(Looper.getMainLooper()).idle()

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
                println("$name | $engine | $fbDepth | $mCount | $iTot ($iMinW/$iMaxW/$iMinH/$iMaxH) | ${String.format("%.1f", medianUs)} | ${String.format("%.1f", meanUs)}")
            }
        }

        // Global JIT warmup so first measured scenario isn't skewed by cold Compose/Robolectric classes
        bench("_warmup", "warmup", 0, 200, 100) { c ->
            Column { Row { CountingLeaf(40, 20, c) } }
        }

        // TV Home PosterCard: Rule A/B/C picks Box (abs-only -> 0 FlexBox!)
        val posterCardContent: @Composable (CallCounters) -> Unit = { c ->
            Box(Modifier.size(150.dp, 225.dp)) {
                CountingLeaf(150, 225, c, Modifier.matchParentSize())
                CountingLeaf(150, 225, c, Modifier.matchParentSize())
                CountingLeaf(150, 124, c, Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(124.dp))
                CountingLeaf(134, 36, c, Modifier.align(Alignment.BottomCenter).padding(8.dp))
            }
        }
        bench("tv-poster-card", "Plain Box", 0, 150, 225, posterCardContent)
        bench("tv-poster-card", "Rule A/B/C (Box)", 0, 150, 225, posterCardContent)

        // TV Home Row: Rule A/B/C picks Column + Row + Box (0 FlexBox!)
        val homeRowContent: @Composable (CallCounters) -> Unit = { c ->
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
        val homeRowAllFlexBox: @Composable (CallCounters) -> Unit = { c ->
            FlexBox(Modifier.fillMaxWidth(), config = FlexBoxConfig { direction(ComposeFlexDirection.Column); rowGap(12.dp) }) {
                CountingLeaf(200, 24, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                FlexBox(Modifier.flex { alignSelf(FlexAlignSelf.Start) }, config = FlexBoxConfig { direction(ComposeFlexDirection.Row); columnGap(16.dp) }) {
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
        bench("tv-home-row", "Plain Row+Column", 0, 960, 300, homeRowContent)
        bench("tv-home-row", "Rule A/B/C (Column+Row+Box)", 0, 960, 300, homeRowContent)
        bench("tv-home-row", "All-FlexBox (depth 2)", 2, 960, 300, homeRowAllFlexBox)

        // TV Home Hero: Rule A/B/C picks Column + Row (0 FlexBox!)
        val homeHeroContent: @Composable (CallCounters) -> Unit = { c ->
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
        val homeHeroAllFlexBox: @Composable (CallCounters) -> Unit = { c ->
            FlexBox(Modifier.size(800.dp, 300.dp), config = FlexBoxConfig { direction(ComposeFlexDirection.Column); rowGap(12.dp) }) {
                CountingLeaf(480, 44, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                FlexBox(Modifier.flex { alignSelf(FlexAlignSelf.Start) }, config = FlexBoxConfig { direction(ComposeFlexDirection.Row); columnGap(8.dp) }) {
                    CountingLeaf(60, 20, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                    CountingLeaf(80, 20, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                    CountingLeaf(50, 20, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                }
                CountingLeaf(520, 44, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                FlexBox(Modifier.flex { alignSelf(FlexAlignSelf.Start) }, config = FlexBoxConfig { direction(ComposeFlexDirection.Row); columnGap(12.dp) }) {
                    CountingLeaf(112, 44, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                    CountingLeaf(120, 44, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                }
            }
        }
        bench("tv-home-hero", "Plain Row+Column", 0, 800, 300, homeHeroContent)
        bench("tv-home-hero", "Rule A/B/C (Column+Row)", 0, 800, 300, homeHeroContent)
        bench("tv-home-hero", "All-FlexBox (depth 2)", 2, 800, 300, homeHeroAllFlexBox)

        // phone-360 grid: Rule A/B/C picks Column (root) + FlexBox(wrap) (rail) -> max FlexBox depth = 1!
        bench("phone-360-grid", "Rule A/B/C (Col+FlexBox[wrap])", 1, 360, 720) { c ->
            BoxWithConstraints(Modifier.fillMaxWidth().padding(16.dp)) {
                val cardW = (maxWidth - 12.dp) / 2f
                val cardH = cardW * 1.5f
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CountingLeaf(328, 36, c, Modifier.fillMaxWidth().height(36.dp))
                    FlexBox(
                        Modifier.fillMaxWidth(),
                        config = FlexBoxConfig {
                            direction(ComposeFlexDirection.Row)
                            wrap(FlexWrap.Wrap)
                            gap(12.dp)
                        },
                    ) {
                        repeat(3) {
                            CountingLeaf(
                                cardW.value.roundToInt(),
                                cardH.value.roundToInt(),
                                c,
                                Modifier.flex { basis(cardW); shrink(0f); alignSelf(FlexAlignSelf.Start) }.height(cardH),
                            )
                        }
                    }
                }
            }
        }

        // Nesting depths 1, 3, 5: Rule A/B/C picks Row/Column at every auto-sized level -> 0 FlexBox, 0 intrinsics!
        for (depth in listOf(1, 3, 5)) {
            @Composable
            fun NestedStock(d: Int, c: CallCounters) {
                if (d == 0) CountingLeaf(40, 20, c)
                else if (d % 2 == 1) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { NestedStock(d - 1, c); NestedStock(d - 1, c) }
                else Column(verticalArrangement = Arrangement.spacedBy(4.dp)) { NestedStock(d - 1, c); NestedStock(d - 1, c) }
            }
            @Composable
            fun FlexBoxScope.NestedFlexBox(d: Int, c: CallCounters) {
                if (d == 0) CountingLeaf(40, 20, c, Modifier.flex { alignSelf(FlexAlignSelf.Start) })
                else FlexBox(
                    Modifier.flex { alignSelf(FlexAlignSelf.Start) },
                    config = FlexBoxConfig {
                        direction(if (d % 2 == 1) ComposeFlexDirection.Row else ComposeFlexDirection.Column)
                        if (d % 2 == 1) columnGap(4.dp) else rowGap(4.dp)
                    },
                ) {
                    NestedFlexBox(d - 1, c); NestedFlexBox(d - 1, c)
                }
            }
            bench("nest-depth-$depth-auto", "Plain Row/Column", 0, 960, 720) { c -> NestedStock(depth, c) }
            bench("nest-depth-$depth-auto", "Rule A/B/C (Row/Column)", 0, 960, 720) { c -> NestedStock(depth, c) }
            bench("nest-depth-$depth-auto", "All-FlexBox (depth $depth)", depth, 960, 720) { c ->
                FlexBox(config = FlexBoxConfig { direction(if (depth % 2 == 1) ComposeFlexDirection.Row else ComposeFlexDirection.Column) }) {
                    NestedFlexBox(depth - 1, c); NestedFlexBox(depth - 1, c)
                }
            }
        }
    }

    // =========================================================================
    // Rule A/B/C Renderer (pure stock Compose APIs only)
    // =========================================================================
    @Composable
    private fun RenderRootRuleABC(
        root: ProbeNode,
        viewport: JSONArray,
        rects: MutableMap<String, List<Double>>,
        trace: RuleTrace,
        forceFlexBox: Boolean,
    ) {
        val vpW = viewport.getInt(0).dp
        val vpH = viewport.getInt(1).dp
        Box(Modifier.width(vpW).height(vpH), contentAlignment = Alignment.TopStart) {
            val rootAutoInline = root.style.margin.left == null && root.style.margin.right == null
            if (rootAutoInline) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                    RenderNodeRuleABC(
                        node = root,
                        parentIsRow = true,
                        parentAlignItems = LayoutAlignment.Start,
                        parentBasisW = viewport.getDouble(0),
                        parentBasisH = viewport.getDouble(1),
                        parentScope = ParentScope.None,
                        isRoot = true,
                        rects = rects,
                        trace = trace,
                        flexDepth = 0,
                        forceFlexBox = forceFlexBox,
                    )
                }
            } else {
                RenderNodeRuleABC(
                    node = root,
                    parentIsRow = true,
                    parentAlignItems = LayoutAlignment.Start,
                    parentBasisW = viewport.getDouble(0),
                    parentBasisH = viewport.getDouble(1),
                    parentScope = ParentScope.None,
                    isRoot = true,
                    rects = rects,
                    trace = trace,
                    flexDepth = 0,
                    forceFlexBox = forceFlexBox,
                )
            }
        }
    }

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
    private fun RenderNodeRuleABC(
        node: ProbeNode,
        parentIsRow: Boolean,
        parentAlignItems: LayoutAlignment = LayoutAlignment.Stretch,
        parentBasisW: Double?,
        parentBasisH: Double?,
        parentScope: ParentScope,
        isRoot: Boolean = false,
        absStretchW: Boolean = false,
        absStretchH: Boolean = false,
        singleFlexMax: Boolean = false,
        rects: MutableMap<String, List<Double>>,
        trace: RuleTrace,
        flexDepth: Int,
        forceFlexBox: Boolean,
    ) {
        val s = node.style
        if (s.display == LayoutDisplay.None) return

        // Resolve padding & border (% padding ALWAYS uses containing block WIDTH)
        val pTopDp = (s.padding.top.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val pRightDp = (s.padding.right.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val pBottomDp = (s.padding.bottom.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val pLeftDp = (s.padding.left.resolve(parentBasisW) ?: 0.0).coerceAtLeast(0.0)
        val edgeH = pLeftDp + pRightDp + s.border.left + s.border.right
        val edgeV = pTopDp + pBottomDp + s.border.top + s.border.bottom

        fun resolveOuter(len: LayoutLength?, basis: Double?, horiz: Boolean): Double? {
            val raw = len?.resolve(basis) ?: return null
            val extra = if (horiz) edgeH else edgeV
            return if (s.boxSizing == LayoutBoxSizing.ContentBox) max(0.0, raw) + extra else max(raw, extra)
        }

        val rawMinW = resolveOuter(s.minWidth, parentBasisW, true)
        val rawMaxW = resolveOuter(s.maxWidth, parentBasisW, true)
        val effMinW = rawMinW?.let { max(it, edgeH) }
        val effMaxW = rawMaxW?.let { max(it, effMinW ?: edgeH) }

        val rawMinH = resolveOuter(s.minHeight, parentBasisH, false)
        val rawMaxH = resolveOuter(s.maxHeight, parentBasisH, false)
        val effMinH = rawMinH?.let { max(it, edgeV) }
        val effMaxH = rawMaxH?.let { max(it, effMinH ?: edgeV) }

        var resolvedW = resolveOuter(s.width, parentBasisW, true)?.coerceIn(effMinW ?: edgeH, effMaxW ?: Double.POSITIVE_INFINITY)
        var resolvedH = resolveOuter(s.height, parentBasisH, false)?.coerceIn(effMinH ?: edgeV, effMaxH ?: Double.POSITIVE_INFINITY)

        // General lowering for wrapping FlexBox with %/calc main size (e.g. calc(50% - 6px) on odd widths like phone-411):
        // Compose Dp.roundToPx() rounds .5 px UP, causing N * ceil(W/N) > W and spurious line wrap.
        // Flooring %/calc main size to whole physical pixels preserves the intended column count within <= 0.5 dp.
        val density = LocalDensity.current.density.toDouble()
        val inWrappingFlexBox = parentScope is ParentScope.InFlexBox && parentScope.wraps
        if (inWrappingFlexBox) {
            if (parentIsRow && s.width?.percent != null && resolvedW != null) {
                resolvedW = floor(resolvedW * density) / density
            } else if (!parentIsRow && s.height?.percent != null && resolvedH != null) {
                resolvedH = floor(resolvedH * density) / density
            }
        }

        if (s.aspectRatio != null) {
            if (resolvedW != null && resolvedH == null) {
                val innerW = if (s.boxSizing == LayoutBoxSizing.BorderBox) resolvedW else max(0.0, resolvedW - edgeH)
                val rawH = innerW / s.aspectRatio
                val h = if (s.boxSizing == LayoutBoxSizing.BorderBox) max(rawH, edgeV) else max(0.0, rawH) + edgeV
                resolvedH = h.coerceIn(effMinH ?: edgeV, effMaxH ?: Double.POSITIVE_INFINITY)
            } else if (resolvedH != null && resolvedW == null) {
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

        val crossAutoBefore = if (parentIsRow) s.margin.top == null else s.margin.left == null
        val crossAutoAfter = if (parentIsRow) s.margin.bottom == null else s.margin.right == null
        val effectiveAlign = if (s.alignSelf == LayoutAlignment.Auto) parentAlignItems else s.alignSelf

        val basisParent = if (parentIsRow) parentBasisW else parentBasisH
        val resolvedBasis: Double? = s.basis?.resolve(basisParent)?.let { raw ->
            val extra = if (s.boxSizing == LayoutBoxSizing.ContentBox) (if (parentIsRow) edgeH else edgeV) else 0.0
            val b = max(0.0, raw) + extra
            val mn = if (parentIsRow) effMinW else effMinH
            val mx = if (parentIsRow) effMaxW else effMaxH
            val clamped = b.coerceIn(mn ?: 0.0, mx ?: Double.POSITIVE_INFINITY)
            if (inWrappingFlexBox && s.basis.percent != null) floor(clamped * density) / density else clamped
        }
        val effectiveMainDp: Double? = when {
            s.basis != null -> resolvedBasis
            parentIsRow -> resolvedW
            else -> resolvedH
        }
        val effectiveCrossDp: Double? = if (parentIsRow) resolvedH else resolvedW

        // Outer modifier according to parent scope (Row / Column / FlexBox / None)
        var outerMod: Modifier = Modifier
        var needsInnerClampBox = false
        var mainHandledByParent = false
        var crossStretchViaModifier = false

        when (parentScope) {
            is ParentScope.InFlexBox -> {
                val hasMaxMain = if (parentIsRow) effMaxW != null else effMaxH != null
                val hasMaxCross = if (parentIsRow) effMaxH != null else effMaxW != null
                needsInnerClampBox = (hasMaxMain && (s.grow > 0.0 || s.shrink > 0.0)) ||
                    (hasMaxCross && effectiveAlign == LayoutAlignment.Stretch && effectiveCrossDp == null)
                mainHandledByParent = !needsInnerClampBox && (effectiveMainDp != null || s.basis != null)
                outerMod = with(parentScope.scope) {
                    outerMod.flex {
                        grow(s.grow.toFloat())
                        shrink(s.shrink.toFloat())
                        if (effectiveMainDp != null) basis((effectiveMainDp + mainMarginDp).dp)
                        else basis(FlexBasis.Auto)
                        alignSelf(
                            when {
                                crossAutoBefore && crossAutoAfter -> FlexAlignSelf.Center
                                crossAutoBefore -> FlexAlignSelf.End
                                crossAutoAfter -> FlexAlignSelf.Start
                                effectiveAlign == LayoutAlignment.Stretch && effectiveCrossDp != null -> FlexAlignSelf.Start
                                effectiveAlign == LayoutAlignment.Start -> FlexAlignSelf.Start
                                effectiveAlign == LayoutAlignment.End -> FlexAlignSelf.End
                                effectiveAlign == LayoutAlignment.Center -> FlexAlignSelf.Center
                                effectiveAlign == LayoutAlignment.Stretch -> FlexAlignSelf.Stretch
                                effectiveAlign == LayoutAlignment.Baseline -> FlexAlignSelf.Baseline
                                else -> FlexAlignSelf.Start
                            },
                        )
                    }
                }
            }
            is ParentScope.InRow -> {
                if (s.grow > 0.0) {
                    mainHandledByParent = true
                    outerMod = with(parentScope.scope) {
                        if (singleFlexMax && effMaxW != null) {
                            outerMod.weight(s.grow.toFloat(), fill = false).widthIn(max = effMaxW.dp)
                        } else {
                            outerMod.weight(s.grow.toFloat(), fill = true)
                        }
                    }
                }
                outerMod = with(parentScope.scope) {
                    when {
                        crossAutoBefore && crossAutoAfter -> outerMod.align(Alignment.CenterVertically)
                        crossAutoBefore -> outerMod.align(Alignment.Bottom)
                        crossAutoAfter -> outerMod.align(Alignment.Top)
                        effectiveAlign == LayoutAlignment.Baseline -> outerMod.alignByBaseline()
                        effectiveAlign == LayoutAlignment.Center -> outerMod.align(Alignment.CenterVertically)
                        effectiveAlign == LayoutAlignment.End -> outerMod.align(Alignment.Bottom)
                        effectiveAlign == LayoutAlignment.Stretch && effectiveCrossDp == null && parentScope.definiteCross -> {
                            crossStretchViaModifier = true
                            outerMod.align(Alignment.Top)
                        }
                        else -> outerMod.align(Alignment.Top)
                    }
                }
            }
            is ParentScope.InColumn -> {
                if (s.grow > 0.0) {
                    mainHandledByParent = true
                    outerMod = with(parentScope.scope) {
                        if (singleFlexMax && effMaxH != null) {
                            outerMod.weight(s.grow.toFloat(), fill = false).heightIn(max = effMaxH.dp)
                        } else {
                            outerMod.weight(s.grow.toFloat(), fill = true)
                        }
                    }
                }
                outerMod = with(parentScope.scope) {
                    when {
                        crossAutoBefore && crossAutoAfter -> outerMod.align(Alignment.CenterHorizontally)
                        crossAutoBefore -> outerMod.align(Alignment.End)
                        crossAutoAfter -> outerMod.align(Alignment.Start)
                        effectiveAlign == LayoutAlignment.Center -> outerMod.align(Alignment.CenterHorizontally)
                        effectiveAlign == LayoutAlignment.End -> outerMod.align(Alignment.End)
                        effectiveAlign == LayoutAlignment.Stretch && effectiveCrossDp == null && parentScope.definiteCross -> {
                            crossStretchViaModifier = true
                            outerMod.align(Alignment.Start)
                        }
                        else -> outerMod.align(Alignment.Start)
                    }
                }
            }
            ParentScope.None -> Unit
        }

        if (s.zIndex != null) outerMod = outerMod.zIndex(s.zIndex.toFloat())
        if (s.position == LayoutPosition.Relative) {
            val dx = (s.inset.left?.resolve(parentBasisW) ?: s.inset.right?.resolve(parentBasisW)?.unaryMinus() ?: 0.0).dp
            val dy = (s.inset.top?.resolve(parentBasisH) ?: s.inset.bottom?.resolve(parentBasisH)?.unaryMinus() ?: 0.0).dp
            if (dx != 0.dp || dy != 0.dp) outerMod = outerMod.offset(dx, dy)
        }
        if (mLeftDp > 0.0 || mTopDp > 0.0 || mRightDp > 0.0 || mBottomDp > 0.0) {
            outerMod = outerMod.absolutePadding(left = mLeftDp.dp, top = mTopDp.dp, right = mRightDp.dp, bottom = mBottomDp.dp)
        }

        val renderBorderBox: @Composable (Modifier) -> Unit = { startMod ->
            var boxMod: Modifier = startMod
            val hasMaxMain = if (parentIsRow) effMaxW != null else effMaxH != null
            val hasMaxCross = if (parentIsRow) effMaxH != null else effMaxW != null

            if (needsInnerClampBox) {
                if (hasMaxMain && parentIsRow) boxMod = boxMod.widthIn(min = effMinW?.dp ?: Dp.Unspecified, max = effMaxW?.dp ?: Dp.Unspecified).fillMaxWidth()
                if (hasMaxMain && !parentIsRow) boxMod = boxMod.heightIn(min = effMinH?.dp ?: Dp.Unspecified, max = effMaxH?.dp ?: Dp.Unspecified).fillMaxHeight()
                if (hasMaxCross && parentIsRow && effectiveCrossDp == null) boxMod = boxMod.heightIn(min = effMinH?.dp ?: Dp.Unspecified, max = effMaxH?.dp ?: Dp.Unspecified).fillMaxHeight()
                if (hasMaxCross && !parentIsRow && effectiveCrossDp == null) boxMod = boxMod.widthIn(min = effMinW?.dp ?: Dp.Unspecified, max = effMaxW?.dp ?: Dp.Unspecified).fillMaxWidth()
            }

            if (!(mainHandledByParent && parentIsRow) && !(needsInnerClampBox && parentIsRow && hasMaxMain)) {
                val wForMain = if (parentIsRow && s.basis != null) resolvedBasis else resolvedW
                when {
                    wForMain != null -> boxMod = boxMod.width(wForMain.dp)
                    absStretchW -> boxMod = boxMod.fillMaxWidth()
                    crossStretchViaModifier && !parentIsRow -> boxMod = boxMod.widthIn(min = effMinW?.dp ?: Dp.Unspecified, max = effMaxW?.dp ?: Dp.Unspecified).fillMaxWidth()
                    isRoot && s.width == null && s.display != LayoutDisplay.InlineFlex && s.display != LayoutDisplay.InlineBlock -> boxMod = boxMod.fillMaxWidth()
                }
            }
            if (!(mainHandledByParent && !parentIsRow) && !(needsInnerClampBox && !parentIsRow && hasMaxMain)) {
                val hForMain = if (!parentIsRow && s.basis != null) resolvedBasis else resolvedH
                when {
                    hForMain != null -> boxMod = boxMod.height(hForMain.dp)
                    absStretchH -> boxMod = boxMod.fillMaxHeight()
                    crossStretchViaModifier && parentIsRow -> boxMod = boxMod.heightIn(min = effMinH?.dp ?: Dp.Unspecified, max = effMaxH?.dp ?: Dp.Unspecified).fillMaxHeight()
                }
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

            val stretchedWFromParent = if (parentScope != ParentScope.None && !parentIsRow && effectiveAlign == LayoutAlignment.Stretch && resolvedW == null && parentBasisW != null) {
                max(0.0, parentBasisW - mLeftDp - mRightDp)
            } else null
            val stretchedHFromParent = if (parentScope != ParentScope.None && parentIsRow && effectiveAlign == LayoutAlignment.Stretch && resolvedH == null && parentBasisH != null) {
                max(0.0, parentBasisH - mTopDp - mBottomDp)
            } else null
            val ownDefiniteW = (resolvedW ?: stretchedWFromParent ?: if (isRoot && s.width == null && s.display != LayoutDisplay.InlineFlex && s.display != LayoutDisplay.InlineBlock) parentBasisW else null)?.let { max(0.0, it - edgeH) }
            val ownDefiniteH = (resolvedH ?: stretchedHFromParent)?.let { max(0.0, it - edgeV) }

            val renderFlow: @Composable (Double?, Double?, Modifier) -> Unit = { childBasisW, childBasisH, innerMod ->
                when {
                    node.text != null -> {
                        trace.record(node.id, "BasicText", flexDepth)
                        RenderProbeText(node.text, innerMod)
                    }
                    node.intrinsic != null && node.children.isEmpty() -> {
                        trace.record(node.id, "Leaf", flexDepth)
                        RenderIntrinsicLeaf(node.intrinsic, innerMod)
                    }
                    else -> {
                        val (rawPick, reason) = pickContainer(node, childBasisW, childBasisH, flowChildren)
                        val pick = if (forceFlexBox && rawPick in setOf(PickedContainer.Row, PickedContainer.Column)) PickedContainer.FlexBox else rawPick
                        val hasMainAuto = flowChildren.any { ch ->
                            if (thisIsRow) ch.style.margin.left == null || ch.style.margin.right == null
                            else ch.style.margin.top == null || ch.style.margin.bottom == null
                        }
                        val growing = flowChildren.filter { it.style.grow > 0.0 }
                        val singleFlexMaxFlag = growing.size == 1 && growing[0].let { g ->
                            if (thisIsRow) g.style.maxWidth != null else g.style.maxHeight != null
                        }

                        when (pick) {
                            PickedContainer.Box -> {
                                trace.record(node.id, "Box($reason)", flexDepth)
                                Box(modifier = innerMod)
                            }
                            PickedContainer.Row -> {
                                trace.record(node.id, "Row($reason)", flexDepth)
                                val arr = mapRowArrangement(if (hasMainAuto) LayoutAlignment.Start else s.justifyContent, s.columnGap)
                                Row(modifier = innerMod, horizontalArrangement = arr) {
                                    for (ch in flowChildren) {
                                        if (ch.style.margin.left == null) Spacer(Modifier.weight(1f))
                                        RenderNodeRuleABC(
                                            node = ch,
                                            parentIsRow = true,
                                            parentAlignItems = s.alignItems,
                                            parentBasisW = childBasisW,
                                            parentBasisH = childBasisH,
                                            parentScope = ParentScope.InRow(this, definiteCross = childBasisH != null),
                                            singleFlexMax = singleFlexMaxFlag && ch.style.grow > 0.0,
                                            rects = rects,
                                            trace = trace,
                                            flexDepth = flexDepth,
                                            forceFlexBox = forceFlexBox,
                                        )
                                        if (ch.style.margin.right == null) Spacer(Modifier.weight(1f))
                                    }
                                }
                            }
                            PickedContainer.Column -> {
                                trace.record(node.id, "Column($reason)", flexDepth)
                                val arr = mapColumnArrangement(if (hasMainAuto) LayoutAlignment.Start else s.justifyContent, s.rowGap)
                                Column(modifier = innerMod, verticalArrangement = arr) {
                                    for (ch in flowChildren) {
                                        if (ch.style.margin.top == null) Spacer(Modifier.weight(1f))
                                        RenderNodeRuleABC(
                                            node = ch,
                                            parentIsRow = false,
                                            parentAlignItems = s.alignItems,
                                            parentBasisW = childBasisW,
                                            parentBasisH = childBasisH,
                                            parentScope = ParentScope.InColumn(this, definiteCross = childBasisW != null),
                                            singleFlexMax = singleFlexMaxFlag && ch.style.grow > 0.0,
                                            rects = rects,
                                            trace = trace,
                                            flexDepth = flexDepth,
                                            forceFlexBox = forceFlexBox,
                                        )
                                        if (ch.style.margin.bottom == null) Spacer(Modifier.weight(1f))
                                    }
                                }
                            }
                            PickedContainer.FlexBox -> {
                                val nextDepth = flexDepth + 1
                                trace.record(node.id, "FlexBox($reason)", nextDepth)
                                val cfg = FlexBoxConfig {
                                    direction(if (thisIsRow) ComposeFlexDirection.Row else ComposeFlexDirection.Column)
                                    wrap(if (s.wrap) FlexWrap.Wrap else FlexWrap.NoWrap)
                                    justifyContent(if (hasMainAuto) FlexJustifyContent.Start else mapJustify(s.justifyContent))
                                    if (s.alignItems == LayoutAlignment.Baseline) alignItems(FirstBaseline)
                                    else alignItems(mapAlignItems(s.alignItems))
                                    alignContent(if (s.wrap) mapAlignContent(s.alignContent) else FlexAlignContent.Start)
                                    if (s.rowGap != 0.0) rowGap(s.rowGap.dp)
                                    if (s.columnGap != 0.0) columnGap(s.columnGap.dp)
                                }
                                FlexBox(modifier = innerMod, config = cfg) {
                                    for (ch in flowChildren) {
                                        val autoBefore = if (thisIsRow) ch.style.margin.left == null else ch.style.margin.top == null
                                        val autoAfter = if (thisIsRow) ch.style.margin.right == null else ch.style.margin.bottom == null
                                        if (autoBefore) Spacer(Modifier.flex { grow(1f); shrink(0f); basis(0.dp) })
                                        RenderNodeRuleABC(
                                            node = ch,
                                            parentIsRow = thisIsRow,
                                            parentAlignItems = s.alignItems,
                                            parentBasisW = childBasisW,
                                            parentBasisH = childBasisH,
                                            parentScope = ParentScope.InFlexBox(this, wraps = s.wrap),
                                            rects = rects,
                                            trace = trace,
                                            flexDepth = nextDepth,
                                            forceFlexBox = forceFlexBox,
                                        )
                                        if (autoAfter) Spacer(Modifier.flex { grow(1f); shrink(0f); basis(0.dp) })
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Rule C: BoxWithConstraints ONLY on a container with definite size; Box for absolute children
            val childNeedBwc = needsPercentResolution(node.children)
            val hasDefiniteSizeForBwc = ownDefiniteW != null || ownDefiniteH != null
            val renderWithAbs: @Composable () -> Unit = {
                if (absChildren.isEmpty()) {
                    if (childNeedBwc && hasDefiniteSizeForBwc && (ownDefiniteW == null || ownDefiniteH == null) && parentScope !is ParentScope.InFlexBox) {
                        BoxWithConstraints(modifier = paddedMod) {
                            val bwcW = ownDefiniteW ?: if (constraints.hasBoundedWidth) maxWidth.value.toDouble() else null
                            val bwcH = ownDefiniteH ?: if (constraints.hasFixedHeight && resolvedH != null) maxHeight.value.toDouble() else null
                            renderFlow(bwcW, bwcH, Modifier.fillMaxWidth().let { if (resolvedH != null || absStretchH) it.fillMaxHeight() else it })
                        }
                    } else {
                        renderFlow(ownDefiniteW, ownDefiniteH, paddedMod)
                    }
                } else {
                    val renderAbsContainer: @Composable androidx.compose.foundation.layout.BoxScope.(Double?, Double?) -> Unit = { padBoxW, padBoxH ->
                        val cW = padBoxW?.let { max(0.0, it - pLeftDp - pRightDp) }
                        val cH = padBoxH?.let { max(0.0, it - pTopDp - pBottomDp) }
                        if (flowChildren.isNotEmpty()) {
                            renderFlow(
                                cW,
                                cH,
                                Modifier.matchParentSize().absolutePadding(left = padL, top = padT, right = padR, bottom = padB),
                            )
                        } else {
                            trace.record(node.id, "Box(abs-only)", flexDepth)
                        }
                        for (absChild in absChildren) {
                            RenderAbsoluteChildABC(absChild, s, padBoxW, padBoxH, pLeftDp, pTopDp, pRightDp, pBottomDp, rects, trace, flexDepth, forceFlexBox)
                        }
                    }
                    if (childNeedBwc && hasDefiniteSizeForBwc && (ownDefiniteW == null || ownDefiniteH == null) && parentScope !is ParentScope.InFlexBox) {
                        BoxWithConstraints(modifier = boxMod) {
                            val pbW = max(0.0, maxWidth.value.toDouble() - s.border.left - s.border.right)
                            val pbH = max(0.0, maxHeight.value.toDouble() - s.border.top - s.border.bottom)
                            renderAbsContainer(pbW, pbH)
                        }
                    } else {
                        Box(modifier = boxMod) {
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
            } else renderWithAbs()
        }

        if (needsInnerClampBox) {
            Box(modifier = outerMod, contentAlignment = Alignment.TopStart) { renderBorderBox(Modifier) }
        } else {
            renderBorderBox(outerMod)
        }
    }

    @Composable
    private fun androidx.compose.foundation.layout.BoxScope.RenderAbsoluteChildABC(
        absChild: ProbeNode,
        parentStyle: LayoutStyle,
        padBoxW: Double?,
        padBoxH: Double?,
        pLeft: Double,
        pTop: Double,
        pRight: Double,
        pBottom: Double,
        rects: MutableMap<String, List<Double>>,
        trace: RuleTrace,
        flexDepth: Int,
        forceFlexBox: Boolean,
    ) {
        val cs = absChild.style
        val left = cs.inset.left?.resolve(padBoxW)
        val right = cs.inset.right?.resolve(padBoxW)
        val top = cs.inset.top?.resolve(padBoxH)
        val bottom = cs.inset.bottom?.resolve(padBoxH)
        val dualX = left != null && right != null
        val dualY = top != null && bottom != null
        val autoMX = cs.margin.left == null || cs.margin.right == null
        val autoMY = cs.margin.top == null || cs.margin.bottom == null
        val staticPos = left == null && right == null && top == null && bottom == null

        var wrapper: Modifier = Modifier.absolutePadding(
            left = parentStyle.border.left.dp,
            top = parentStyle.border.top.dp,
            right = parentStyle.border.right.dp,
            bottom = parentStyle.border.bottom.dp,
        )
        if (cs.zIndex != null) wrapper = wrapper.zIndex(cs.zIndex.toFloat())

        if (staticPos) {
            val row = parentStyle.direction == FlexDirection.Row
            val hAlign = mapHorizontalAlignment(if (row) parentStyle.justifyContent else if (cs.alignSelf != LayoutAlignment.Auto) cs.alignSelf else parentStyle.alignItems)
            val vAlign = mapVerticalAlignment(if (!row) parentStyle.justifyContent else if (cs.alignSelf != LayoutAlignment.Auto) cs.alignSelf else parentStyle.alignItems)
            Box(
                modifier = wrapper.matchParentSize().absolutePadding(left = pLeft.dp, top = pTop.dp, right = pRight.dp, bottom = pBottom.dp),
                contentAlignment = combineAlignment(hAlign, vAlign),
            ) {
                RenderNodeRuleABC(absChild, parentIsRow = row, parentBasisW = padBoxW, parentBasisH = padBoxH, parentScope = ParentScope.None, rects = rects, trace = trace, flexDepth = flexDepth, forceFlexBox = forceFlexBox)
            }
            return
        }

        val explicitW = cs.width?.resolve(padBoxW)
        val explicitH = cs.height?.resolve(padBoxH)
        val blockStretch = cs.alignSelf == LayoutAlignment.Auto || (cs.alignSelf == LayoutAlignment.Stretch && cs.margin.top != null && cs.margin.bottom != null)
        val stretchH = dualY && explicitH == null && blockStretch && (cs.aspectRatio == null || cs.alignSelf == LayoutAlignment.Stretch || (!dualX && explicitW == null))
        val stretchW = dualX && explicitW == null && (cs.aspectRatio == null || (!stretchH && explicitH == null))

        if (dualX || dualY) {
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
            val overflowsV = dualY && explicitH != null && padBoxH != null && (padBoxH - top - bottom) < explicitH
            val overflowsH = dualX && explicitW != null && padBoxW != null && (padBoxW - left - right) < explicitW
            val computedRatioNode = if (cs.aspectRatio != null && (stretchW != stretchH) && padBoxW != null && padBoxH != null) {
                val sw = if (stretchW) max(0.0, padBoxW - (left ?: 0.0) - (right ?: 0.0)) else null
                val sh = if (stretchH) max(0.0, padBoxH - (top ?: 0.0) - (bottom ?: 0.0)) else null
                val newW = sw ?: sh?.let { it * cs.aspectRatio }
                val newH = sh ?: sw?.let { it / cs.aspectRatio }
                absChild.copy(style = cs.copy(width = newW?.let { LayoutLength(it) } ?: cs.width, height = newH?.let { LayoutLength(it) } ?: cs.height))
            } else absChild
            val ratioOverflowsV = cs.aspectRatio != null && dualY && computedRatioNode.style.height?.resolve(padBoxH)?.let { h ->
                padBoxH != null && h > padBoxH - top - bottom
            } == true
            val padMod = wrapper.matchParentSize().absolutePadding(
                left = (left ?: 0.0).coerceAtLeast(0.0).dp,
                top = (top ?: 0.0).coerceAtLeast(0.0).dp,
                right = (right ?: 0.0).coerceAtLeast(0.0).dp,
                bottom = (bottom ?: 0.0).coerceAtLeast(0.0).dp,
            )

            if (overflowsV || overflowsH || ratioOverflowsV) {
                if (autoMX || autoMY) {
                    val effectiveH = if (overflowsH && autoMX) Alignment.Start else hAlign
                    val alignBox = combineAlignment(effectiveH, vAlign)
                    Box(modifier = padMod, contentAlignment = alignBox) {
                        Box(modifier = Modifier.wrapContentSize(align = alignBox, unbounded = true)) {
                            RenderNodeRuleABC(computedRatioNode, parentIsRow = parentStyle.direction == FlexDirection.Row, parentBasisW = padBoxW, parentBasisH = padBoxH, parentScope = ParentScope.None, absStretchW = stretchW && computedRatioNode.style.width == null, absStretchH = stretchH && computedRatioNode.style.height == null, rects = rects, trace = trace, flexDepth = flexDepth, forceFlexBox = forceFlexBox)
                        }
                    }
                } else if (ratioOverflowsV) {
                    Box(modifier = padMod, contentAlignment = combineAlignment(hAlign, Alignment.Top)) {
                        Box(modifier = Modifier.wrapContentSize(align = Alignment.TopStart, unbounded = true)) {
                            RenderNodeRuleABC(computedRatioNode, parentIsRow = parentStyle.direction == FlexDirection.Row, parentBasisW = padBoxW, parentBasisH = padBoxH, parentScope = ParentScope.None, rects = rects, trace = trace, flexDepth = flexDepth, forceFlexBox = forceFlexBox)
                        }
                    }
                } else {
                    val availH = padBoxH ?: 0.0
                    val usedH = explicitH ?: 0.0
                    val freeY = availH - usedH - (top ?: 0.0) - (bottom ?: 0.0)
                    val alignedY = (top ?: 0.0) + when (cs.alignSelf) {
                        LayoutAlignment.End -> freeY
                        LayoutAlignment.Center -> freeY / 2.0
                        else -> 0.0
                    }
                    val clampedY = alignedY.coerceIn(0.0, max(0.0, availH - usedH))
                    Box(modifier = wrapper.matchParentSize().offset(x = (left ?: 0.0).dp, y = clampedY.dp), contentAlignment = Alignment.TopStart) {
                        RenderNodeRuleABC(computedRatioNode, parentIsRow = parentStyle.direction == FlexDirection.Row, parentBasisW = padBoxW, parentBasisH = padBoxH, parentScope = ParentScope.None, absStretchW = stretchW && computedRatioNode.style.width == null, rects = rects, trace = trace, flexDepth = flexDepth, forceFlexBox = forceFlexBox)
                    }
                }
            } else {
                Box(modifier = padMod, contentAlignment = combineAlignment(hAlign, vAlign)) {
                    RenderNodeRuleABC(computedRatioNode, parentIsRow = parentStyle.direction == FlexDirection.Row, parentBasisW = padBoxW, parentBasisH = padBoxH, parentScope = ParentScope.None, absStretchW = stretchW && computedRatioNode.style.width == null, absStretchH = stretchH && computedRatioNode.style.height == null, rects = rects, trace = trace, flexDepth = flexDepth, forceFlexBox = forceFlexBox)
                }
            }
        } else {
            val align = when {
                right != null && bottom != null -> Alignment.BottomEnd
                right != null -> Alignment.TopEnd
                bottom != null -> Alignment.BottomStart
                else -> Alignment.TopStart
            }
            val ox = (left ?: right?.unaryMinus() ?: 0.0).dp
            val oy = (top ?: bottom?.unaryMinus() ?: 0.0).dp
            Box(modifier = wrapper.matchParentSize().offset(x = ox, y = oy), contentAlignment = align) {
                Box(modifier = Modifier.wrapContentSize(align = align, unbounded = true)) {
                    RenderNodeRuleABC(absChild, parentIsRow = parentStyle.direction == FlexDirection.Row, parentBasisW = padBoxW, parentBasisH = padBoxH, parentScope = ParentScope.None, rects = rects, trace = trace, flexDepth = flexDepth, forceFlexBox = forceFlexBox)
                }
            }
        }
    }

    // =========================================================================
    // Helpers
    // =========================================================================
    private fun mapRowArrangement(justify: LayoutAlignment, gapDp: Double): Arrangement.Horizontal = when {
        gapDp > 0.0 -> when (justify) {
            LayoutAlignment.End -> Arrangement.spacedBy(gapDp.dp, Alignment.End)
            LayoutAlignment.Center -> Arrangement.spacedBy(gapDp.dp, Alignment.CenterHorizontally)
            else -> Arrangement.spacedBy(gapDp.dp, Alignment.Start)
        }
        else -> when (justify) {
            LayoutAlignment.End -> Arrangement.End
            LayoutAlignment.Center -> Arrangement.Center
            LayoutAlignment.SpaceBetween -> Arrangement.SpaceBetween
            LayoutAlignment.SpaceAround -> Arrangement.SpaceAround
            LayoutAlignment.SpaceEvenly -> Arrangement.SpaceEvenly
            else -> Arrangement.Start
        }
    }

    private fun mapColumnArrangement(justify: LayoutAlignment, gapDp: Double): Arrangement.Vertical = when {
        gapDp > 0.0 -> when (justify) {
            LayoutAlignment.End -> Arrangement.spacedBy(gapDp.dp, Alignment.Bottom)
            LayoutAlignment.Center -> Arrangement.spacedBy(gapDp.dp, Alignment.CenterVertically)
            else -> Arrangement.spacedBy(gapDp.dp, Alignment.Top)
        }
        else -> when (justify) {
            LayoutAlignment.End -> Arrangement.Bottom
            LayoutAlignment.Center -> Arrangement.Center
            LayoutAlignment.SpaceBetween -> Arrangement.SpaceBetween
            LayoutAlignment.SpaceAround -> Arrangement.SpaceAround
            LayoutAlignment.SpaceEvenly -> Arrangement.SpaceEvenly
            else -> Arrangement.Top
        }
    }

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

    private fun computeError(visible: Set<String>, expectedRects: JSONObject, actualRects: Map<String, List<Double>>): Pair<Double, String> {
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

    private fun renderComposable(viewport: JSONArray, probes: JSONArray?, content: @Composable () -> Unit): List<Int> {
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
