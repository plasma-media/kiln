package app.kiln.runtime

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign

private fun String?.length(): LayoutLength? = when {
    this == null -> null
    endsWith("%") -> removeSuffix("%").toDoubleOrNull()?.let { LayoutLength(percent = it) }
    else -> removeSuffix("px").toDoubleOrNull()?.let { LayoutLength(dp = it) }
}
private fun String?.number(default: Double = 0.0) = this?.removeSuffix("px")?.toDoubleOrNull() ?: default
private val rgba = Regex("rgba?\\(([^)]+)\\)")
private fun String?.color(default: Color): Color {
    if (this == null) return default
    if (this == "transparent") return Color.Transparent
    val channels = rgba.matchEntire(this)?.groupValues?.get(1)?.split(Regex("[, /]+"))?.mapNotNull { it.toFloatOrNull() }
    if (channels != null && channels.size in 3..4) return Color(
        channels[0] / 255f, channels[1] / 255f, channels[2] / 255f, channels.getOrElse(3) { 1f },
    )
    val hex = if (startsWith("#") && length == 9) "#" + takeLast(2) + substring(1, 7) else this
    return try { Color(android.graphics.Color.parseColor(hex)) } catch (_: IllegalArgumentException) { default }
}

private inline fun <T> edges(read: (String) -> T): LayoutEdges<T> =
    LayoutEdges(read("top"), read("right"), read("bottom"), read("left"))

private fun align(value: String?, default: LayoutAlignment): LayoutAlignment = when (value) {
    "start", "flex-start" -> LayoutAlignment.Start
    "end", "flex-end" -> LayoutAlignment.End
    "center" -> LayoutAlignment.Center
    "stretch" -> LayoutAlignment.Stretch
    "baseline" -> LayoutAlignment.Baseline
    "space-between" -> LayoutAlignment.SpaceBetween
    "space-around" -> LayoutAlignment.SpaceAround
    "space-evenly" -> LayoutAlignment.SpaceEvenly
    "auto" -> LayoutAlignment.Auto
    else -> default
}

internal fun layoutStyle(values: Map<String, String>, tag: String): LayoutStyle {
    val inset = edges { values[it].length() }
    val overlay = tag == "Overlay"
    return LayoutStyle(
        display = when (values["display"]) {
            "none" -> LayoutDisplay.None
            "block" -> LayoutDisplay.Block
            "inline-block" -> LayoutDisplay.InlineBlock
            "inline-flex" -> LayoutDisplay.InlineFlex
            else -> LayoutDisplay.Flex
        },
        direction = if (values["flex-direction"] == "column") FlexDirection.Column else FlexDirection.Row,
        wrap = values["flex-wrap"] == "wrap",
        grow = values["flex-grow"].number(), shrink = values["flex-shrink"].number(1.0),
        basis = values["flex-basis"].length(),
        justifyContent = align(values["justify-content"], LayoutAlignment.Start),
        alignItems = align(values["align-items"], LayoutAlignment.Stretch),
        alignSelf = align(values["align-self"], LayoutAlignment.Auto),
        alignContent = align(values["align-content"], LayoutAlignment.Stretch),
        rowGap = values["row-gap"].number(), columnGap = values["column-gap"].number(),
        width = values["width"].length(), height = values["height"].length(),
        minWidth = values["min-width"].length(), minHeight = values["min-height"].length(),
        maxWidth = values["max-width"].length(), maxHeight = values["max-height"].length(),
        margin = edges { if (values["margin-$it"] == "auto") null else values["margin-$it"].length() ?: LayoutLength() },
        padding = edges { values["padding-$it"].length() ?: LayoutLength() },
        border = edges { if (values["border-$it-style"] == "none") 0.0 else values["border-$it-width"].number() },
        boxSizing = if (values["box-sizing"] == "content-box") LayoutBoxSizing.ContentBox else LayoutBoxSizing.BorderBox,
        aspectRatio = values["aspect-ratio"]?.split('/')?.map { it.trim().toDoubleOrNull() }?.let {
            val denominator = it.getOrNull(1) ?: 1.0
            it.firstOrNull()?.div(denominator)
        },
        position = when (values["position"]) {
            "absolute" -> LayoutPosition.Absolute
            "relative" -> LayoutPosition.Relative
            else -> if (overlay) LayoutPosition.Absolute else LayoutPosition.Static
        },
        inset = if (overlay) edges { values[it].length() ?: LayoutLength() } else inset,
        zIndex = values["z-index"]?.toIntOrNull(),
        overflow = if (values["overflow"] == "hidden" || values["overflow-x"] == "hidden" ||
            values["overflow-y"] == "hidden") LayoutOverflow.Hidden else LayoutOverflow.Visible,
        layoutDirection = when (values["direction"]) {
            "rtl" -> LayoutDirection.Rtl
            "ltr" -> LayoutDirection.Ltr
            else -> null
        },
    )
}

internal fun paintStyle(values: Map<String, String>) = KilnPaint(
    background = values["background-color"].color(Color.Transparent),
    borders = edges { KilnBorder(values["border-$it-color"].color(Color.Black),
        if (values["border-$it-style"] == "dashed") KilnBorderStyle.Dashed else KilnBorderStyle.Solid) },
    radius = KilnCorners(
        values["border-top-left-radius"].length() ?: LayoutLength(),
        values["border-top-right-radius"].length() ?: LayoutLength(),
        values["border-bottom-right-radius"].length() ?: LayoutLength(),
        values["border-bottom-left-radius"].length() ?: LayoutLength(),
    ),
    opacity = values["opacity"].number(1.0).toFloat(),
)

internal fun textStyle(text: KilnText, values: Map<String, String>) = text.copy(
    size = values["font-size"].number(text.size.toDouble()).toFloat(),
    weight = values["font-weight"]?.toIntOrNull() ?: text.weight,
    color = values["color"].color(text.color),
    lineHeight = values["line-height"].length()?.dp?.toFloat(),
    letterSpacing = values["letter-spacing"].number().toFloat(),
    align = when (values["text-align"]) {
        "center" -> TextAlign.Center
        "end", "right" -> TextAlign.End
        else -> TextAlign.Start
    },
    maxLines = values["max-lines"]?.toIntOrNull(),
    ellipsis = values["text-overflow"] == "ellipsis",
    whiteSpace = when (values["white-space"]) {
        "nowrap" -> KilnWhiteSpace.Nowrap
        "pre-line" -> KilnWhiteSpace.PreLine
        else -> KilnWhiteSpace.Normal
    },
)

private fun ease(value: String): KilnEasing = when (value) {
    "linear" -> KilnEasing.Linear
    "ease-in" -> KilnEasing.EaseIn
    "ease-out" -> KilnEasing.EaseOut
    "ease-in-out" -> KilnEasing.EaseInOut
    else -> Regex("cubic-bezier\\(([^)]+)\\)").matchEntire(value)?.groupValues?.get(1)
        ?.split(',')?.mapNotNull { it.trim().toDoubleOrNull() }
        ?.takeIf { it.size == 4 }?.let { KilnEasing(it[0], it[1], it[2], it[3]) }
        ?: KilnEasing.Ease
}

private fun time(value: String): Double = if (value.endsWith("ms")) value.removeSuffix("ms").number()
    else value.removeSuffix("s").number() * 1000

private fun nullableLength(from: LayoutLength?, to: LayoutLength?, fraction: Double): LayoutLength? =
    if (from != null && to != null) interpolateLength(from, to, fraction) else if (fraction < 1.0) from else to

private val width = KilnLonghand({ it.layout.width }, { frame, value -> frame.copy(layout = frame.layout.copy(width = value)) }, ::nullableLength)
private val height = KilnLonghand({ it.layout.height }, { frame, value -> frame.copy(layout = frame.layout.copy(height = value)) }, ::nullableLength)
private val opacity = KilnLonghand({ it.paint.opacity }, { frame, value -> frame.copy(paint = frame.paint.copy(opacity = value)) },
    { from, to, progress -> interpolateNumber(from.toDouble(), to.toDouble(), progress).toFloat() })
private val background = KilnLonghand({ it.paint.background }, { frame, value -> frame.copy(paint = frame.paint.copy(background = value)) }, ::interpolateColor)
private val transitionLonghands = mapOf("width" to width, "height" to height, "opacity" to opacity, "background-color" to background)

private fun transitionValues(value: String) = value.split(Regex(",(?![^()]*\\))")).map(String::trim)

@androidx.compose.runtime.Composable
internal fun uiAnimatedStyle(target: KilnStyleFrame, values: Map<String, String>, reduced: Boolean): KilnStyleFrame {
    val properties = values["transition-property"]?.let(::transitionValues).orEmpty()
    val durations = transitionValues(values["transition-duration"] ?: "0ms")
    val delays = transitionValues(values["transition-delay"] ?: "0ms")
    val timingFunctions = transitionValues(values["transition-timing-function"] ?: "ease")
    val timeline = androidx.compose.runtime.remember(properties, durations, delays, timingFunctions) {
        val timings = buildMap {
            properties.forEachIndexed { index, property ->
                val timing = KilnTiming(time(durations[index % durations.size]), time(delays[index % delays.size]),
                    ease(timingFunctions[index % timingFunctions.size]))
                for (key in if (property == "all") transitionLonghands.keys else listOf(property)) {
                    transitionLonghands[key]?.let { put(key, it.transition(timing)) }
                }
            }
        }
        timings.values.takeIf { it.isNotEmpty() }?.let { KilnAnimatedStyle(target, transitions = it.toList(), now = 0.0) }
    } ?: return target
    val current = androidx.compose.runtime.remember(timeline) { androidx.compose.runtime.mutableStateOf(target) }
    androidx.compose.runtime.LaunchedEffect(timeline, target, reduced) {
        fun update(time: Long) {
            val now = time / 1_000_000.0
            timeline.update(target, now, reduced)
            current.value = timeline.sample(now)
        }
        androidx.compose.runtime.withFrameNanos(::update)
        var running = !reduced
        while (running) androidx.compose.runtime.withFrameNanos { time ->
            val now = time / 1_000_000.0
            current.value = timeline.sample(now)
            running = timeline.needsFrames(now)
        }
    }
    return if (reduced) target else current.value
}
