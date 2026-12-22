package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.draw.innerShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.shadow.Shadow as ComposeShadow
import androidx.compose.animation.VectorConverter
import androidx.compose.animation.core.VectorConverter
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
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
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * KILN-10 probe: runs all Chromium golden layout cases through official
 * androidx.compose.foundation.layout.FlexBox (foundation-layout 1.12.1)
 * and compares against chromium.golden.json, plus runs the same suite through
 * the single-container KilnFlexMeasurePolicy draft for side-by-side comparison.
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
        val notes: List<String>,
    )

    @Test
    fun probeAndroidxFlexBoxAgainstChromiumGolden() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val golden = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        var totalLayout = 0
        var pass1dp = 0
        var pass4dp = 0
        var failRect = 0
        var failProbes = 0
        var failBaseline = 0
        var crashed = 0

        println("=== ANDROIDX FLEXBOX PROBE START ===")
        println("CASE_INDEX | CASE_NAME | MAX_ERR_DP | PROBES | BASELINE | STATUS | NOTES")

        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val name = case.getString("name")
            if (case.has("pixelProbes")) continue // paint cases tested separately
            val viewport = case.getJSONArray("viewport")
            val rects = linkedMapOf<String, List<Double>>()
            val colors = linkedMapOf<Int, String>()
            val baselines = linkedMapOf<String, Int>()
            val caseNotes = linkedSetOf<String>()
            val root = parseNode(case.getJSONObject("root"), colors, caseNotes)
            if (root.text != null || hasAnyText(root)) continue // focus on 59 layout cases first
            totalLayout++

            val probes = case.optJSONArray("probes")
            var observedHits: List<String?> = emptyList()
            var crashMsg: String? = null
            try {
                val observed = renderFlexBox(root, viewport, probes, rects, baselines)
                observedHits = if (probes == null) emptyList() else observed.map(colors::get)
            } catch (t: Throwable) {
                crashMsg = "${t.javaClass.simpleName}: ${t.message}"
                crashed++
            }

            val reference = golden.getJSONObject(name)
            val expectedRects = reference.getJSONObject("rects")
            val hidden = reference.optJSONArray("hidden")?.let { ids -> List(ids.length(), ids::getString).toSet() }.orEmpty()
            val visible = expectedRects.keys().asSequence().toSet() - hidden

            var maxError = 0.0
            var worstDetail = ""
            var missingCount = 0
            if (crashMsg == null) {
                for (id in visible) {
                    val target = expectedRects.getJSONArray(id).let { r -> List(4, r::getDouble) }
                    val got = rects[id]
                    if (got == null) {
                        missingCount++
                        worstDetail = "$id missing"
                        maxError = Double.POSITIVE_INFINITY
                        continue
                    }
                    val error = got.zip(target).maxOf { (a, b) -> abs(a - b) }
                    if (error > maxError) {
                        maxError = error
                        worstDetail = "$id exp=$target got=$got"
                    }
                }
            } else {
                maxError = Double.POSITIVE_INFINITY
                worstDetail = crashMsg
            }

            val expectedHits = reference.optJSONArray("hits")?.let { hits ->
                List(hits.length()) { if (hits.isNull(it)) null else hits.getString(it) }
            }.orEmpty()
            val probesOk = probes == null || observedHits == expectedHits
            if (!probesOk) failProbes++

            var baselineOk = true
            reference.optJSONObject("baseline")?.let { expectedBaseline ->
                for (id in expectedBaseline.keys()) {
                    val actual = baselines[id]
                    val target = expectedBaseline.getDouble(id)
                    if (actual == null || abs(actual - target) > 1.0) baselineOk = false
                }
            }
            if (!baselineOk) failBaseline++

            val status = when {
                crashMsg != null -> "CRASH"
                !probesOk && maxError <= 4.0 -> "FAIL_PROBES"
                !baselineOk && maxError <= 4.0 -> "FAIL_BASELINE"
                maxError <= 1.0 -> { pass1dp++; pass4dp++; "PASS_1DP" }
                maxError <= 4.0 -> { pass4dp++; "PASS_4DP" }
                else -> { failRect++; "FAIL_RECT" }
            }
            val errStr = if (maxError.isFinite()) String.format("%.2f", maxError) else "INF"
            val probeStr = if (probes == null) "-" else if (probesOk) "OK" else "FAIL(exp=$expectedHits,got=$observedHits)"
            val baseStr = if (reference.optJSONObject("baseline") == null) "-" else if (baselineOk) "OK" else "FAIL"
            val noteStr = (caseNotes + listOfNotNull(if (maxError > 4.0 || !probesOk || crashMsg != null) worstDetail else null)).joinToString("; ")
            println("${index + 1} | $name | $errStr | $probeStr | $baseStr | $status | $noteStr")
        }
        println("=== ANDROIDX FLEXBOX SUMMARY: total=$totalLayout pass<=1dp=$pass1dp pass<=4dp=$pass4dp failRect=$failRect failProbes=$failProbes failBaseline=$failBaseline crashed=$crashed ===")
    }

    @Test
    fun probeKilnFlexMeasurePolicyAgainstChromiumGolden() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val golden = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        var totalLayout = 0
        var pass1dp = 0
        var pass4dp = 0
        var failRect = 0
        var failProbes = 0

        println("=== KILNFLEX MEASUREPOLICY PROBE START ===")
        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val name = case.getString("name")
            if (case.has("pixelProbes")) continue
            val viewport = case.getJSONArray("viewport")
            val rects = linkedMapOf<String, List<Double>>()
            val colors = linkedMapOf<Int, String>()
            val baselines = linkedMapOf<String, Int>()
            val caseNotes = linkedSetOf<String>()
            val root = parseNode(case.getJSONObject("root"), colors, caseNotes)
            if (root.text != null || hasAnyText(root)) continue
            totalLayout++

            val probes = case.optJSONArray("probes")
            val observed = renderKilnFlex(root, viewport, probes, rects, baselines)
            val observedHits = if (probes == null) emptyList() else observed.map(colors::get)

            val reference = golden.getJSONObject(name)
            val expectedRects = reference.getJSONObject("rects")
            val hidden = reference.optJSONArray("hidden")?.let { ids -> List(ids.length(), ids::getString).toSet() }.orEmpty()
            val visible = expectedRects.keys().asSequence().toSet() - hidden

            var maxError = 0.0
            var worstDetail = ""
            for (id in visible) {
                val target = expectedRects.getJSONArray(id).let { r -> List(4, r::getDouble) }
                val got = rects[id]
                if (got == null) {
                    maxError = Double.POSITIVE_INFINITY
                    worstDetail = "$id missing"
                    continue
                }
                val error = got.zip(target).maxOf { (a, b) -> abs(a - b) }
                if (error > maxError) {
                    maxError = error
                    worstDetail = "$id exp=$target got=$got"
                }
            }
            val expectedHits = reference.optJSONArray("hits")?.let { hits ->
                List(hits.length()) { if (hits.isNull(it)) null else hits.getString(it) }
            }.orEmpty()
            val probesOk = probes == null || observedHits == expectedHits
            if (!probesOk) failProbes++

            val status = when {
                !probesOk && maxError <= 4.0 -> "FAIL_PROBES"
                maxError <= 1.0 -> { pass1dp++; pass4dp++; "PASS_1DP" }
                maxError <= 4.0 -> { pass4dp++; "PASS_4DP" }
                else -> { failRect++; "FAIL_RECT" }
            }
            val errStr = if (maxError.isFinite()) String.format("%.2f", maxError) else "INF"
            val probeStr = if (probes == null) "-" else if (probesOk) "OK" else "FAIL(exp=$expectedHits,got=$observedHits)"
            if (status != "PASS_1DP") {
                println("${index + 1} | $name | $errStr | $probeStr | $status | $worstDetail")
                if (name == "phone-360") println("  ALL_RECTS phone-360: $rects")
            }
        }
        println("=== KILNFLEX SUMMARY: total=$totalLayout pass<=1dp=$pass1dp pass<=4dp=$pass4dp failRect=$failRect failProbes=$failProbes ===")
    }

    @Test
    fun probeStockShadowsAndBasicText() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val golden = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        println("=== STOCK SHADOW PROBE (dropShadow / innerShadow) ===")
        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val name = case.getString("name")
            if (name !in listOf("paint-poster-inset-rim", "paint-poster-shadow", "paint-poster-shadow-soft")) continue
            val viewport = case.getJSONArray("viewport")
            val pixelProbes = case.getJSONArray("pixelProbes")
            val expectedPixels = golden.getJSONObject(name).getJSONArray("pixels")
            val root = case.getJSONObject("root")
            val subject = root.getJSONArray("children").getJSONObject(0)
            val stageColor = parseColor(root.getJSONObject("paint").getString("color"))
            val subjPaint = subject.getJSONObject("paint")
            val subjColor = parseColor(subjPaint.getString("color"))
            val radiusDp = subjPaint.optString("radius").removeSuffix("px").toFloatOrNull() ?: 0f
            val sh = subjPaint.getJSONArray("shadow")
            val ox = sh.getDouble(0).toFloat()
            val oy = sh.getDouble(1).toFloat()
            val blur = sh.getDouble(2).toFloat()
            val spread = sh.getDouble(3).toFloat()
            val shColor = parseColor(sh.getString(4))
            val inset = sh.getBoolean(5)

            for ((label, radiusVal) in listOf("blur=1x" to blur, "blur=0.5x" to blur / 2f)) {
                val shape = if (radiusDp > 0f) RoundedCornerShape(radiusDp.dp) else RectangleShape
                val observed = renderComposable(viewport, pixelProbes) {
                    Box(Modifier.width(480.dp).height(260.dp).background(stageColor).padding(start = 24.dp, top = 24.dp)) {
                        val shadow = ComposeShadow(
                            radius = radiusVal.dp,
                            color = shColor,
                            spread = spread.dp,
                            offset = DpOffset(ox.dp, oy.dp),
                        )
                        val mod = if (inset) {
                            Modifier.width(112.dp).height(168.dp).background(subjColor, shape).innerShadow(shape, shadow)
                        } else {
                            Modifier.width(112.dp).height(168.dp).dropShadow(shape, shadow).background(subjColor, shape)
                        }
                        Box(mod)
                    }
                }
                var maxDelta = 0
                val details = mutableListOf<String>()
                for (i in observed.indices) {
                    val actual = observed[i]
                    val exp = expectedPixels.getJSONArray(i).let { p -> List(4, p::getInt) }
                    val got = listOf(android.graphics.Color.red(actual), android.graphics.Color.green(actual),
                        android.graphics.Color.blue(actual), android.graphics.Color.alpha(actual))
                    val d = exp.zip(got).maxOf { (a, b) -> abs(a - b) }
                    maxDelta = maxOf(maxDelta, d)
                    if (d > 3) details += "p$i(${pixelProbes.getJSONArray(i)}): exp=$exp got=$got Δ=$d"
                }
                println("SHADOW | $name | $label | maxChannelDelta=$maxDelta | ${if (details.isEmpty()) "PASS(<=3)" else details.joinToString("; ")}")
            }
        }

        println("=== STOCK BASICTEXT PROBE (12 text cases) ===")
        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val name = case.getString("name")
            if (!name.startsWith("text-")) continue
            val viewport = case.getJSONArray("viewport")
            val root = case.getJSONObject("root")
            val child = if (root.has("text")) root else root.getJSONArray("children").getJSONObject(0)
            val childId = child.getString("id")
            val w = child.getJSONObject("style").getString("width").removeSuffix("px").toFloat()
            val t = child.getJSONObject("text")
            val rawText = t.getString("value")
            val ws = t.optString("whiteSpace", "normal")
            val textVal = when (ws) {
                "pre-line" -> kilnCollapseWhitespace(rawText, preLine = true)
                else -> kilnCollapseWhitespace(rawText, preLine = false)
            }
            val sizeSp = t.getDouble("size").toFloat()
            val lhSp = t.getDouble("lineHeight").toFloat()
            val weight = t.getInt("weight")
            val ls = t.optDouble("letterSpacing", 0.0).toFloat()
            val align = if (t.optString("align") == "center") TextAlign.Center else TextAlign.Start
            val ellipsis = t.optBoolean("ellipsis")
            val maxLines = t.optInt("maxLines").takeIf { it > 0 } ?: if (ws == "nowrap") 1 else Int.MAX_VALUE

            val rects = linkedMapOf<String, List<Double>>()
            val baselines = linkedMapOf<String, Int>()
            renderComposable(viewport, null) {
                val ff = rememberKilnFontFamily()
                Box(Modifier.width(viewport.getInt(0).dp).height(viewport.getInt(1).dp)) {
                    BasicText(
                        text = textVal,
                        modifier = Modifier
                            .width(w.dp)
                            .layout { measurable, constraints ->
                                val placeable = measurable.measure(constraints)
                                layout(placeable.width, placeable.height) {
                                    baselines[childId] = placeable[FirstBaseline]
                                    placeable.place(0, 0)
                                }
                            }
                            .onGloballyPositioned {
                                val p = it.positionInRoot()
                                rects[childId] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
                            },
                        style = TextStyle(
                            fontFamily = ff,
                            fontSize = sizeSp.sp,
                            lineHeight = lhSp.sp,
                            fontWeight = FontWeight(weight),
                            letterSpacing = ls.sp,
                            textAlign = align,
                            lineHeightStyle = LineHeightStyle(
                                alignment = LineHeightStyle.Alignment.Center,
                                trim = LineHeightStyle.Trim.None,
                                mode = LineHeightStyle.Mode.Tight,
                            ),
                            platformStyle = KilnDefaultPlatformTextStyle,
                        ),
                        softWrap = ws != "nowrap",
                        overflow = if (ellipsis) TextOverflow.Ellipsis else TextOverflow.Clip,
                        maxLines = maxLines,
                    )
                }
            }
            val ref = golden.getJSONObject(name)
            val expRect = ref.getJSONObject("rects").getJSONArray(childId).let { r -> List(4, r::getDouble) }
            val gotRect = rects[childId]!!
            val rectErr = gotRect.zip(expRect).maxOf { (a, b) -> abs(a - b) }
            val expBase = ref.optJSONObject("baseline")?.optDouble(childId)
            val gotBase = baselines[childId]
            val baseErr = if (expBase != null && !expBase.isNaN() && gotBase != null) abs(gotBase - expBase) else 0.0
            println("TEXT | $name | rectErr=${String.format("%.2f", rectErr)}dp (expH=${expRect[3]}, gotH=${gotRect[3]}) | baseErr=${String.format("%.2f", baseErr)}dp (exp=$expBase, got=$gotBase)")
        }

        println("=== STOCK MOTION PROBE (CubicBezierEasing / tween / keyframes vs Chromium) ===")
        val motionFixtures = JSONArray(fixtures.resolve("motion.fixtures.json").readText())
        val motionGolden = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("motion")
        for (i in 0 until motionFixtures.length()) {
            val c = motionFixtures.getJSONObject(i)
            val name = c.getString("name")
            if (c.optBoolean("reduced") || c.optBoolean("cancel")) continue
            val kind = c.optString("kind", "transition")
            val prop = c.getString("property")
            if (prop != "opacity" && prop != "width" && prop != "background-color") continue
            val dur = c.getInt("duration")
            val delay = c.optInt("delay", 0)
            val easingName = c.optString("easing", "linear")
            val easing = when (easingName) {
                "ease" -> androidx.compose.animation.core.CubicBezierEasing(0.25f, 0.1f, 0.25f, 1f)
                "ease-in-out" -> androidx.compose.animation.core.CubicBezierEasing(0.42f, 0f, 0.58f, 1f)
                "ease-in" -> androidx.compose.animation.core.CubicBezierEasing(0.42f, 0f, 1f, 1f)
                "ease-out" -> androidx.compose.animation.core.CubicBezierEasing(0f, 0f, 0.58f, 1f)
                else -> androidx.compose.animation.core.LinearEasing
            }
            val times = c.getJSONArray("times")
            val expSamples = motionGolden.getJSONArray(name)
            var maxErr = 0.0
            if (prop == "background-color") {
                val fromC = parseColor(c.getString("from"))
                val toC = parseColor(c.getString("to"))
                val anim = androidx.compose.animation.core.TargetBasedAnimation(
                    animationSpec = androidx.compose.animation.core.tween(durationMillis = dur, delayMillis = delay.coerceAtLeast(0), easing = easing),
                    typeConverter = Color.VectorConverter(androidx.compose.ui.graphics.colorspace.ColorSpaces.Srgb),
                    initialValue = fromC,
                    targetValue = toC,
                )
                for (tIdx in 0 until times.length()) {
                    val gotC = anim.getValueFromNanos((times.getDouble(tIdx) * 1_000_000.0).toLong())
                    val exp = expSamples.getJSONArray(tIdx)
                    val gotRgba = listOf(gotC.red * 255.0, gotC.green * 255.0, gotC.blue * 255.0, gotC.alpha * 255.0)
                    for (ch in 0..3) maxErr = maxOf(maxErr, abs(gotRgba[ch] - exp.getDouble(ch)))
                }
                println("MOTION | $name | $prop | maxErr=${String.format("%.2f", maxErr)}/255 | ${if (maxErr <= 3.0) "PASS" else "DIVERGE"}")
                continue
            }
            val fromVal = c.getString("from").removeSuffix("px").toFloat()
            if (kind == "transition" && !c.has("reverse")) {
                val toVal = c.getString("to").removeSuffix("px").toFloat()
                val anim = androidx.compose.animation.core.TargetBasedAnimation(
                    animationSpec = androidx.compose.animation.core.tween(durationMillis = dur, delayMillis = delay.coerceAtLeast(0), easing = easing),
                    typeConverter = Float.VectorConverter,
                    initialValue = fromVal,
                    targetValue = toVal,
                )
                for (tIdx in 0 until times.length()) {
                    val tMs = times.getDouble(tIdx)
                    val playMs = if (delay < 0) tMs - delay else tMs
                    val got = anim.getValueFromNanos((playMs * 1_000_000.0).toLong()).toDouble()
                    val exp = expSamples.getDouble(tIdx)
                    maxErr = maxOf(maxErr, abs(got - exp))
                }
                println("MOTION | $name | $prop | maxErr=${String.format("%.4f", maxErr)} | ${if (maxErr <= (if (prop == "opacity") 0.02 else 1.0)) "PASS" else "DIVERGE"}")
            } else if (kind == "keyframes" && c.optInt("iterations", 1) == 1 && delay == 0) {
                val frames = c.getJSONObject("frames")
                val spec = androidx.compose.animation.core.keyframes<Float> {
                    durationMillis = dur
                    for (k in frames.keys()) {
                        val frac = k.toDouble()
                        val v = frames.getString(k).removeSuffix("px").toFloat()
                        v at (frac * dur).toInt() using easing
                    }
                }
                val anim = androidx.compose.animation.core.TargetBasedAnimation(
                    animationSpec = spec,
                    typeConverter = Float.VectorConverter,
                    initialValue = fromVal,
                    targetValue = frames.optString("1", fromVal.toString()).removeSuffix("px").toFloat(),
                )
                for (tIdx in 0 until times.length()) {
                    val tMs = times.getDouble(tIdx)
                    val got = anim.getValueFromNanos((tMs * 1_000_000.0).toLong()).toDouble()
                    val exp = expSamples.getDouble(tIdx)
                    maxErr = maxOf(maxErr, abs(got - exp))
                }
                println("MOTION | $name | $prop | maxErr=${String.format("%.4f", maxErr)} | ${if (maxErr <= (if (prop == "opacity") 0.02 else 1.0)) "PASS" else "DIVERGE"}")
            }
        }
    }

    private fun parseColor(s: String): Color {
        val trimmed = s.trim()
        if (trimmed.startsWith("#")) {
            val hex = trimmed.removePrefix("#")
            val v = hex.toLong(16)
            return if (hex.length == 6) Color((0xFF000000L or v).toInt()) else Color(v.toInt())
        }
        val m = Regex("rgba\\(([^,]+),([^,]+),([^,]+),([^)]+)\\)").matchEntire(trimmed)
        if (m != null) {
            return Color(
                red = m.groupValues[1].trim().toInt() / 255f,
                green = m.groupValues[2].trim().toInt() / 255f,
                blue = m.groupValues[3].trim().toInt() / 255f,
                alpha = m.groupValues[4].trim().toFloat(),
            )
        }
        error("Color: $s")
    }

    private fun renderFlexBox(
        root: ProbeNode,
        viewport: JSONArray,
        probes: JSONArray?,
        rects: MutableMap<String, List<Double>>,
        baselines: MutableMap<String, Int>,
    ): List<Int> = renderComposable(viewport, probes) {
        val vpW = viewport.getInt(0).dp
        val vpH = viewport.getInt(1).dp
        Box(Modifier.width(vpW).height(vpH), contentAlignment = Alignment.TopStart) {
            RenderFlexBoxNode(root, parentIsRow = true, isRoot = true, inFlexScope = null, rects = rects, baselines = baselines)
        }
    }

    private fun renderKilnFlex(
        root: ProbeNode,
        viewport: JSONArray,
        probes: JSONArray?,
        rects: MutableMap<String, List<Double>>,
        baselines: MutableMap<String, Int>,
    ): List<Int> = renderComposable(viewport, probes) {
        val vpW = viewport.getInt(0).dp
        val vpH = viewport.getInt(1).dp
        // Viewport root wrapper matching Chromium body (width=vpW, height=vpH, flex-direction=column, align-items=start)
        KilnFlex(
            style = KilnFlexContainerStyle(
                direction = FlexDirection.Column,
                alignItems = LayoutAlignment.Start,
                width = LayoutLength(viewport.getDouble(0)),
                height = LayoutLength(viewport.getDouble(1)),
                isPositioned = true,
            ),
            modifier = Modifier.width(vpW).height(vpH),
        ) {
            RenderKilnFlexNode(root, isRoot = true, rects = rects, baselines = baselines)
        }
    }

    private fun renderComposable(
        viewport: JSONArray,
        probes: JSONArray?,
        content: @Composable () -> Unit,
    ): List<Int> {
        return Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity).apply { setContent { content() } }
            val width = viewport.getInt(0)
            val height = viewport.getInt(1)
            activity.setContentView(view, android.view.ViewGroup.LayoutParams(width, height))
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

    // -------------------------------------------------------------------------
    // Official androidx.compose.foundation.layout.FlexBox renderer (best-effort)
    // -------------------------------------------------------------------------
    @Composable
    private fun RenderFlexBoxNode(
        node: ProbeNode,
        parentIsRow: Boolean,
        parentAlignItems: LayoutAlignment = LayoutAlignment.Stretch,
        isRoot: Boolean = false,
        absStretchW: Boolean = false,
        absStretchH: Boolean = false,
        inFlexScope: FlexBoxScope?,
        rects: MutableMap<String, List<Double>>,
        baselines: MutableMap<String, Int>,
    ) {
        val s = node.style
        if (s.display == LayoutDisplay.None) return

        // Outer modifier (flex item config + zIndex + positive margin padding + relative offset)
        var outer: Modifier = Modifier
        if (inFlexScope != null && s.position != LayoutPosition.Absolute) {
            outer = with(inFlexScope) {
                outer.flex {
                    grow(s.grow.toFloat())
                    shrink(s.shrink.toFloat())
                    val mainLen = s.basis ?: if (parentIsRow) s.width else s.height
                    if (mainLen != null) {
                        val contentBoxExtra = if (s.boxSizing == LayoutBoxSizing.ContentBox) {
                            if (parentIsRow) s.padding.left.dp + s.padding.right.dp + s.border.left + s.border.right
                            else s.padding.top.dp + s.padding.bottom.dp + s.border.top + s.border.bottom
                        } else 0.0
                        if (mainLen.percent != null && mainLen.dp == 0.0 && contentBoxExtra == 0.0) {
                            basis(FlexBasis.Percent((mainLen.percent / 100.0).toFloat()))
                        } else if (mainLen.percent == null) {
                            basis((mainLen.dp + contentBoxExtra).dp)
                        } else {
                            // calc(A% + Bpx): best effort percent only
                            basis(FlexBasis.Percent((mainLen.percent / 100.0).toFloat()))
                        }
                    } else {
                        basis(FlexBasis.Auto)
                    }
                    val hasExplicitCross = if (parentIsRow) s.height != null else s.width != null
                    val effectiveAlign = if (s.alignSelf == LayoutAlignment.Auto) parentAlignItems else s.alignSelf
                    alignSelf(
                        when {
                            effectiveAlign == LayoutAlignment.Stretch && hasExplicitCross -> FlexAlignSelf.Start
                            effectiveAlign == LayoutAlignment.Start -> FlexAlignSelf.Start
                            effectiveAlign == LayoutAlignment.End -> FlexAlignSelf.End
                            effectiveAlign == LayoutAlignment.Center -> FlexAlignSelf.Center
                            effectiveAlign == LayoutAlignment.Stretch -> FlexAlignSelf.Stretch
                            effectiveAlign == LayoutAlignment.Baseline -> FlexAlignSelf.Baseline
                            else -> FlexAlignSelf.Start
                        }
                    )
                }
            }
        }
        if (s.zIndex != null) {
            outer = outer.zIndex(s.zIndex.toFloat())
        }
        if (s.position == LayoutPosition.Relative) {
            val dx = (s.inset.left?.dp ?: s.inset.right?.dp?.unaryMinus() ?: 0.0).dp
            val dy = (s.inset.top?.dp ?: s.inset.bottom?.dp?.unaryMinus() ?: 0.0).dp
            if (dx != 0.dp || dy != 0.dp) outer = outer.offset(dx, dy)
        }
        // Positive non-auto margins via outer padding (before border-box measurement)
        val mLeft = (s.margin.left?.dp ?: 0.0).coerceAtLeast(0.0).dp
        val mTop = (s.margin.top?.dp ?: 0.0).coerceAtLeast(0.0).dp
        val mRight = (s.margin.right?.dp ?: 0.0).coerceAtLeast(0.0).dp
        val mBottom = (s.margin.bottom?.dp ?: 0.0).coerceAtLeast(0.0).dp
        if (mLeft > 0.dp || mTop > 0.dp || mRight > 0.dp || mBottom > 0.dp) {
            outer = outer.padding(start = mLeft, top = mTop, end = mRight, bottom = mBottom)
        }

        // Border-box modifier (sizing + clip + draw + record rect + inner padding/border)
        val cbExtraW = if (s.boxSizing == LayoutBoxSizing.ContentBox) s.padding.left.dp + s.padding.right.dp + s.border.left + s.border.right else 0.0
        val cbExtraH = if (s.boxSizing == LayoutBoxSizing.ContentBox) s.padding.top.dp + s.padding.bottom.dp + s.border.top + s.border.bottom else 0.0

        val isFlexChild = inFlexScope != null && s.position != LayoutPosition.Absolute
        val widthHandledByBasis = isFlexChild && parentIsRow && (s.basis != null || s.width != null)
        val heightHandledByBasis = isFlexChild && !parentIsRow && (s.basis != null || s.height != null)

        var boxMod: Modifier = outer
        // Width
        if (!widthHandledByBasis && s.width != null) {
            if (s.width.percent != null && s.width.dp == 0.0 && cbExtraW == 0.0) {
                boxMod = boxMod.fillMaxWidth((s.width.percent / 100.0).toFloat().coerceIn(0f, 1f))
            } else if (s.width.percent == null) {
                boxMod = boxMod.width((s.width.dp + cbExtraW).dp)
            }
        } else if (absStretchW) {
            boxMod = boxMod.fillMaxWidth()
        } else if (isRoot && s.width == null && s.display != LayoutDisplay.InlineFlex && s.display != LayoutDisplay.InlineBlock) {
            boxMod = boxMod.fillMaxWidth()
        }
        // Height
        if (!heightHandledByBasis && s.height != null) {
            if (s.height.percent != null && s.height.dp == 0.0 && cbExtraH == 0.0) {
                boxMod = boxMod.fillMaxHeight((s.height.percent / 100.0).toFloat().coerceIn(0f, 1f))
            } else if (s.height.percent == null) {
                boxMod = boxMod.height((s.height.dp + cbExtraH).dp)
            }
        } else if (absStretchH) {
            boxMod = boxMod.fillMaxHeight()
        }
        // Min/max dp
        val minW = s.minWidth?.takeIf { it.percent == null }?.let { (it.dp + cbExtraW).dp } ?: Dp.Unspecified
        val maxW = s.maxWidth?.takeIf { it.percent == null }?.let { (it.dp + cbExtraW).dp } ?: Dp.Unspecified
        if (minW != Dp.Unspecified || maxW != Dp.Unspecified) boxMod = boxMod.widthIn(min = minW, max = maxW)
        val minH = s.minHeight?.takeIf { it.percent == null }?.let { (it.dp + cbExtraH).dp } ?: Dp.Unspecified
        val maxH = s.maxHeight?.takeIf { it.percent == null }?.let { (it.dp + cbExtraH).dp } ?: Dp.Unspecified
        if (minH != Dp.Unspecified || maxH != Dp.Unspecified) boxMod = boxMod.heightIn(min = minH, max = maxH)

        // Aspect ratio
        if (s.aspectRatio != null && !(s.width != null && s.height != null)) {
            boxMod = boxMod.aspectRatio(s.aspectRatio.toFloat(), matchHeightConstraintsFirst = s.height != null && s.width == null)
        }

        // Border-box rect probe + paint + clip
        boxMod = boxMod
            .onGloballyPositioned {
                val p = it.positionInRoot()
                rects[node.id] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
            }
            .drawBehind { drawRect(Color(node.argb)) }
        if (s.overflow == LayoutOverflow.Hidden) {
            boxMod = boxMod.clipToBounds()
        }

        val pLeft = (s.padding.left.dp + s.border.left).coerceAtLeast(0.0).dp
        val pTop = (s.padding.top.dp + s.border.top).coerceAtLeast(0.0).dp
        val pRight = (s.padding.right.dp + s.border.right).coerceAtLeast(0.0).dp
        val pBottom = (s.padding.bottom.dp + s.border.bottom).coerceAtLeast(0.0).dp
        val paddedMod = if (pLeft > 0.dp || pTop > 0.dp || pRight > 0.dp || pBottom > 0.dp) {
            boxMod.padding(start = pLeft, top = pTop, end = pRight, bottom = pBottom)
        } else boxMod

        val renderBody: @Composable () -> Unit = {
            if (node.intrinsic != null && node.children.isEmpty()) {
                val iw = node.intrinsic.maxWidth.roundToInt()
                val ih = node.intrinsic.height(null).roundToInt()
                Layout(
                    content = {},
                    modifier = paddedMod,
                    measurePolicy = object : androidx.compose.ui.layout.MeasurePolicy {
                        override fun androidx.compose.ui.layout.MeasureScope.measure(
                            measurables: List<androidx.compose.ui.layout.Measurable>,
                            constraints: androidx.compose.ui.unit.Constraints,
                        ) = layout(
                            iw.coerceIn(constraints.minWidth, constraints.maxWidth),
                            ih.coerceIn(constraints.minHeight, constraints.maxHeight),
                        ) {}
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, height: Int) = iw
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, height: Int) = iw
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, width: Int) = ih
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, width: Int) = ih
                    },
                )
            } else {
                val flowChildren = node.children.filter { it.style.position != LayoutPosition.Absolute }
                val absChildren = node.children.filter { it.style.position == LayoutPosition.Absolute }
                val thisIsRow = s.direction == FlexDirection.Row
                val config = FlexBoxConfig {
                    direction(if (thisIsRow) ComposeFlexDirection.Row else ComposeFlexDirection.Column)
                    wrap(if (s.wrap) FlexWrap.Wrap else FlexWrap.NoWrap)
                    justifyContent(
                        when (s.justifyContent) {
                            LayoutAlignment.End -> FlexJustifyContent.End
                            LayoutAlignment.Center -> FlexJustifyContent.Center
                            LayoutAlignment.SpaceBetween -> FlexJustifyContent.SpaceBetween
                            LayoutAlignment.SpaceAround -> FlexJustifyContent.SpaceAround
                            LayoutAlignment.SpaceEvenly -> FlexJustifyContent.SpaceEvenly
                            else -> FlexJustifyContent.Start
                        }
                    )
                    if (s.alignItems == LayoutAlignment.Baseline) {
                        alignItems(FirstBaseline)
                    } else {
                        alignItems(
                            when (s.alignItems) {
                                LayoutAlignment.Start -> FlexAlignItems.Start
                                LayoutAlignment.End -> FlexAlignItems.End
                                LayoutAlignment.Center -> FlexAlignItems.Center
                                else -> FlexAlignItems.Stretch
                            }
                        )
                    }
                    if (s.wrap) {
                        alignContent(
                            when (s.alignContent) {
                                LayoutAlignment.Start -> FlexAlignContent.Start
                                LayoutAlignment.End -> FlexAlignContent.End
                                LayoutAlignment.Center -> FlexAlignContent.Center
                                LayoutAlignment.SpaceBetween -> FlexAlignContent.SpaceBetween
                                LayoutAlignment.SpaceAround -> FlexAlignContent.SpaceAround
                                else -> FlexAlignContent.Stretch
                            }
                        )
                    } else {
                        alignContent(FlexAlignContent.Start)
                    }
                    if (s.rowGap != 0.0) rowGap(s.rowGap.dp)
                    if (s.columnGap != 0.0) columnGap(s.columnGap.dp)
                }

                if (absChildren.isEmpty()) {
                    FlexBox(modifier = paddedMod, config = config) {
                        for (child in flowChildren) {
                            RenderFlexBoxNode(child, parentIsRow = thisIsRow, parentAlignItems = s.alignItems, inFlexScope = this, rects = rects, baselines = baselines)
                        }
                    }
                } else {
                    // Best-effort Box overlay for absolute children inside positioned container
                    Box(modifier = boxMod) {
                        FlexBox(
                            modifier = Modifier.matchParentSize().padding(start = pLeft, top = pTop, end = pRight, bottom = pBottom),
                            config = config,
                        ) {
                            for (child in flowChildren) {
                                RenderFlexBoxNode(child, parentIsRow = thisIsRow, parentAlignItems = s.alignItems, inFlexScope = this, rects = rects, baselines = baselines)
                            }
                        }
                        for (absChild in absChildren) {
                            val cs = absChild.style
                            val bLeft = s.border.left.dp
                            val bTop = s.border.top.dp
                            val bRight = s.border.right.dp
                            val bBottom = s.border.bottom.dp
                            val align = when {
                                cs.inset.right != null && cs.inset.left == null && cs.inset.bottom != null && cs.inset.top == null -> Alignment.BottomEnd
                                cs.inset.right != null && cs.inset.left == null -> Alignment.TopEnd
                                cs.inset.bottom != null && cs.inset.top == null -> Alignment.BottomStart
                                else -> Alignment.TopStart
                            }
                            var absWrapper: Modifier = Modifier.padding(start = bLeft, top = bTop, end = bRight, bottom = bBottom)
                            val stretchH = cs.inset.left != null && cs.inset.right != null && cs.width == null
                            val stretchV = cs.inset.top != null && cs.inset.bottom != null && cs.height == null
                            if (stretchH || stretchV) {
                                absWrapper = absWrapper.matchParentSize().padding(
                                    start = (cs.inset.left?.dp ?: 0.0).coerceAtLeast(0.0).dp,
                                    top = (cs.inset.top?.dp ?: 0.0).coerceAtLeast(0.0).dp,
                                    end = (cs.inset.right?.dp ?: 0.0).coerceAtLeast(0.0).dp,
                                    bottom = (cs.inset.bottom?.dp ?: 0.0).coerceAtLeast(0.0).dp,
                                )
                            } else {
                                absWrapper = absWrapper.align(align).offset(
                                    x = (cs.inset.left?.dp ?: cs.inset.right?.dp?.unaryMinus() ?: 0.0).dp,
                                    y = (cs.inset.top?.dp ?: cs.inset.bottom?.dp?.unaryMinus() ?: 0.0).dp,
                                )
                            }
                            if (cs.zIndex != null) absWrapper = absWrapper.zIndex(cs.zIndex.toFloat())
                            Box(modifier = absWrapper) {
                                RenderFlexBoxNode(
                                    absChild,
                                    parentIsRow = thisIsRow,
                                    absStretchW = stretchH,
                                    absStretchH = stretchV,
                                    inFlexScope = null,
                                    rects = rects,
                                    baselines = baselines,
                                )
                            }
                        }
                    }
                }
            }
        }

        if (s.layoutDirection != null) {
            val dir = if (s.layoutDirection == LayoutDirection.Rtl) ComposeLayoutDirection.Rtl else ComposeLayoutDirection.Ltr
            CompositionLocalProvider(LocalLayoutDirection provides dir) { renderBody() }
        } else {
            renderBody()
        }
    }

    // -------------------------------------------------------------------------
    // Single-container KilnFlexMeasurePolicy renderer
    // -------------------------------------------------------------------------
    @Composable
    private fun RenderKilnFlexNode(
        node: ProbeNode,
        isRoot: Boolean,
        rects: MutableMap<String, List<Double>>,
        baselines: MutableMap<String, Int>,
    ) {
        val s = node.style
        if (s.display == LayoutDisplay.None) return

        val containerStyle = KilnFlexContainerStyle(
            display = s.display,
            direction = s.direction,
            wrap = s.wrap,
            justifyContent = s.justifyContent,
            alignItems = s.alignItems,
            alignContent = s.alignContent,
            rowGapDp = s.rowGap,
            columnGapDp = s.columnGap,
            padding = s.padding,
            border = s.border,
            boxSizing = s.boxSizing,
            width = s.width,
            height = s.height,
            minWidth = s.minWidth,
            minHeight = s.minHeight,
            maxWidth = s.maxWidth,
            maxHeight = s.maxHeight,
            aspectRatio = s.aspectRatio,
            isPositioned = isRoot || s.position != LayoutPosition.Static,
        )
        val itemData = KilnFlexItemData(
            display = s.display,
            grow = s.grow,
            shrink = s.shrink,
            basis = s.basis,
            alignSelf = s.alignSelf,
            width = s.width,
            height = s.height,
            minWidth = s.minWidth,
            minHeight = s.minHeight,
            maxWidth = s.maxWidth,
            maxHeight = s.maxHeight,
            margin = s.margin,
            padding = s.padding,
            border = s.border,
            boxSizing = s.boxSizing,
            aspectRatio = s.aspectRatio,
            position = s.position,
            inset = s.inset,
            overflowHidden = s.overflow == LayoutOverflow.Hidden,
            zIndex = s.zIndex?.toFloat(),
        )
        var mod: Modifier = Modifier
            .kilnFlexItem(itemData)
            .drawBehind { drawRect(Color(node.argb)) }
            .onGloballyPositioned {
                val p = it.positionInRoot()
                rects[node.id] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
            }
        if (s.overflow == LayoutOverflow.Hidden) mod = mod.clipToBounds()

        val renderSelf: @Composable () -> Unit = {
            if (node.intrinsic != null && node.children.isEmpty()) {
                val iw = node.intrinsic.maxWidth.roundToInt()
                val ih = node.intrinsic.height(null).roundToInt()
                Layout(
                    content = {},
                    modifier = mod,
                    measurePolicy = object : androidx.compose.ui.layout.MeasurePolicy {
                        override fun androidx.compose.ui.layout.MeasureScope.measure(
                            measurables: List<androidx.compose.ui.layout.Measurable>,
                            constraints: androidx.compose.ui.unit.Constraints,
                        ) = layout(
                            iw.coerceIn(constraints.minWidth, constraints.maxWidth),
                            ih.coerceIn(constraints.minHeight, constraints.maxHeight),
                        ) {}
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, height: Int) = iw
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, height: Int) = iw
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, width: Int) = ih
                        override fun androidx.compose.ui.layout.IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<androidx.compose.ui.layout.IntrinsicMeasurable>, width: Int) = ih
                    },
                )
            } else {
                KilnFlex(style = containerStyle, modifier = mod) {
                    for (child in node.children) {
                        RenderKilnFlexNode(child, isRoot = false, rects = rects, baselines = baselines)
                    }
                }
            }
        }
        if (s.layoutDirection != null) {
            val dir = if (s.layoutDirection == LayoutDirection.Rtl) ComposeLayoutDirection.Rtl else ComposeLayoutDirection.Ltr
            CompositionLocalProvider(LocalLayoutDirection provides dir) { renderSelf() }
        } else {
            renderSelf()
        }
    }

    // -------------------------------------------------------------------------
    // Fixture parser
    // -------------------------------------------------------------------------
    private fun hasAnyText(node: ProbeNode): Boolean = node.text != null || node.children.any(::hasAnyText)

    private fun parseNode(value: JSONObject, colors: MutableMap<Int, String>, notes: MutableSet<String>): ProbeNode {
        val id = value.getString("id")
        val argb = (0xff000000 or (colors.size + 1L) * 0x042315).toInt()
        colors[argb] = id
        val css = value.getJSONObject("style")
        val s = parseStyle(css)
        // Collect feature notes
        if (s.margin.left == null || s.margin.right == null || s.margin.top == null || s.margin.bottom == null) notes += "auto-margin"
        if ((s.margin.left?.dp ?: 0.0) < 0 || (s.margin.right?.dp ?: 0.0) < 0 || (s.margin.top?.dp ?: 0.0) < 0 || (s.margin.bottom?.dp ?: 0.0) < 0) notes += "neg-margin"
        if (s.position == LayoutPosition.Absolute) notes += "pos:absolute"
        if (s.boxSizing == LayoutBoxSizing.ContentBox) notes += "content-box"
        if (s.padding.left.percent != null || s.padding.top.percent != null || s.padding.right.percent != null || s.padding.bottom.percent != null) notes += "pct-padding"
        if (listOfNotNull(s.width, s.height, s.minWidth, s.minHeight, s.maxWidth, s.maxHeight, s.basis).any { it.percent != null && it.dp != 0.0 }) notes += "calc(%+px)"
        if (s.alignItems == LayoutAlignment.Baseline || s.alignSelf == LayoutAlignment.Baseline) notes += "baseline"
        if (s.zIndex != null) notes += "z-index"
        if (s.display == LayoutDisplay.Block || s.display == LayoutDisplay.InlineBlock || s.display == LayoutDisplay.InlineFlex) notes += "display:${s.display}"
        if (s.aspectRatio != null) notes += "aspect-ratio"
        if (s.layoutDirection == LayoutDirection.Rtl) notes += "rtl"

        val children = value.optJSONArray("children")
        val intrinsic = value.optJSONArray("intrinsic")
        val text = value.optJSONObject("text")?.let {
            KilnText(
                value = it.getString("value"),
                size = it.getDouble("size").toFloat(),
                lineHeight = it.getDouble("lineHeight").toFloat(),
                weight = it.getInt("weight"),
            )
        }
        return ProbeNode(
            id = id,
            style = s,
            children = children?.let { List(it.length()) { i -> parseNode(it.getJSONObject(i), colors, notes) } }.orEmpty(),
            intrinsic = intrinsic?.let { LayoutIntrinsic(it.getDouble(0), it.getDouble(1)) },
            text = text,
            argb = argb,
            notes = notes.toList(),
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
