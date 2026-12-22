package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.draw.innerShadow
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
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
 * Verifies ALL 23 CSS `paint-*` cases in `fixtures.json` against `chromium.golden.json`
 * pixel probes using stock Compose 1.13.1 paint modifiers (no `LayoutNode`, no `KilnLayout`,
 * no bitmap `KilnShadowCache`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class StockPaintParityTest {
    private fun parsePx(css: JSONObject?, key: String): Double? {
        val raw = css?.optString(key)?.ifEmpty { null } ?: return null
        if (raw == "auto" || raw == "none" || raw.endsWith("%")) return null
        return raw.removeSuffix("px").toDoubleOrNull()
    }

    @Test
    fun all23PaintFixturesMatchChromiumPixelProbes() {
        val dir = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val fixtures = JSONArray(dir.resolve("fixtures.json").readText())
        val golden = JSONObject(dir.resolve("chromium.golden.json").readText()).getJSONObject("cases")

        var checked = 0
        val failures = mutableListOf<String>()
        for (i in 0 until fixtures.length()) {
            val case = fixtures.getJSONObject(i)
            val name = case.getString("name")
            if (!name.startsWith("paint-")) continue
            val probes = case.optJSONArray("pixelProbes") ?: continue
            val refPixels = golden.getJSONObject(name).getJSONArray("pixels")
            val vp = case.getJSONArray("viewport")
            val w = vp.getInt(0)
            val h = vp.getInt(1)

            val observed = renderPixels(w, h, probes) {
                RenderPaintNode(case.getJSONObject("root"))
            }
            var maxDelta = 0
            for (p in observed.indices) {
                val actual = observed[p]
                val exp = refPixels.getJSONArray(p)
                val gotRgba = listOf(
                    android.graphics.Color.red(actual),
                    android.graphics.Color.green(actual),
                    android.graphics.Color.blue(actual),
                    android.graphics.Color.alpha(actual),
                )
                val expRgba = listOf(exp.getInt(0), exp.getInt(1), exp.getInt(2), exp.getInt(3))
                val delta = gotRgba.zip(expRgba).maxOf { (a, b) -> abs(a - b) }
                if (delta > maxDelta) maxDelta = delta
                if (delta > 3) {
                    failures += "$name probe ${probes.getJSONArray(p)} exp=$expRgba got=$gotRgba (Δ=$delta)"
                }
            }
            println("STOCK-PAINT $name | maxDelta=$maxDelta | ${if (maxDelta <= 3) "PASS" else "FAIL"}")
            checked++
        }
        assertTrue("Expected 23 paint fixtures, checked $checked", checked == 23)
        assertTrue("Paint pixel failures:\n${failures.joinToString("\n")}", failures.isEmpty())
    }

    @Composable
    private fun RenderPaintNode(node: JSONObject) {
        val style = node.optJSONObject("style")
        val paint = node.optJSONObject("paint")?.let(::paintFixture) ?: TestPaintSpec()
        val w = parsePx(style, "width")
        val h = parsePx(style, "height")
        val left = parsePx(style, "left") ?: 0.0
        val top = parsePx(style, "top") ?: 0.0
        val padT = parsePx(style, "padding-top") ?: parsePx(style, "padding") ?: 0.0
        val padR = parsePx(style, "padding-right") ?: parsePx(style, "padding") ?: 0.0
        val padB = parsePx(style, "padding-bottom") ?: parsePx(style, "padding") ?: 0.0
        val padL = parsePx(style, "padding-left") ?: parsePx(style, "padding") ?: 0.0
        val clip = style?.optString("overflow") == "hidden"

        val shape = if (paint.radius == KilnCorners(LayoutLength())) RectangleShape else KilnCornersShape(paint.radius)
        var mod: Modifier = Modifier
        if (left != 0.0 || top != 0.0) mod = mod.offset(left.dp, top.dp)
        if (w != null && h != null) mod = mod.size(w.dp, h.dp)
        if (paint.opacity != 1f || paint.transform.isNotEmpty()) {
            val ox = (paint.transformOrigin.x.percent ?: 50.0).toFloat() / 100f
            val oy = (paint.transformOrigin.y.percent ?: 50.0).toFloat() / 100f
            mod = mod.graphicsLayer {
                alpha = paint.opacity
                if (paint.opacity < 1f) compositingStrategy = CompositingStrategy.Offscreen
                transformOrigin = TransformOrigin(ox, oy)
                for (t in paint.transform) when (t) {
                    is KilnTransform.Translate -> {
                        translationX += t.x.dp.toFloat() * density
                        translationY += t.y.dp.toFloat() * density
                    }
                    is KilnTransform.Scale -> {
                        scaleX *= t.x
                        scaleY *= t.y
                    }
                    is KilnTransform.Rotate -> rotationZ += t.degrees
                }
            }
        }
        if (paint.clipPolygon.isNotEmpty()) mod = mod.kilnClipPolygon(paint.clipPolygon)
        if (paint.filters.isNotEmpty()) mod = mod.kilnFilter(paint.filters)
        for (sh in paint.shadows.asReversed()) {
            if (!sh.inset) {
                mod = mod.dropShadow(
                    shape = shape,
                    shadow = Shadow(
                        radius = sh.blur.dp,
                        spread = sh.spread.dp,
                        color = sh.color,
                        offset = DpOffset(sh.x.dp, sh.y.dp),
                    ),
                )
            }
        }
        if (paint.background.alpha > 0f) mod = mod.background(paint.background, shape)
        if (paint.backgrounds.isNotEmpty()) mod = mod.kilnBackgroundLayers(paint.backgrounds, paint.radius)
        for (sh in paint.shadows.asReversed()) {
            if (sh.inset) {
                mod = mod.innerShadow(
                    shape = shape,
                    shadow = Shadow(
                        radius = sh.blur.dp,
                        spread = sh.spread.dp,
                        color = sh.color,
                        offset = DpOffset(sh.x.dp, sh.y.dp),
                    ),
                )
            }
        }
        if (clip) mod = mod.clip(shape)
        if (paint.borderWidth > 0.0) {
            mod = mod.kilnBorder(LayoutEdges(paint.borderWidth), paint.borders, paint.radius)
        }
        if (padT > 0.0 || padR > 0.0 || padB > 0.0 || padL > 0.0) {
            mod = mod.absolutePadding(left = padL.dp, top = padT.dp, right = padR.dp, bottom = padB.dp)
        }
        val children = node.optJSONArray("children")
        Box(mod) {
            if (children != null) {
                for (idx in 0 until children.length()) {
                    RenderPaintNode(children.getJSONObject(idx))
                }
            }
        }
    }

    private fun renderPixels(w: Int, h: Int, probes: JSONArray, content: @Composable () -> Unit): List<Int> {
        return Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity).apply { setContent(content) }
            activity.setContentView(view, ViewGroup.LayoutParams(w, h))
            shadowOf(Looper.getMainLooper()).idle()
            view.measure(
                View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY),
            )
            view.layout(0, 0, w, h)
            shadowOf(Looper.getMainLooper()).idle()
            val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            try {
                bitmap.eraseColor(android.graphics.Color.WHITE)
                view.draw(Canvas(bitmap))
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
