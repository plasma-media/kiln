package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign

val LocalKilnLeaving = compositionLocalOf { false }

private fun String?.length(): LayoutLength? {
    if (this == null) return null
    val trimmed = trim()
    if (trimmed.startsWith("calc(") && trimmed.endsWith(")")) {
        val inner = trimmed.removePrefix("calc(").removeSuffix(")").trim()
        var dp = 0.0
        var pct: Double? = null
        val parts = Regex("([+-]?\\s*[\\d.]+(?:px|%))").findAll(inner)
        for (match in parts) {
            val token = match.value.replace(" ", "")
            if (token.endsWith("%")) pct = (pct ?: 0.0) + (token.removeSuffix("%").toDoubleOrNull() ?: 0.0)
            else dp += token.removeSuffix("px").toDoubleOrNull() ?: 0.0
        }
        return LayoutLength(dp = dp, percent = pct)
    }
    return when {
        trimmed.endsWith("%") -> trimmed.removeSuffix("%").toDoubleOrNull()?.let { LayoutLength(percent = it) }
        else -> trimmed.removeSuffix("px").toDoubleOrNull()?.let { LayoutLength(dp = it) }
    }
}

private fun String?.number(default: Double = 0.0) = this?.trim()?.removeSuffix("px")?.toDoubleOrNull() ?: default
private val rgba = Regex("rgba?\\(([^)]+)\\)")

internal fun parseCssColor(raw: String?, default: Color): Color {
    if (raw == null) return default
    val value = raw.trim()
    if (value == "transparent") return Color.Transparent
    val channels = rgba.matchEntire(value)?.groupValues?.get(1)?.split(Regex("[, /]+"))?.mapNotNull { it.toFloatOrNull() }
    if (channels != null && channels.size in 3..4) return Color(
        (channels[0] / 255f).coerceIn(0f, 1f),
        (channels[1] / 255f).coerceIn(0f, 1f),
        (channels[2] / 255f).coerceIn(0f, 1f),
        channels.getOrElse(3) { 1f }.coerceIn(0f, 1f),
    )
    val hex = if (value.startsWith("#") && value.length == 9) "#" + value.takeLast(2) + value.substring(1, 7) else value
    return try { Color(android.graphics.Color.parseColor(hex)) } catch (_: IllegalArgumentException) { default }
}

private fun String?.color(default: Color): Color = parseCssColor(this, default)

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

private fun splitTopLevel(value: String, delimiter: Char = ','): List<String> {
    val result = mutableListOf<String>()
    var depth = 0
    var start = 0
    for (i in value.indices) {
        when (value[i]) {
            '(' -> depth++
            ')' -> if (depth > 0) depth--
            delimiter -> if (depth == 0) {
                result.add(value.substring(start, i).trim())
                start = i + 1
            }
        }
    }
    val tail = value.substring(start).trim()
    if (tail.isNotEmpty()) result.add(tail)
    return result
}

private fun splitWhitespaceTopLevel(value: String): List<String> {
    val result = mutableListOf<String>()
    var depth = 0
    var start = -1
    for (i in value.indices) {
        val c = value[i]
        if (c == '(') depth++
        else if (c == ')' && depth > 0) depth--
        if (depth == 0 && c.isWhitespace()) {
            if (start >= 0) {
                result.add(value.substring(start, i))
                start = -1
            }
        } else if (start < 0) {
            start = i
        }
    }
    if (start >= 0) result.add(value.substring(start))
    return result
}

internal fun parseShadows(raw: String?): List<KilnShadow> {
    if (raw == null || raw == "none") return emptyList()
    return splitTopLevel(raw, ',').mapNotNull { entry ->
        val tokens = splitWhitespaceTopLevel(entry)
        var inset = false
        var color = Color.Black
        val nums = mutableListOf<Float>()
        for (token in tokens) {
            when {
                token == "inset" -> inset = true
                token.startsWith("#") || token.startsWith("rgb") || token == "transparent" -> color = parseCssColor(token, Color.Black)
                else -> token.removeSuffix("px").toFloatOrNull()?.let(nums::add)
            }
        }
        if (nums.size < 2) null else KilnShadow(
            x = nums[0],
            y = nums[1],
            blur = nums.getOrElse(2) { 0f },
            spread = nums.getOrElse(3) { 0f },
            color = color,
            inset = inset,
        )
    }
}

internal fun parseTransform(raw: String?): List<KilnTransform> {
    if (raw == null || raw == "none") return emptyList()
    return splitWhitespaceTopLevel(raw).mapNotNull { fn ->
        val open = fn.indexOf('(')
        val close = fn.lastIndexOf(')')
        if (open <= 0 || close <= open) return@mapNotNull null
        val name = fn.substring(0, open).trim().lowercase()
        val args = splitTopLevel(fn.substring(open + 1, close), ',')
        when (name) {
            "translate" -> KilnTransform.Translate(
                args.getOrNull(0).length() ?: LayoutLength(),
                args.getOrNull(1).length() ?: LayoutLength(),
            )
            "translatex" -> KilnTransform.Translate(args.getOrNull(0).length() ?: LayoutLength(), LayoutLength())
            "translatey" -> KilnTransform.Translate(LayoutLength(), args.getOrNull(0).length() ?: LayoutLength())
            "scale" -> {
                val sx = args.getOrNull(0)?.toFloatOrNull() ?: 1f
                val sy = args.getOrNull(1)?.toFloatOrNull() ?: sx
                KilnTransform.Scale(sx, sy)
            }
            "scalex" -> KilnTransform.Scale(args.getOrNull(0)?.toFloatOrNull() ?: 1f, 1f)
            "scaley" -> KilnTransform.Scale(1f, args.getOrNull(0)?.toFloatOrNull() ?: 1f)
            "rotate" -> KilnTransform.Rotate(args.getOrNull(0)?.removeSuffix("deg")?.toFloatOrNull() ?: 0f)
            else -> null
        }
    }
}

internal fun parsePosition(raw: String?, default: KilnPosition = KilnPosition()): KilnPosition {
    if (raw == null) return default
    val parts = splitWhitespaceTopLevel(raw)
    fun axis(token: String?, isX: Boolean): LayoutLength = when (token) {
        "left", "top" -> LayoutLength(percent = 0.0)
        "center" -> LayoutLength(percent = 50.0)
        "right", "bottom" -> LayoutLength(percent = 100.0)
        else -> token.length() ?: if (isX) default.x else default.y
    }
    return KilnPosition(axis(parts.getOrNull(0), true), axis(parts.getOrNull(1) ?: parts.getOrNull(0), false))
}

internal fun parseFilters(raw: String?): List<KilnFilter> {
    if (raw == null || raw == "none") return emptyList()
    return splitWhitespaceTopLevel(raw).mapNotNull { fn ->
        val open = fn.indexOf('(')
        val close = fn.lastIndexOf(')')
        if (open <= 0 || close <= open) return@mapNotNull null
        val name = fn.substring(0, open).trim().lowercase()
        val arg = fn.substring(open + 1, close).trim()
        val value = if (arg.endsWith("%")) (arg.removeSuffix("%").toFloatOrNull() ?: 100f) / 100f else arg.toFloatOrNull() ?: 1f
        when (name) {
            "brightness" -> KilnFilter.Brightness(value)
            "saturate" -> KilnFilter.Saturate(value)
            else -> null
        }
    }
}

internal fun parseClipPolygon(raw: String?): List<KilnPosition> {
    if (raw == null || !raw.startsWith("polygon(") || !raw.endsWith(")")) return emptyList()
    val inner = raw.removePrefix("polygon(").removeSuffix(")")
    return splitTopLevel(inner, ',').mapNotNull { point ->
        val coords = splitWhitespaceTopLevel(point)
        if (coords.size < 2) null else KilnPosition(
            coords[0].length() ?: LayoutLength(),
            coords[1].length() ?: LayoutLength(),
        )
    }
}

internal fun parseLinearGradient(raw: String): KilnGradient.Linear? {
    val open = raw.indexOf('(')
    val close = raw.lastIndexOf(')')
    if (open <= 0 || close <= open) return null
    if (raw.substring(0, open).trim().lowercase() != "linear-gradient") return null
    val args = splitTopLevel(raw.substring(open + 1, close), ',')
    var angle = 180.0
    var startIdx = 0
    val first = args.firstOrNull()?.trim().orEmpty()
    if (first.endsWith("deg")) {
        angle = first.removeSuffix("deg").toDoubleOrNull() ?: 180.0
        startIdx = 1
    } else if (first.startsWith("to ")) {
        angle = when (first) {
            "to top" -> 0.0
            "to right" -> 90.0
            "to bottom" -> 180.0
            "to left" -> 270.0
            "to top right", "to right top" -> 45.0
            "to bottom right", "to right bottom" -> 135.0
            "to bottom left", "to left bottom" -> 225.0
            "to top left", "to left top" -> 315.0
            else -> 180.0
        }
        startIdx = 1
    }
    val stops = args.drop(startIdx).mapNotNull { stop ->
        val parts = splitWhitespaceTopLevel(stop)
        if (parts.isEmpty()) null else KilnGradientStop(
            parseCssColor(parts[0], Color.Transparent),
            parts.getOrNull(1).length(),
        )
    }
    return if (stops.size >= 2) KilnGradient.Linear(angle, stops) else null
}

internal fun parseMaskImage(raw: String?): KilnGradient.Linear? {
    if (raw == null || raw == "none") return null
    return parseLinearGradient(raw.trim())
}

internal fun parseBackgrounds(values: Map<String, String>): List<KilnBackground> {
    val raw = values["background-image"] ?: return emptyList()
    if (raw == "none") return emptyList()
    val images = splitTopLevel(raw, ',')
    val positions = values["background-position"]?.let { splitTopLevel(it, ',') }.orEmpty()
    val sizes = values["background-size"]?.let { splitTopLevel(it, ',') }.orEmpty()
    val repeats = values["background-repeat"]?.let { splitTopLevel(it, ',') }.orEmpty()
    return images.mapIndexedNotNull { idx, img ->
        val open = img.indexOf('(')
        val close = img.lastIndexOf(')')
        if (open <= 0 || close <= open) return@mapIndexedNotNull null
        val kind = img.substring(0, open).trim().lowercase()
        val args = splitTopLevel(img.substring(open + 1, close), ',')
        fun parseStops(items: List<String>): List<KilnGradientStop> = items.mapNotNull { stop ->
            val parts = splitWhitespaceTopLevel(stop)
            if (parts.isEmpty()) null else KilnGradientStop(
                parseCssColor(parts[0], Color.Transparent),
                parts.getOrNull(1).length(),
            )
        }
        val gradient: KilnGradient? = when (kind) {
            "linear-gradient" -> {
                var angle = 180.0
                var startIdx = 0
                val first = args.firstOrNull()?.trim().orEmpty()
                if (first.endsWith("deg")) {
                    angle = first.removeSuffix("deg").toDoubleOrNull() ?: 180.0
                    startIdx = 1
                } else if (first.startsWith("to ")) {
                    angle = when (first) {
                        "to top" -> 0.0
                        "to right" -> 90.0
                        "to bottom" -> 180.0
                        "to left" -> 270.0
                        "to top right", "to right top" -> 45.0
                        "to bottom right", "to right bottom" -> 135.0
                        "to bottom left", "to left bottom" -> 225.0
                        "to top left", "to left top" -> 315.0
                        else -> 180.0
                    }
                    startIdx = 1
                }
                val stops = parseStops(args.drop(startIdx))
                if (stops.size >= 2) KilnGradient.Linear(angle, stops) else null
            }
            "radial-gradient" -> {
                val first = args.firstOrNull()?.trim().orEmpty()
                val hasPreamble = first.contains("circle") || first.contains("ellipse") || first.contains("at ")
                val circle = first.contains("circle")
                val center = if (first.contains("at ")) parsePosition(first.substringAfter("at ").trim()) else KilnPosition()
                val stops = parseStops(if (hasPreamble) args.drop(1) else args)
                if (stops.size >= 2) KilnGradient.Radial(center = center, circle = circle, stops = stops) else null
            }
            else -> null
        }
        gradient?.let {
            val pos = positions.getOrNull(idx % positions.size.coerceAtLeast(1))
                ?.let { p -> parsePosition(p, KilnPosition(LayoutLength(), LayoutLength())) }
                ?: KilnPosition(LayoutLength(), LayoutLength())
            val sizeParts = sizes.getOrNull(idx % sizes.size.coerceAtLeast(1))
                ?.takeIf { it != "auto" && it != "cover" && it != "contain" }
                ?.let(::splitWhitespaceTopLevel)
            val repeat = repeats.getOrNull(idx % repeats.size.coerceAtLeast(1)) != "no-repeat"
            KilnBackground(
                gradient = it,
                position = pos,
                width = sizeParts?.getOrNull(0).length(),
                height = sizeParts?.getOrNull(1)?.length() ?: sizeParts?.getOrNull(0).length(),
                repeat = repeat,
            )
        }
    }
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
    backgrounds = parseBackgrounds(values),
    borders = edges { KilnBorder(values["border-$it-color"].color(Color.Black),
        if (values["border-$it-style"] == "dashed") KilnBorderStyle.Dashed else KilnBorderStyle.Solid) },
    radius = KilnCorners(
        values["border-top-left-radius"].length() ?: LayoutLength(),
        values["border-top-right-radius"].length() ?: LayoutLength(),
        values["border-bottom-right-radius"].length() ?: LayoutLength(),
        values["border-bottom-left-radius"].length() ?: LayoutLength(),
    ),
    shadows = parseShadows(values["box-shadow"]),
    opacity = values["opacity"].number(1.0).toFloat(),
    transform = parseTransform(values["transform"]),
    transformOrigin = parsePosition(values["transform-origin"]),
    filters = parseFilters(values["filter"]),
    clipPolygon = parseClipPolygon(values["clip-path"]),
    maskImage = parseMaskImage(values["mask-image"]),
)

internal fun textStyle(text: KilnText, values: Map<String, String>) = text.copy(
    size = values["font-size"].number(text.size.toDouble()).toFloat(),
    weight = values["font-weight"]?.toIntOrNull() ?: text.weight,
    color = values["color"].color(text.color),
    lineHeight = values["line-height"].length()?.dp?.toFloat() ?: text.lineHeight,
    letterSpacing = values["letter-spacing"].number(text.letterSpacing.toDouble()).toFloat(),
    align = when (values["text-align"]) {
        "center" -> TextAlign.Center
        "end", "right" -> TextAlign.End
        "start", "left" -> TextAlign.Start
        else -> text.align
    },
    maxLines = values["max-lines"]?.toIntOrNull() ?: text.maxLines,
    ellipsis = if (values.containsKey("text-overflow")) values["text-overflow"] == "ellipsis" else text.ellipsis,
    whiteSpace = when (values["white-space"]) {
        "nowrap" -> KilnWhiteSpace.Nowrap
        "pre-line" -> KilnWhiteSpace.PreLine
        "normal" -> KilnWhiteSpace.Normal
        else -> text.whiteSpace
    },
    wordBreak = when (values["word-break"]) {
        "break-all" -> KilnWordBreak.BreakAll
        "keep-all" -> KilnWordBreak.KeepAll
        "normal" -> KilnWordBreak.Normal
        else -> text.wordBreak
    },
    wrapAnywhere = when (values["overflow-wrap"]) {
        "anywhere", "break-word" -> true
        "normal" -> false
        else -> text.wrapAnywhere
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

private val widthLonghand = KilnLonghand({ it.layout.width }, { frame, value -> frame.copy(layout = frame.layout.copy(width = value)) }, ::nullableLength)
private val heightLonghand = KilnLonghand({ it.layout.height }, { frame, value -> frame.copy(layout = frame.layout.copy(height = value)) }, ::nullableLength)
private val opacityLonghand = KilnLonghand({ it.paint.opacity }, { frame, value -> frame.copy(paint = frame.paint.copy(opacity = value)) },
    { from, to, progress -> interpolateNumber(from.toDouble(), to.toDouble(), progress).toFloat() })
private val backgroundLonghand = KilnLonghand({ it.paint.background }, { frame, value -> frame.copy(paint = frame.paint.copy(background = value)) }, ::interpolateColor)
private val transformLonghand = KilnLonghand({ it.paint.transform }, { frame, value -> frame.copy(paint = frame.paint.copy(transform = value)) },
    { from, to, progress -> runCatching { interpolateTransform(from, to, progress) }.getOrElse { if (progress < 0.5) from else to } })
private val transitionLonghands: Map<String, KilnLonghand<*>> = mapOf(
    "width" to widthLonghand,
    "height" to heightLonghand,
    "opacity" to opacityLonghand,
    "background-color" to backgroundLonghand,
    "transform" to transformLonghand,
)

private fun transitionValues(value: String) = value.split(Regex(",(?![^()]*\\))")).map(String::trim)

private fun parseAnimationDirection(raw: String): KilnAnimationDirection = when (raw) {
    "reverse" -> KilnAnimationDirection.Reverse
    "alternate" -> KilnAnimationDirection.Alternate
    "alternate-reverse" -> KilnAnimationDirection.AlternateReverse
    else -> KilnAnimationDirection.Normal
}

private fun parseAnimationFill(raw: String): KilnAnimationFill = when (raw) {
    "forwards" -> KilnAnimationFill.Forwards
    "backwards" -> KilnAnimationFill.Backwards
    "both" -> KilnAnimationFill.Both
    else -> KilnAnimationFill.None
}

private fun buildKeyframeBindings(
    underlying: KilnStyleFrame,
    values: Map<String, String>,
    keyframes: Map<String, List<Pair<Double, Map<String, String>>>>,
): List<KilnAnimationBinding<*>> {
    val names = values["animation-name"]?.let(::transitionValues)?.filter { it != "none" && it.isNotEmpty() }.orEmpty()
    if (names.isEmpty()) return emptyList()
    val durations = transitionValues(values["animation-duration"] ?: "0ms")
    val delays = transitionValues(values["animation-delay"] ?: "0ms")
    val easings = transitionValues(values["animation-timing-function"] ?: "ease")
    val iterations = transitionValues(values["animation-iteration-count"] ?: "1")
    val directions = transitionValues(values["animation-direction"] ?: "normal")
    val fills = transitionValues(values["animation-fill-mode"] ?: "none")
    val playStates = transitionValues(values["animation-play-state"] ?: "running")

    return buildList {
        names.forEachIndexed { idx, name ->
            val frames = keyframes[name] ?: return@forEachIndexed
            val timing = KilnTiming(
                duration = time(durations[idx % durations.size]),
                delay = time(delays[idx % delays.size]),
                easing = ease(easings[idx % easings.size]),
            )
            val iterStr = iterations[idx % iterations.size]
            val iter = if (iterStr == "infinite") Double.POSITIVE_INFINITY else (iterStr.toDoubleOrNull() ?: 1.0)
            val dir = parseAnimationDirection(directions[idx % directions.size])
            val fill = parseAnimationFill(fills[idx % fills.size])
            val paused = playStates[idx % playStates.size] == "paused"

            fun <T> bindIfPresent(prop: String, longhand: KilnLonghand<T>, parse: (String) -> T) {
                val propFrames = frames.mapNotNull { (offset, decls) -> decls[prop]?.let { offset to parse(it) } }.toMap()
                if (propFrames.isNotEmpty()) {
                    add(longhand.animation(underlying, propFrames, timing, iter, dir, fill).also { it.paused = paused })
                }
            }
            bindIfPresent("opacity", opacityLonghand) { it.number(1.0).toFloat() }
            bindIfPresent("background-color", backgroundLonghand) { parseCssColor(it, Color.Transparent) }
            bindIfPresent("width", widthLonghand) { it.length() }
            bindIfPresent("height", heightLonghand) { it.length() }
            bindIfPresent("transform", transformLonghand) { parseTransform(it) }
        }
    }
}

/** Computes total finite exit duration (ms) for a leaving node from its CSS rules. */
internal fun exitDurationMs(values: Map<String, String>): Double {
    var maxMs = 0.0
    val props = values["transition-property"]?.let(::transitionValues)?.filter { it != "none" }.orEmpty()
    if (props.isNotEmpty()) {
        val durs = transitionValues(values["transition-duration"] ?: "0ms")
        val dels = transitionValues(values["transition-delay"] ?: "0ms")
        props.forEachIndexed { idx, _ ->
            val total = time(durs[idx % durs.size]) + time(dels[idx % dels.size])
            if (total > maxMs) maxMs = total
        }
    }
    val anims = values["animation-name"]?.let(::transitionValues)?.filter { it != "none" && it.isNotEmpty() }.orEmpty()
    if (anims.isNotEmpty()) {
        val durs = transitionValues(values["animation-duration"] ?: "0ms")
        val dels = transitionValues(values["animation-delay"] ?: "0ms")
        val iters = transitionValues(values["animation-iteration-count"] ?: "1")
        anims.forEachIndexed { idx, _ ->
            val count = iters[idx % iters.size].toDoubleOrNull() ?: 1.0
            val total = time(dels[idx % dels.size]) + time(durs[idx % durs.size]) * count
            if (total.isFinite() && total > maxMs) maxMs = total
        }
    }
    return maxMs
}

@Composable
internal fun uiAnimatedStyle(
    target: KilnStyleFrame,
    values: Map<String, String>,
    reduced: Boolean,
    starting: KilnStyleFrame? = null,
    keyframes: Map<String, List<Pair<Double, Map<String, String>>>> = emptyMap(),
): KilnStyleFrame {
    val properties = values["transition-property"]?.let(::transitionValues)?.filter { it != "none" }.orEmpty()
    val durations = transitionValues(values["transition-duration"] ?: "0ms")
    val delays = transitionValues(values["transition-delay"] ?: "0ms")
    val timingFunctions = transitionValues(values["transition-timing-function"] ?: "ease")
    val animName = values["animation-name"]
    val animDuration = values["animation-duration"]
    val animPlayState = values["animation-play-state"]

    val timeline = remember(properties, durations, delays, timingFunctions, animName, animDuration, animPlayState, keyframes) {
        val timings = buildMap {
            properties.forEachIndexed { index, property ->
                val timing = KilnTiming(time(durations[index % durations.size]), time(delays[index % delays.size]),
                    ease(timingFunctions[index % timingFunctions.size]))
                for (key in if (property == "all") transitionLonghands.keys else listOf(property)) {
                    transitionLonghands[key]?.let { put(key, it.transition(timing)) }
                }
            }
        }
        val animations = buildKeyframeBindings(target, values, keyframes)
        if (timings.isEmpty() && animations.isEmpty()) null
        else KilnAnimatedStyle(
            initial = target,
            transitions = timings.values.toList(),
            animations = animations,
            starting = starting,
            now = 0.0,
            reducedMotion = reduced,
        )
    } ?: return target
    val current = remember(timeline) { mutableStateOf(timeline.sample(0.0)) }
    LaunchedEffect(timeline, target, reduced) {
        fun update(time: Long) {
            val now = time / 1_000_000.0
            timeline.update(target, now, reduced)
            current.value = timeline.sample(now)
        }
        withFrameNanos(::update)
        var running = !reduced
        while (running) withFrameNanos { time ->
            val now = time / 1_000_000.0
            current.value = timeline.sample(now)
            running = timeline.needsFrames(now)
        }
    }
    return if (reduced) target else current.value
}
