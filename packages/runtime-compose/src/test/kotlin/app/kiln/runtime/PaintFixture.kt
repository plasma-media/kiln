package app.kiln.runtime

import androidx.compose.ui.graphics.Color
import org.json.JSONArray
import org.json.JSONObject

internal data class TestPaintSpec(
    val background: Color = Color.Transparent,
    val backgrounds: List<KilnBackground> = emptyList(),
    val borders: LayoutEdges<KilnBorder> = LayoutEdges(KilnBorder()),
    val borderWidth: Double = 0.0,
    val radius: KilnCorners = KilnCorners(LayoutLength()),
    val shadows: List<KilnShadow> = emptyList(),
    val opacity: Float = 1f,
    val transform: List<KilnTransform> = emptyList(),
    val transformOrigin: KilnPosition = KilnPosition(),
    val filters: List<KilnFilter> = emptyList(),
    val clipPolygon: List<KilnPosition> = emptyList(),
)

internal fun paintFixture(value: JSONObject): TestPaintSpec {
    fun color(css: String): Color {
        if (!css.startsWith("rgba(")) return Color(android.graphics.Color.parseColor(css))
        val (r, g, b, a) = css.removePrefix("rgba(").removeSuffix(")").split(',').map(String::toFloat)
        return Color(r / 255, g / 255, b / 255, a)
    }
    fun JSONObject.color(key: String) = optString(key).takeIf(String::isNotEmpty)?.let(::color)
    fun JSONArray.float(index: Int) = getDouble(index).toFloat()
    fun scalar(v: String) = if (v.endsWith('%')) LayoutLength(percent = v.dropLast(1).toDouble())
        else LayoutLength(v.removeSuffix("px").toDouble())
    fun position(v: JSONArray) = KilnPosition(LayoutLength(percent = v.getDouble(0)), LayoutLength(percent = v.getDouble(1)))
    val radius = value.optString("radius").ifEmpty { "0" }.split(' ').map(::scalar)
    val borderArr = value.optJSONArray("border")
    val border = borderArr?.let {
        KilnBorder(color(it.getString(2)), if (it.getString(1) == "dashed") KilnBorderStyle.Dashed else KilnBorderStyle.Solid)
    }
    val borderWidth = borderArr?.getDouble(0) ?: 0.0
    fun <T> convert(array: JSONArray?, read: (JSONArray) -> T): List<T> =
        if (array == null) emptyList() else List(array.length()) { read(array.getJSONArray(it)) }
    return TestPaintSpec(
        background = value.color("color") ?: Color.Transparent,
        borders = LayoutEdges(border ?: KilnBorder()),
        borderWidth = borderWidth,
        radius = KilnCorners(
            radius[0],
            radius.getOrElse(1) { radius[0] },
            radius.getOrElse(2) { radius[0] },
            radius.getOrElse(3) { radius.getOrElse(1) { radius[0] } },
        ),
        opacity = value.optDouble("opacity", 1.0).toFloat(),
        transformOrigin = value.optJSONArray("origin")?.let(::position) ?: KilnPosition(),
        transform = convert(value.optJSONArray("transform")) {
            when (it.getString(0)) {
                "translate" -> KilnTransform.Translate(LayoutLength(it.getDouble(1)), LayoutLength(it.getDouble(2)))
                "scale" -> KilnTransform.Scale(it.float(1), it.float(2))
                "rotate" -> KilnTransform.Rotate(it.float(1))
                else -> error("Unknown fixture transform ${it.getString(0)}")
            }
        },
        clipPolygon = convert(value.optJSONArray("polygon"), ::position),
        filters = convert(value.optJSONArray("filter")) {
            when (it.getString(0)) {
                "brightness" -> KilnFilter.Brightness(it.float(1))
                "saturate" -> KilnFilter.Saturate(it.float(1))
                else -> error("Unknown fixture filter ${it.getString(0)}")
            }
        },
        shadows = listOfNotNull(value.optJSONArray("shadow")?.let {
            KilnShadow(it.float(0), it.float(1), it.float(2), it.float(3), color(it.getString(4)), it.optBoolean(5))
        }),
        backgrounds = listOfNotNull(value.optJSONObject("gradient")?.let { gradient ->
            val colors = gradient.getJSONArray("colors")
            val stops = List(colors.length()) { KilnGradientStop(color(colors.getString(it))) }
            val image = when (gradient.getString("kind")) {
                "linear" -> KilnGradient.Linear(gradient.getDouble("angle"), stops)
                "radial" -> KilnGradient.Radial(stops = stops)
                else -> error("Unknown fixture gradient")
            }
            val size = gradient.optJSONArray("size")
            KilnBackground(
                image,
                width = size?.let { LayoutLength(it.getDouble(0)) },
                height = size?.let { LayoutLength(it.getDouble(1)) },
                repeat = !gradient.optBoolean("noRepeat"),
            )
        }),
    )
}
