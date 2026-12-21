package app.kiln.runtime

import androidx.compose.ui.graphics.Color
import org.json.JSONObject
import org.json.JSONArray

internal fun paintFixture(value: JSONObject): KilnPaint {
    fun color(css: String): Color {
        if (!css.startsWith("rgba(")) return Color(android.graphics.Color.parseColor(css))
        val (r, g, b, a) = css.removePrefix("rgba(").removeSuffix(")").split(',').map(String::toFloat)
        return Color(r / 255, g / 255, b / 255, a)
    }
    fun JSONObject.color(key: String) = optString(key).takeIf(String::isNotEmpty)?.let(::color)
    fun JSONArray.float(index: Int) = getDouble(index).toFloat()
    fun scalar(value: String) = if (value.endsWith('%')) LayoutLength(percent = value.dropLast(1).toDouble())
        else LayoutLength(value.removeSuffix("px").toDouble())
    fun position(value: JSONArray) = KilnPosition(LayoutLength(percent = value.getDouble(0)), LayoutLength(percent = value.getDouble(1)))
    val radius = value.optString("radius").ifEmpty { "0" }.split(' ').map(::scalar)
    val border = value.optJSONArray("border")?.let {
        KilnBorder(color(it.getString(2)), if (it.getString(1) == "dashed") KilnBorderStyle.Dashed else KilnBorderStyle.Solid)
    }
    fun <T> convert(array: JSONArray?, read: (JSONArray) -> T): List<T> =
        if (array == null) emptyList() else List(array.length()) { read(array.getJSONArray(it)) }
    return KilnPaint(
        background = value.color("color") ?: Color.Transparent,
        borders = LayoutEdges(border ?: KilnBorder()),
        radius = KilnCorners(radius[0], radius.getOrElse(1) { radius[0] },
            radius.getOrElse(2) { radius[0] }, radius.getOrElse(3) { radius.getOrElse(1) { radius[0] } }),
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
            KilnBackground(image, width = size?.let { LayoutLength(it.getDouble(0)) },
                height = size?.let { LayoutLength(it.getDouble(1)) }, repeat = !gradient.optBoolean("noRepeat"))
        }),
    )
}
