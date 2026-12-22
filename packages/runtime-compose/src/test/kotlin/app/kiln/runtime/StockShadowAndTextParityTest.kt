package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.draw.innerShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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

/**
 * Verifies stock Compose `Modifier.dropShadow` / `Modifier.innerShadow` (with [KilnCornersShape])
 * and stock `BasicText` (with [KilnDefaultPlatformTextStyle], [KilnDefaultLineHeightStyle],
 * [kilnCollapseWhitespace]) directly against all Chromium shadow & text golden fixtures.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class StockShadowAndTextParityTest {

    @Test
    fun stockDropShadowAndInnerShadowMatchChromiumFixtures() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val expected = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        var checked = 0
        val failures = mutableListOf<String>()
        val shadowFixtures = setOf("paint-poster-shadow", "paint-poster-shadow-soft", "paint-poster-inset-rim")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            if (name !in shadowFixtures) continue
            checked++
            val viewport = c.getJSONArray("viewport")
            val pixelProbes = c.getJSONArray("pixelProbes")
            val root = c.getJSONObject("root")
            val observed = renderPixels(viewport, pixelProbes) {
                RenderShadowTree(root)
            }
            val expectedPixels = expected.getJSONObject(name).getJSONArray("pixels")
            var maxDelta = 0
            for (p in observed.indices) {
                val actual = observed[p]
                val ref = expectedPixels.getJSONArray(p).let { List(4, it::getInt) }
                val got = listOf(
                    android.graphics.Color.red(actual),
                    android.graphics.Color.green(actual),
                    android.graphics.Color.blue(actual),
                    android.graphics.Color.alpha(actual),
                )
                val delta = ref.zip(got).maxOf { (a, b) -> abs(a - b) }
                if (delta > maxDelta) maxDelta = delta
                if (delta > 3) {
                    failures += "$name probe ${pixelProbes.getJSONArray(p)} expected $ref got $got (Δ $delta)"
                }
            }
            println("STOCK SHADOW $name maxPixelDelta=$maxDelta")
        }
        assertTrue("Expected at least 3 shadow fixtures, checked $checked", checked >= 3)
        assertTrue("Shadow parity failures:\n${failures.joinToString("\n")}", failures.isEmpty())
    }

    @Test
    fun stockBasicTextMatchesAll12ChromiumTextFixturesWithin4Dp() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(fixtures.resolve("fixtures.json").readText())
        val expected = JSONObject(fixtures.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        var checked = 0
        val failures = mutableListOf<String>()
        val nonZero = mutableListOf<String>()
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val root = c.getJSONObject("root")
            if (!jsonHasText(root) || c.has("pixelProbes")) continue
            checked++
            val viewport = c.getJSONArray("viewport")
            val rects = linkedMapOf<String, List<Double>>()
            renderPixels(viewport, null) {
                val ff = rememberKilnFontFamily()
                CompositionLocalProvider(LocalKilnFontFamily provides ff) {
                    RenderTextTree(root, rects)
                }
            }
            val refRects = expected.getJSONObject(name).getJSONObject("rects")
            var maxErr = 0.0
            for (id in refRects.keys()) {
                val exp = refRects.getJSONArray(id).let { List(4, it::getDouble) }
                val got = rects[id]
                if (got == null) {
                    failures += "$name/$id missing"
                    continue
                }
                val err = exp.zip(got).maxOf { (a, b) -> abs(a - b) }
                if (err > maxErr) maxErr = err
                if (err > 4.0) failures += "$name/$id expected $exp got $got (Δ $err)"
            }
            if (maxErr > 0.01) nonZero += "$name=${String.format("%.2f", maxErr)}dp"
            println("STOCK BASICTEXT $name maxErr=${String.format("%.2f", maxErr)}dp")
        }
        println("STOCK BASICTEXT checked=$checked nonZero=$nonZero")
        assertTrue("Expected 12 text fixtures, checked $checked", checked == 12)
        assertTrue("BasicText parity failures:\n${failures.joinToString("\n")}", failures.isEmpty())
    }

    private fun parsePx(css: JSONObject?, key: String): Double? {
        val raw = css?.optString(key)?.ifEmpty { null } ?: return null
        if (raw == "auto" || raw == "none" || raw.endsWith("%")) return null
        return raw.removeSuffix("px").toDoubleOrNull()
    }

    @Composable
    private fun RenderShadowTree(node: JSONObject) {
        val style = node.optJSONObject("style")
        val paint = node.optJSONObject("paint")?.let(::paintFixture) ?: TestPaintSpec()
        val w = parsePx(style, "width")
        val h = parsePx(style, "height")
        val shape = if (paint.radius == KilnCorners(LayoutLength())) RectangleShape else KilnCornersShape(paint.radius)

        var mod: Modifier = Modifier
        if (w != null) mod = mod.width(w.dp)
        if (h != null) mod = mod.height(h.dp)
        val padT = parsePx(style, "padding-top") ?: parsePx(style, "padding") ?: 0.0
        val padR = parsePx(style, "padding-right") ?: parsePx(style, "padding") ?: 0.0
        val padB = parsePx(style, "padding-bottom") ?: parsePx(style, "padding") ?: 0.0
        val padL = parsePx(style, "padding-left") ?: parsePx(style, "padding") ?: 0.0
        val mT = parsePx(style, "margin-top") ?: parsePx(style, "margin") ?: 0.0
        val mL = parsePx(style, "margin-left") ?: parsePx(style, "margin") ?: 0.0
        if (mT != 0.0 || mL != 0.0) mod = mod.offset(x = mL.dp, y = mT.dp)

        for (sh in paint.shadows.filter { !it.inset }.asReversed()) {
            mod = mod.dropShadow(
                shape = shape,
                shadow = Shadow(
                    radius = sh.blur.dp,
                    color = sh.color,
                    spread = sh.spread.dp,
                    offset = DpOffset(sh.x.dp, sh.y.dp),
                ),
            )
        }
        if (paint.background.alpha > 0f) {
            mod = mod.background(paint.background, shape)
        }
        for (sh in paint.shadows.filter { it.inset }.asReversed()) {
            mod = mod.innerShadow(
                shape = shape,
                shadow = Shadow(
                    radius = sh.blur.dp,
                    color = sh.color,
                    spread = sh.spread.dp,
                    offset = DpOffset(sh.x.dp, sh.y.dp),
                ),
            )
        }
        if (shape != RectangleShape) mod = mod.clip(shape)
        if (padT > 0.0 || padR > 0.0 || padB > 0.0 || padL > 0.0) {
            mod = mod.padding(start = padL.dp, top = padT.dp, end = padR.dp, bottom = padB.dp)
        }

        val children = node.optJSONArray("children")
        if (children == null || children.length() == 0) {
            Box(mod)
        } else {
            val isCol = style?.optString("flex-direction") == "column"
            if (isCol) Column(mod) { for (k in 0 until children.length()) RenderShadowTree(children.getJSONObject(k)) }
            else Row(mod) { for (k in 0 until children.length()) RenderShadowTree(children.getJSONObject(k)) }
        }
    }

    @Composable
    private fun RenderTextTree(node: JSONObject, rects: MutableMap<String, List<Double>>) {
        val id = node.getString("id")
        val style = node.optJSONObject("style")
        val w = parsePx(style, "width")
        val h = parsePx(style, "height")
        val minW = parsePx(style, "min-width")
        val maxW = parsePx(style, "max-width")
        val minH = parsePx(style, "min-height")
        val maxH = parsePx(style, "max-height")

        var mod: Modifier = Modifier
        if (w != null) mod = mod.width(w.dp)
        if (h != null) mod = mod.height(h.dp)
        if (minW != null || maxW != null) mod = mod.widthIn(min = minW?.dp ?: Dp.Unspecified, max = maxW?.dp ?: Dp.Unspecified)
        if (minH != null || maxH != null) mod = mod.heightIn(min = minH?.dp ?: Dp.Unspecified, max = maxH?.dp ?: Dp.Unspecified)
        mod = mod.onGloballyPositioned {
            val p = it.positionInRoot()
            rects[id] = listOf(p.x.toDouble(), p.y.toDouble(), it.size.width.toDouble(), it.size.height.toDouble())
        }
        if (style?.optString("overflow") == "hidden") mod = mod.clipToBounds()
        val padT = parsePx(style, "padding-top") ?: parsePx(style, "padding") ?: 0.0
        val padR = parsePx(style, "padding-right") ?: parsePx(style, "padding") ?: 0.0
        val padB = parsePx(style, "padding-bottom") ?: parsePx(style, "padding") ?: 0.0
        val padL = parsePx(style, "padding-left") ?: parsePx(style, "padding") ?: 0.0
        if (padT > 0.0 || padR > 0.0 || padB > 0.0 || padL > 0.0) {
            mod = mod.padding(start = padL.dp, top = padT.dp, end = padR.dp, bottom = padB.dp)
        }

        val textObj = node.optJSONObject("text")
        if (textObj != null) {
            val raw = textObj.getString("value")
            val ws = textObj.optString("whiteSpace")
            val preLine = ws == "pre-line"
            val nowrap = ws == "nowrap"
            val uppercase = textObj.optBoolean("uppercase")
            val value = kilnCollapseWhitespace(raw, preLine = preLine, uppercase = uppercase)
            val fontSize = textObj.optDouble("size", 16.0).toFloat()
            val lh = textObj.optDouble("lineHeight").takeIf { !it.isNaN() }?.toFloat()
            val ls = textObj.optDouble("letterSpacing", 0.0).toFloat()
            val textAlign = when (textObj.optString("align")) {
                "center" -> TextAlign.Center
                "end" -> TextAlign.End
                else -> TextAlign.Start
            }
            val ts = TextStyle(
                fontFamily = LocalKilnFontFamily.current,
                fontSize = fontSize.sp,
                fontWeight = FontWeight(textObj.optInt("weight", 400)),
                fontStyle = if (textObj.optBoolean("italic")) FontStyle.Italic else FontStyle.Normal,
                fontSynthesis = if (textObj.optBoolean("italic")) FontSynthesis.Style else FontSynthesis.None,
                lineHeight = lh?.sp ?: androidx.compose.ui.unit.TextUnit.Unspecified,
                lineHeightStyle = if (lh != null) KilnDefaultLineHeightStyle else null,
                letterSpacing = if (ls != 0f) ls.sp else androidx.compose.ui.unit.TextUnit.Unspecified,
                textAlign = textAlign,
                textDecoration = if (textObj.optBoolean("underline")) TextDecoration.Underline else TextDecoration.None,
                fontFeatureSettings = if (textObj.optBoolean("tabular")) "tnum" else null,
                lineBreak = if (textObj.optBoolean("keepAll")) LineBreak.Simple.copy(wordBreak = LineBreak.WordBreak.Phrase) else LineBreak.Simple,
                platformStyle = KilnDefaultPlatformTextStyle,
            )
            val maxLines = if (nowrap) 1 else textObj.optInt("maxLines", Int.MAX_VALUE).takeIf { it > 0 } ?: Int.MAX_VALUE
            val overflow = when {
                textObj.optBoolean("ellipsis") -> TextOverflow.Ellipsis
                style?.optString("overflow") == "hidden" -> TextOverflow.Clip
                else -> TextOverflow.Visible
            }
            BasicText(
                text = value,
                modifier = mod,
                style = ts,
                softWrap = !nowrap,
                maxLines = maxLines,
                overflow = overflow,
            )
            return
        }

        val children = node.optJSONArray("children")
        val isCol = style?.optString("flex-direction") == "column"
        if (children == null || children.length() == 0) {
            Box(mod)
        } else if (isCol) {
            Column(mod) { for (k in 0 until children.length()) RenderTextTree(children.getJSONObject(k), rects) }
        } else {
            Row(mod) { for (k in 0 until children.length()) RenderTextTree(children.getJSONObject(k), rects) }
        }
    }

    private fun jsonHasText(node: JSONObject): Boolean {
        if (node.has("text")) return true
        val children = node.optJSONArray("children") ?: return false
        return (0 until children.length()).any { jsonHasText(children.getJSONObject(it)) }
    }

    private fun renderPixels(viewport: JSONArray, probes: JSONArray?, content: @Composable () -> Unit): List<Int> {
        val width = viewport.getInt(0)
        val height = viewport.getInt(1)
        return Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity).apply {
                setContent { Box(Modifier.size(width.dp, height.dp)) { content() } }
            }
            activity.setContentView(view, ViewGroup.LayoutParams(width, height))
            shadowOf(Looper.getMainLooper()).idle()
            view.measure(
                View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
            )
            view.layout(0, 0, width, height)
            shadowOf(Looper.getMainLooper()).idle()
            if (probes == null) return@use emptyList()
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            canvas.drawColor(android.graphics.Color.WHITE)
            view.draw(canvas)
            try {
                List(probes.length()) { idx ->
                    val pt = probes.getJSONArray(idx)
                    bitmap.getPixel(pt.getInt(0), pt.getInt(1))
                }
            } finally {
                bitmap.recycle()
            }
        }
    }
}
