package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.text.style.TextAlign
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class LayoutParityTest {
    @Test
    fun matchesChromium() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val golden = JSONObject(fixtures.resolve("chromium.golden.json").readText())
        val expected = golden.getJSONObject("cases")
        val failures = mutableListOf<String>()
        val tolerance = (System.getProperty("kiln.layout.tolerance") ?: "1.0").toDouble()
        require(tolerance.isFinite() && tolerance >= 0)
        assertTrue("Expected at least 30 Chromium cases", cases.length() >= 30)
        assertTrue("Fixture and golden counts differ", cases.length() == expected.length())
        println("Chromium ${golden.getString("chromium")}")
        for (index in 0 until cases.length()) {
            val case = cases.getJSONObject(index)
            val name = case.getString("name")
            val viewport = case.getJSONArray("viewport")
            val rects = linkedMapOf<String, List<Double>>()
            val colors = linkedMapOf<Int, String>()
            val baseline = linkedMapOf<String, Int>()
            val tree = tree(case.getJSONObject("root"), rects, colors, baseline)
            val probes = case.optJSONArray("probes")
            val pixels = case.optJSONArray("pixelProbes")
            val observed = render(tree, viewport, probes ?: pixels)
            val observedHits = if (probes == null) emptyList() else observed.map(colors::get)

            val reference = expected.getJSONObject(name)
            val expectedRects = reference.getJSONObject("rects")
            val hidden = reference.optJSONArray("hidden")?.let { ids -> List(ids.length(), ids::getString).toSet() }.orEmpty()
            var maxError = 0.0
            val visible = expectedRects.keys().asSequence().toSet() - hidden
            for (id in visible) {
                val target = expectedRects.getJSONArray(id).let { r -> List(4, r::getDouble) }
                val got = rects[id]
                if (got == null) {
                    failures += "$name/$id missing"
                    continue
                }
                val error = got.zip(target).maxOf { (a, b) -> abs(a - b) }
                maxError = maxOf(error, maxError)
                if (error > tolerance) failures += "$name/$id expected $target; got $got (Δ $error)"
            }
            if (!visible.containsAll(rects.keys)) failures += "$name unexpected boxes ${rects.keys - visible}"
            reference.optJSONObject("baseline")?.let { expectedBaseline ->
                for (id in expectedBaseline.keys()) {
                    val actual = baseline[id]
                    val target = expectedBaseline.getDouble(id)
                    println("$name/$id height ${rects[id]?.last()} baseline $actual (Chromium $target)")
                    if (actual == null || abs(actual - target) > 1) {
                        failures += "$name/$id baseline expected $target; got $actual"
                    }
                }
            }
            val expectedHits = reference.optJSONArray("hits")?.let { hits ->
                List(hits.length()) { if (hits.isNull(it)) null else hits.getString(it) }
            }.orEmpty()
            if (observedHits != expectedHits) failures += "$name paint probes expected $expectedHits; got $observedHits"
            reference.optJSONArray("pixels")?.let { target ->
                for (i in observed.indices) {
                    val actual = observed[i]
                    val rgba = target.getJSONArray(i).let { pixel -> List(4, pixel::getInt) }
                    val observedRgba = listOf(android.graphics.Color.red(actual), android.graphics.Color.green(actual),
                        android.graphics.Color.blue(actual), android.graphics.Color.alpha(actual))
                    val delta = rgba.zip(observedRgba).maxOf { (a, b) -> abs(a - b) }
                    if (delta > 3) failures += "$name probe ${pixels!!.getJSONArray(i)} expected $rgba; got $observedRgba (Δ $delta)"
                }
            }
            println("$name $maxError")
        }
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    private fun render(tree: LayoutNode, viewport: JSONArray, probes: JSONArray?): List<Int> {
        return Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity).apply { setContent { KilnLayout(tree) } }
            activity.setContentView(view)
            val width = viewport.getInt(0)
            val height = viewport.getInt(1)
            shadowOf(Looper.getMainLooper()).idle()
            view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
            view.layout(0, 0, width, height)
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

    private fun tree(
        value: JSONObject, rects: MutableMap<String, List<Double>>, colors: MutableMap<Int, String>,
        baselines: MutableMap<String, Int>,
    ): LayoutNode {
        val id = value.getString("id")
        val argb = (0xff000000 or (colors.size + 1L) * 0x042315).toInt()
        colors[argb] = id
        val children = value.optJSONArray("children")
        val intrinsic = value.optJSONArray("intrinsic")
        val text = value.optJSONObject("text")?.let(::text)
        val paint = value.optJSONObject("paint")?.let(::paintFixture)
        val baselineProbe = if (text == null) Modifier else Modifier.layout { measurable, constraints ->
            val placeable = measurable.measure(constraints)
            layout(placeable.width, placeable.height) {
                baselines[id] = placeable[FirstBaseline]
                placeable.place(0, 0)
            }
        }
        return LayoutNode(
            key = id,
            text = text,
            paint = paint,
            style = style(value.getJSONObject("style")),
            children = children?.let { List(it.length()) { index -> tree(it.getJSONObject(index), rects, colors, baselines) } }.orEmpty(),
            intrinsic = intrinsic?.let { LayoutIntrinsic(it.getDouble(0), it.getDouble(1)) },
            modifier = (if (paint == null) Modifier.drawBehind { drawRect(Color(argb)) } else Modifier).then(baselineProbe).onGloballyPositioned {
                val p = it.positionInRoot()
                rects[id] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
            },
        )
    }

    private fun text(value: JSONObject) = KilnText(
        value = value.getString("value"),
        size = value.getDouble("size").toFloat(),
        lineHeight = value.getDouble("lineHeight").toFloat(),
        weight = value.getInt("weight"),
        letterSpacing = value.optDouble("letterSpacing", 0.0).toFloat(),
        whiteSpace = when (value.optString("whiteSpace")) {
            "pre-line" -> KilnWhiteSpace.PreLine
            "nowrap" -> KilnWhiteSpace.Nowrap
            else -> KilnWhiteSpace.Normal
        },
        align = if (value.optString("align") == "center") TextAlign.Center else TextAlign.Start,
        ellipsis = value.optBoolean("ellipsis"),
        maxLines = value.optInt("maxLines").takeIf { it > 0 },
    )

    private fun style(css: JSONObject): LayoutStyle {
        fun value(name: String) = css.optString(name).ifEmpty { null }
        fun number(name: String, default: Double) = value(name)?.toDouble() ?: default
        fun length(name: String) = value(name)?.let(::length)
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
        val supported = setOf("display", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis",
            "justify-content", "align-items", "align-self", "align-content", "row-gap", "column-gap",
            "width", "height", "min-width", "min-height", "max-width", "max-height", "box-sizing",
            "aspect-ratio", "position", "z-index", "overflow", "direction") +
            sides.flatMap { listOf(it, "padding-$it", "margin-$it", "border-$it-width", "border-$it-style") }
        check(css.keys().asSequence().all { it in supported }) { "Unknown fixture property in $css" }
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

    private fun length(value: String): LayoutLength? {
        if (value == "auto" || value == "none") return null
        if (value == "0") return LayoutLength()
        val terms = value.removePrefix("calc(").removeSuffix(")").replace(" ", "")
        val matches = Regex("([+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+))(px|%)").findAll(terms).toList()
        check(matches.joinToString("") { it.value } == terms) { "Fixture length not normalized: $value" }
        return LayoutLength(
            matches.filter { it.groupValues[2] == "px" }.sumOf { it.groupValues[1].toDouble() },
            matches.filter { it.groupValues[2] == "%" }.takeIf { it.isNotEmpty() }
                ?.sumOf { it.groupValues[1].toDouble() },
        )
    }
}
