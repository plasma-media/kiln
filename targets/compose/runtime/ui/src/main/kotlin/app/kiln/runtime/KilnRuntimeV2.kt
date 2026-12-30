package app.kiln.runtime

import kotlinx.coroutines.launch
import kotlinx.coroutines.Job
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.positionInRoot
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.animation.animateColor
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.hoverable
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.offset
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.movableContentOf
import androidx.compose.runtime.Stable
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraintsScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.gestures.ScrollableDefaults
import androidx.compose.foundation.gestures.snapping.SnapLayoutInfoProvider
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.layout.LazyLayoutCacheWindow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.zIndex
import app.kiln.logic.kilnToString
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorProducer
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.layout.layout
import kotlin.math.roundToInt
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.constrainHeight
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged

val KilnEase: Easing = CubicBezierEasing(0.25f, 0.1f, 0.25f, 1.0f)
val KilnEaseIn: Easing = CubicBezierEasing(0.42f, 0.0f, 1.0f, 1.0f)
val KilnEaseOut: Easing = CubicBezierEasing(0.0f, 0.0f, 0.58f, 1.0f)
val KilnEaseInOut: Easing = CubicBezierEasing(0.42f, 0.0f, 0.58f, 1.0f)

val LocalKilnFontFamily = staticCompositionLocalOf<FontFamily?> { null }
val LocalKilnReducedMotion = compositionLocalOf { false }
internal val LocalKilnRecompositionObserver = staticCompositionLocalOf<((String) -> Unit)?> { null }

@Immutable
data class KilnFontAsset(
    val assetPath: String,
    val weight: Int = 400,
    val italic: Boolean = false,
    val contentHeight: Float = InterContentHeight,
)

val LocalKilnCustomFonts = staticCompositionLocalOf<Map<String, List<KilnFontAsset>>> { emptyMap() }

private val kilnCustomFontCache = java.util.WeakHashMap<android.content.res.AssetManager, MutableMap<String, FontFamily>>()
private val kilnFontContentHeights = java.util.WeakHashMap<FontFamily, Float>()

internal fun kilnFontContentHeight(fontFamily: FontFamily?): Float {
    if (fontFamily == null) return InterContentHeight
    return synchronized(kilnFontContentHeights) { kilnFontContentHeights[fontFamily] } ?: InterContentHeight
}

@Composable
fun rememberKilnCustomFontFamily(name: String, fonts: Map<String, List<KilnFontAsset>>): FontFamily {
    val key = name.lowercase()
    val specs = fonts[key]
        ?: throw IllegalStateException("Kiln font \"$name\" is not registered in LocalKilnCustomFonts.")
    val assets = LocalContext.current.assets
    return remember(assets, key, specs) {
        synchronized(kilnCustomFontCache) {
            val perAssets = kilnCustomFontCache.getOrPut(assets) { HashMap() }
            perAssets.getOrPut(key) {
                for (spec in specs) {
                    try {
                        assets.open(spec.assetPath).use {}
                    } catch (e: java.io.IOException) {
                        throw IllegalStateException("Kiln font \"$name\" failed to load asset \"${spec.assetPath}\".", e)
                    }
                }
                val family = FontFamily(
                    specs.map { spec ->
                        Font(
                            path = spec.assetPath,
                            assetManager = assets,
                            weight = FontWeight(spec.weight),
                            style = if (spec.italic) FontStyle.Italic else FontStyle.Normal,
                        )
                    },
                )
                synchronized(kilnFontContentHeights) {
                    kilnFontContentHeights[family] = specs.firstOrNull()?.contentHeight ?: InterContentHeight
                }
                family
            }
        }
    }
}

/**
 * The inherited CSS properties as computed values. Elements which declare one provide it through
 * [LocalKilnTextStyle]; only the texts which read the local recompose when it changes.
 */
@Immutable
data class KilnInheritedTextStyle(
    val color: Color = Color(0xFFF4F3F8),
    val fontSizeSp: Float = 16f,
    val fontWeight: Int = 400,
    val italic: Boolean = false,
    /** `line-height` as a length or a factor of the font size; neither is `normal`. */
    val lineHeightSp: Float? = null,
    val lineHeightFactor: Float? = null,
    val letterSpacingSp: Float = 0f,
    val textAlign: TextAlign? = null,
    val uppercase: Boolean = false,
    val tabular: Boolean = false,
    val underline: Boolean = false,
    val nowrap: Boolean = false,
    val preLine: Boolean = false,
    val lineBreak: LineBreak? = null,
    /** `visibility: hidden` of an ancestor: not painted by it, and not focusable here. */
    val hidden: Boolean = false,
    /** `overflow-wrap: anywhere` and `word-break: break-all`: a word may be broken. */
    val anywhere: Boolean = false,
    val breakAll: Boolean = false,
    /** Custom `@font-face` family name, or empty string for default Inter. */
    val fontFamilyName: String? = null,
    /** `caret-color`; unspecified is `auto`, the text colour of the field itself. */
    val caretColor: Color = Color.Unspecified,
    /** A themed `color`, as computed by the element which declared it; [color] is then not used. */
    val themed: ColorProducer? = null,
) {
    /** The colour as a value, for what cannot take a producer. Reading it in composition recomposes. */
    val paint: Color get() = themed?.invoke() ?: color
}

val LocalKilnTextStyle = compositionLocalOf { KilnInheritedTextStyle() }

/** The inherited values of an element: those it declares over those of its parent. */
@Composable
fun kilnInherit(
    color: Color? = null,
    fontSizeSp: Float? = null,
    fontSizeEm: Float? = null,
    fontWeight: Int? = null,
    italic: Boolean? = null,
    lineHeightSp: Float? = null,
    lineHeightFactor: Float? = null,
    lineHeightEm: Float? = null,
    lineHeightNormal: Boolean? = null,
    letterSpacingSp: Float? = null,
    letterSpacingEm: Float? = null,
    textAlign: TextAlign? = null,
    tabular: Boolean? = null,
    lineBreak: LineBreak? = null,
    underline: Boolean? = null,
    preLine: Boolean? = null,
    nowrap: Boolean? = null,
    uppercase: Boolean? = null,
    hidden: Boolean? = null,
    anywhere: Boolean? = null,
    breakAll: Boolean? = null,
    fontFamilyName: String? = null,
    caretColor: Color? = null,
    themed: ColorProducer? = null,
): KilnInheritedTextStyle {
    val parent = LocalKilnTextStyle.current
    val size = fontSizeSp ?: fontSizeEm?.let { it * parent.fontSizeSp } ?: parent.fontSizeSp
    val ownLine = lineHeightSp != null || lineHeightFactor != null || lineHeightEm != null || lineHeightNormal == true
    return parent.copy(
        caretColor = caretColor ?: parent.caretColor,
        color = color ?: parent.color,
        themed = themed ?: if (color != null) null else parent.themed,
        fontSizeSp = size,
        fontWeight = fontWeight ?: parent.fontWeight,
        italic = italic ?: parent.italic,
        lineHeightSp = if (ownLine) lineHeightSp ?: lineHeightEm?.let { it * size } else parent.lineHeightSp,
        lineHeightFactor = if (ownLine) lineHeightFactor else parent.lineHeightFactor,
        letterSpacingSp = letterSpacingSp ?: letterSpacingEm?.let { it * size } ?: parent.letterSpacingSp,
        textAlign = textAlign ?: parent.textAlign,
        tabular = tabular ?: parent.tabular,
        lineBreak = lineBreak ?: parent.lineBreak,
        underline = parent.underline || underline == true,
        preLine = preLine ?: parent.preLine,
        nowrap = nowrap ?: parent.nowrap,
        uppercase = uppercase ?: parent.uppercase,
        hidden = parent.hidden || hidden == true,
        anywhere = anywhere ?: parent.anywhere,
        breakAll = breakAll ?: parent.breakAll,
        fontFamilyName = fontFamilyName ?: parent.fontFamilyName,
    )
}

/** Ascent plus descent of Inter, as a factor of the font size. */
private const val InterContentHeight = 1.21f

/**
 * CSS gives a line box lower than the font exactly `line-height`, with the glyphs sticking out
 * equally above and below; Compose keeps the first and the last line as high as the font.
 */
fun Modifier.kilnLineBox(style: TextStyle): Modifier {
    val line = style.lineHeight
    val font = style.fontSize
    val contentHeight = kilnFontContentHeight(style.fontFamily)
    if (!line.isSp || !font.isSp || line.value >= font.value * contentHeight) return this
    return layout { measurable, constraints ->
        // Unbounded: a parent which took our reported height must not clip the text a second time.
        val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity))
        val extra = (font.toPx() * contentHeight - line.toPx()).roundToInt()
        val height = constraints.constrainHeight((placeable.height - extra).coerceAtLeast(0))
        layout(placeable.width, height) { placeable.place(0, -extra / 2) }
    }
}

/** CSS white space processing and `text-transform` with the values a text does not declare. */
@Composable
fun kilnText(value: String, preLine: Boolean? = null, uppercase: Boolean? = null): String {
    val inherited = LocalKilnTextStyle.current
    val lines = preLine ?: inherited.preLine
    val upper = uppercase ?: inherited.uppercase
    return remember(value, lines, upper) { kilnCollapseWhitespace(value, lines, upper) }
}

@Composable
fun rememberKilnFontFamily(): FontFamily {
    val inherited = LocalKilnFontFamily.current
    if (inherited != null) return inherited
    val assets = LocalContext.current.assets
    return remember(assets) {
        FontFamily(
            Font("inter/inter_regular.ttf", assets, FontWeight.Normal),
            Font("inter/inter_medium.ttf", assets, FontWeight.Medium),
            Font("inter/inter_semibold.ttf", assets, FontWeight.SemiBold),
            Font("inter/inter_bold.ttf", assets, FontWeight.Bold),
        )
    }
}

private val kilnCollapsibleWs = Regex("[ \\t\\r\\n\\u000c]+")
private val kilnLineBreaks = Regex("\\r\\n?|\\n")

fun kilnCollapseWhitespace(value: String, preLine: Boolean = false, uppercase: Boolean = false): String {
    if (!preLine && !uppercase && !kilnNeedsCollapse(value)) return value
    val collapsed = if (preLine) {
        value.split(kilnLineBreaks).joinToString("\n") { it.replace(kilnCollapsibleWs, " ").trim(' ') }
    } else {
        value.replace(kilnCollapsibleWs, " ").trim(' ')
    }
    return if (uppercase) collapsed.uppercase() else collapsed
}

/** Whether `white-space: normal` changes the text: most texts are left as they are, without a regex. */
private fun kilnNeedsCollapse(value: String): Boolean {
    var space = true
    for (c in value) {
        if (c == '\t' || c == '\r' || c == '\n' || c == '\u000c' || c == ' ' && space) return true
        space = c == ' '
    }
    return space && value.isNotEmpty()
}

fun kilnTextValue(value: Any?): String = when (value) {
    null, is Boolean, Unit -> ""
    else -> kilnToString(value)
}

fun kilnFloorPxDp(dpValue: Double, density: Float): Dp =
    (floor(dpValue * density.toDouble()) / density.toDouble()).dp

fun Double?.kilnPct(pct: Double, dp: Double): Double? = this?.let { it * pct + dp }
/**
 * `calc(dp + pct)` of a value in motion. A parent size which is unknown makes it `auto`, as in the
 * browser, unless the percentage part is zero: then it is the length it rests at.
 */
fun Double?.kilnCalc(pct: Double, dp: Double): Double? = if (this != null) this * pct + dp else dp.takeIf { pct == 0.0 }

/** [kilnCalc] across a list, where only the layout knows the size the percentage is of. */
fun Modifier.kilnCalcWidth(pct: Double, dp: Double): Modifier = layout { measurable, constraints ->
    val basis = if (constraints.hasBoundedWidth) constraints.maxWidth.toDouble() / density else null
    val size = basis.kilnCalc(pct, dp)?.let { (it * density).roundToInt().coerceAtLeast(0) }
    val placeable = measurable.measure(if (size == null) constraints else constraints.copy(
        minWidth = constraints.constrainWidth(size), maxWidth = constraints.constrainWidth(size),
    ))
    layout(placeable.width, placeable.height) { placeable.placeRelative(0, 0) }
}

fun Modifier.kilnCalcHeight(pct: Double, dp: Double): Modifier = layout { measurable, constraints ->
    val basis = if (constraints.hasBoundedHeight) constraints.maxHeight.toDouble() / density else null
    val size = basis.kilnCalc(pct, dp)?.let { (it * density).roundToInt().coerceAtLeast(0) }
    val placeable = measurable.measure(if (size == null) constraints else constraints.copy(
        minHeight = constraints.constrainHeight(size), maxHeight = constraints.constrainHeight(size),
    ))
    layout(placeable.width, placeable.height) { placeable.placeRelative(0, 0) }
}

/**
 * An absolute component root in motion inside a slot which holds its target: moved by [x] and [y] dp,
 * and of the running size. [atEndX]: it is anchored at `right`, so it keeps that edge.
 */
fun Modifier.kilnAbsoluteMotion(
    x: Double = 0.0,
    y: Double = 0.0,
    width: Double? = null,
    height: Double? = null,
    growWidth: Double = 0.0,
    growHeight: Double = 0.0,
    atEndX: Boolean = false,
    atEndY: Boolean = false,
): Modifier = layout { measurable, constraints ->
    fun size(given: Double?, grow: Double, max: Int): Int? = when {
        given != null -> (given * density).roundToInt().coerceAtLeast(0)
        grow != 0.0 && max != Constraints.Infinity -> (max + grow * density).roundToInt().coerceAtLeast(0)
        else -> null
    }
    val w = size(width, growWidth, constraints.maxWidth)
    val h = size(height, growHeight, constraints.maxHeight)
    val placeable = measurable.measure(Constraints(
        minWidth = w ?: constraints.minWidth, maxWidth = w ?: constraints.maxWidth,
        minHeight = h ?: constraints.minHeight, maxHeight = h ?: constraints.maxHeight,
    ))
    val outerWidth = constraints.constrainWidth(placeable.width)
    val outerHeight = constraints.constrainHeight(placeable.height)
    layout(outerWidth, outerHeight) {
        placeable.place(
            (if (atEndX) outerWidth - placeable.width else 0) + (x * density).roundToInt(),
            (if (atEndY) outerHeight - placeable.height else 0) + (y * density).roundToInt(),
        )
    }
}

fun Double?.kilnOuter(contentBox: Boolean, edge: Double): Double? =
    this?.let { if (contentBox) it.coerceAtLeast(0.0) + edge else max(it, edge) }
fun Double?.kilnClamp(min: Double?, max: Double?, floorEdge: Double): Double? =
    this?.coerceIn(min ?: floorEdge, max ?: Double.POSITIVE_INFINITY)
fun Double?.kilnSub(edge: Double): Double? = this?.let { (it - edge).coerceAtLeast(0.0) }
fun Double?.kilnAdd(other: Double): Double? = this?.let { it + other }
fun Double?.kilnRatio(ratio: Double, deriveWidth: Boolean, contentBox: Boolean, ownEdge: Double, otherEdge: Double): Double? =
    this?.let { outer ->
        val inner = if (!contentBox) outer else (outer - otherEdge).coerceAtLeast(0.0)
        val raw = if (deriveWidth) inner * ratio else inner / ratio
        if (!contentBox) max(raw, ownEdge) else raw.coerceAtLeast(0.0) + ownEdge
    }

@Composable
fun kilnIsFocusVisible(focused: Boolean, id: String? = null): Boolean {
    if (!focused) return false
    val host = LocalKilnUiFocus.current ?: return true
    val isTarget = id != null && host.targets.containsKey(id)
    return !isTarget || host.controller.focusVisible
}

/** The focus of the screen for [kilnFocusVisible], taken by a composition which does not ask it anything. */
@Composable
fun kilnFocusHost(): KilnUiFocus? = LocalKilnUiFocus.current

/** [kilnIsFocusVisible] for a draw or layer block: whatever it reads is read where it is painted. */
fun kilnFocusVisible(focused: Boolean, host: KilnUiFocus?, id: String? = null): Boolean =
    focused && (host == null || id == null || !host.targets.containsKey(id) || host.controller.focusVisible)

/** `z-index` which a state changes: read at placement, the composition stays. */
fun Modifier.kilnZIndex(z: () -> Float): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, placeable.height) { placeable.place(0, 0, z()) }
}

/**
 * [kilnIsFocusVisible] for a reader below (`.a:focus-visible .b`): [focused] is read by that reader, so
 * the element itself composes nothing when its focus moves.
 */
@Composable
fun kilnFocusVisibleState(focused: () -> Boolean, id: String? = null): State<Boolean> {
    val host = LocalKilnUiFocus.current
    val latestId = rememberUpdatedState(id)
    return remember(host) {
        derivedStateOf {
            focused() && (host == null || latestId.value.let { it == null || !host.targets.containsKey(it) } ||
                host.controller.focusVisible)
        }
    }
}

/** `:focus-within`: whether the element or anything below it has the focus. */
fun Modifier.kilnFocusWithin(onChange: (Boolean) -> Unit): Modifier = onFocusChanged { onChange(it.hasFocus) }

/** `declared` bits of [kilnMergeTextStyle], as the compiler emits them. */
private const val TextColor = 1
private const val TextSize = 2
private const val TextWeight = 4
private const val TextItalic = 8
private const val TextLineHeight = 16
private const val TextLetterSpacing = 32
private const val TextAlignBit = 64
private const val TextTabular = 128
private const val TextLineBreak = 256
private const val TextUnderline = 512

/** The style of a text: [base] holds what it declares, everything else is inherited. */
@Composable
fun kilnMergeTextStyle(
    base: TextStyle,
    declared: Int = 0,
    sizeEm: Float? = null,
    lineHeightEm: Float? = null,
    letterSpacingEm: Float? = null,
    fontFamilyName: String? = null,
): TextStyle {
    val ff = LocalKilnFontFamily.current
    val inherited = LocalKilnTextStyle.current
    val activeFamilyName = fontFamilyName ?: inherited.fontFamilyName
    val customFonts = LocalKilnCustomFonts.current
    val customFf = if (!activeFamilyName.isNullOrEmpty()) rememberKilnCustomFontFamily(activeFamilyName, customFonts) else null
    val resolvedFf = customFf ?: ff ?: base.fontFamily
    return remember(base, declared, sizeEm, lineHeightEm, letterSpacingEm, inherited, resolvedFf) {
        fun own(bit: Int) = declared and bit != 0
        val size = when {
            sizeEm != null -> (sizeEm * inherited.fontSizeSp).sp
            own(TextSize) -> base.fontSize
            else -> inherited.fontSizeSp.sp
        }
        val lineHeight = when {
            lineHeightEm != null -> (lineHeightEm * size.value).sp
            own(TextLineHeight) -> base.lineHeight
            inherited.lineHeightSp != null -> inherited.lineHeightSp.sp
            inherited.lineHeightFactor != null -> (inherited.lineHeightFactor * size.value).sp
            else -> TextUnit.Unspecified
        }
        val italic = !own(TextItalic) && inherited.italic
        base.copy(
            fontFamily = resolvedFf,
            color = if (own(TextColor)) base.color else inherited.color,
            fontSize = size,
            fontWeight = if (own(TextWeight)) base.fontWeight else FontWeight(inherited.fontWeight),
            fontStyle = if (italic) FontStyle.Italic else base.fontStyle,
            fontSynthesis = FontSynthesis.Style,
            lineHeight = lineHeight,
            lineHeightStyle = if (lineHeight != TextUnit.Unspecified) KilnDefaultLineHeightStyle else base.lineHeightStyle,
            letterSpacing = when {
                letterSpacingEm != null -> (letterSpacingEm * size.value).sp
                own(TextLetterSpacing) -> base.letterSpacing
                inherited.letterSpacingSp != 0f -> inherited.letterSpacingSp.sp
                else -> base.letterSpacing
            },
            textAlign = if (own(TextAlignBit)) base.textAlign else inherited.textAlign ?: base.textAlign,
            fontFeatureSettings = if (!own(TextTabular) && inherited.tabular) "tnum" else base.fontFeatureSettings,
            lineBreak = if (own(TextLineBreak)) base.lineBreak else inherited.lineBreak ?: base.lineBreak,
            textDecoration = if (!own(TextUnderline) && inherited.underline) TextDecoration.Underline else base.textDecoration,
        )
    }
}

/**
 * The caret after a field takes `value` instead of what was typed: it stays when the text before it
 * is unchanged, otherwise as many characters stay after it. `Input` on the web does the same.
 */
private fun kilnRestoredCaret(typed: String, value: String, caret: Int): Int =
    if (value.startsWith(typed.substring(0, caret))) caret
    else (value.length - (typed.length - caret)).coerceAtLeast(0)

@Composable
fun KilnInput(
    value: String?,
    onInput: ((String) -> Unit)? = null,
    onSubmit: ((String) -> Unit)? = null,
    placeholder: String? = null,
    disabled: Boolean = false,
    id: String? = null,
    modifier: Modifier = Modifier,
    interactionSource: MutableInteractionSource? = null,
    onFocusChange: ((Boolean) -> Unit)? = null,
    textStyle: TextStyle = TextStyle.Default,
    placeholderColor: Color = Color(0xFF757575),
    placeholderOpacity: Float = 1f,
    onFocus: (() -> Unit)? = null,
    onBlur: (() -> Unit)? = null,
    ref: ((KilnElementRef) -> Unit)? = null,
    caretColor: Color? = null,
) {
    val leaving = LocalKilnLeaving.current
    val interactive = !leaving && !disabled && !LocalKilnTextStyle.current.hidden
    val latestOnFocusChange by rememberUpdatedState(onFocusChange)
    var mod = if (id != null) modifier.testTag(id) else modifier
    val latestOnFocus by rememberUpdatedState(onFocus)
    val latestOnBlur by rememberUpdatedState(onBlur)
    val wasFocused = remember { BooleanArray(1) }
    // Only a change is an event: a field which never had focus is not blurred.
    mod = mod.onFocusChanged { state ->
        if (state.hasFocus == wasFocused[0]) return@onFocusChanged
        wasFocused[0] = state.hasFocus
        latestOnFocusChange?.invoke(state.hasFocus)
        if (state.hasFocus) latestOnFocus?.invoke() else latestOnBlur?.invoke()
    }
    mod = mod.kilnRef(ref)
    if (interactionSource != null && interactive) mod = mod.hoverable(interactionSource)
    val focusHost = LocalKilnUiFocus.current
    val target = if (!leaving && id != null) focusHost?.targets?.get(id) else null
    if (focusHost != null) mod = mod.kilnFocusEditor(focusHost.controller, target?.id)
    if (focusHost != null && target != null) {
        mod = mod.kilnFocusFieldPlace(focusHost, target.id)
        SideEffect {
            focusHost.change(target.id) { it.copy(disabled = !interactive, leaving = false) }
        }
    }
    val externalText = value.orEmpty()
    val textFieldState = rememberTextFieldState(initialText = externalText)
    val sync = remember(textFieldState) {
        object {
            var lastExternal: String = externalText
            var lastSyncedText: String = externalText
            /** `onInput` has run and the screen has not been composed with its writes yet. */
            var unsettled = false
            var settling: Job? = null
        }
    }
    val latestValue by rememberUpdatedState(value)
    val latestOnInput by rememberUpdatedState(onInput)
    val latestOnSubmit by rememberUpdatedState(onSubmit)
    val scope = rememberCoroutineScope()

    SideEffect {
        if (externalText != sync.lastExternal) {
            sync.lastExternal = externalText
            // A `value` composed before the last keystroke is stale: `settle` reads the one which answers it.
            val answering = value != null && onInput != null &&
                (sync.unsettled || textFieldState.text.toString() != sync.lastSyncedText)
            if (!answering) {
                sync.lastSyncedText = externalText
                if (textFieldState.text.toString() != externalText) {
                    textFieldState.setTextAndPlaceCursorAtEnd(externalText)
                }
            }
        }
    }

    // A controlled field shows `value`, also in the middle of a composed word, which ends then. An
    // accepted text is not touched, so the keyboard keeps its word.
    fun showValue() {
        val shown = latestValue ?: return
        if (latestOnInput == null) return
        val typed = textFieldState.text.toString()
        if (typed != sync.lastSyncedText || typed == shown) return
        val caret = kilnRestoredCaret(typed, shown, textFieldState.selection.end)
        sync.lastSyncedText = shown
        textFieldState.edit {
            replace(0, length, shown)
            selection = TextRange(caret)
        }
    }

    // Two frames: the first recomposes and lays out (lazy items compose there) with the writes of
    // the handler, so at the second `value` is its answer.
    suspend fun settle() {
        withFrameNanos {}
        withFrameNanos {}
        sync.unsettled = false
    }

    fun handle(text: String) {
        sync.lastSyncedText = text
        sync.unsettled = latestValue != null && latestOnInput != null
        latestOnInput?.invoke(text)
        // The setters queue their writes: apply them now, so the next frame composes the answer.
        if (sync.unsettled) kilnUi_flush()
    }

    LaunchedEffect(textFieldState) {
        // A field which comes back (a lazy item) restores its old text: `value` is newer.
        val shown = latestValue
        if (shown != null && latestOnInput != null && textFieldState.text.toString() != shown) {
            sync.lastSyncedText = shown
            textFieldState.setTextAndPlaceCursorAtEnd(shown)
        }
        snapshotFlow { textFieldState.text.toString() }.collect { current ->
            if (current != sync.lastSyncedText) {
                handle(current)
                sync.settling?.cancel()
                sync.settling = launch {
                    settle()
                    showValue()
                }
            }
        }
    }

    BasicTextField(
        state = textFieldState,
        modifier = mod,
        textStyle = textStyle,
        cursorBrush = SolidColor((caretColor ?: LocalKilnTextStyle.current.caretColor)
            .takeOrElse { textStyle.color.takeOrElse { Color.Black } }),
        interactionSource = interactionSource,
        enabled = interactive,
        lineLimits = TextFieldLineLimits.SingleLine,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        onKeyboardAction = {
            val typed = textFieldState.text.toString()
            val controlled = latestValue != null && latestOnInput != null
            if (controlled && (sync.unsettled || typed != sync.lastSyncedText)) {
                // `onSubmit` gets what the field shows once `value` has answered.
                scope.launch {
                    if (textFieldState.text.toString() != sync.lastSyncedText) handle(textFieldState.text.toString())
                    settle()
                    showValue()
                    latestOnSubmit?.invoke(textFieldState.text.toString())
                }
            } else {
                latestOnSubmit?.invoke(typed)
            }
        },
        decorator = { innerTextField ->
            Box {
                if (textFieldState.text.isEmpty() && placeholder != null) {
                    // The colour Chromium gives `::placeholder`, unless overridden.
                    val baseColor = if (placeholderColor == Color.Unspecified) textStyle.color else placeholderColor
                    val phColor = if (placeholderOpacity < 1f) baseColor.copy(alpha = baseColor.alpha * placeholderOpacity) else baseColor
                    BasicText(placeholder, style = textStyle.copy(color = phColor))
                }
                innerTextField()
            }
        },
    )
}

/**
 * `overflow-wrap: normal`: a word longer than the line stays whole and reaches past the box, which
 * keeps the width the parent gave it. Compose would break the word, so the text is laid out as wide
 * as its longest word; every other text is measured once, as without this modifier.
 */
private val WholeWords = Modifier.layout { measurable, constraints ->
    // Without a bound nothing wraps, and the query for the minimum width comes here too.
    val word = if (constraints.hasBoundedWidth) {
        measurable.minIntrinsicWidth(Constraints.Infinity).coerceAtMost(MaxWordWidth)
    } else 0
    val placeable = measurable.measure(
        if (word <= constraints.maxWidth) constraints else constraints.copy(minWidth = word, maxWidth = word),
    )
    layout(constraints.constrainWidth(placeable.width), placeable.height) { placeable.place(0, 0) }
}

/** The widest text `Constraints` can still hold. */
private const val MaxWordWidth = 32_000

/** [breaks] is true where CSS may break a word, and where the text ends with an ellipsis. */
fun Modifier.kilnWholeWords(breaks: Boolean = false): Modifier = if (breaks) this else then(WholeWords)

/** How far a negative edge reaches beyond the parent. */
private fun outward(edge: Double?): Dp = max(0.0, -(edge ?: 0.0)).dp

/**
 * Reaches beyond the constraints by the given amounts, as a negative CSS margin or inset does:
 * the content is measured larger, placed outwards, and the reported size stays.
 */
fun Modifier.kilnOutset(left: Dp, top: Dp, right: Dp, bottom: Dp): Modifier =
    if (left == 0.dp && top == 0.dp && right == 0.dp && bottom == 0.dp) this else layout { measurable, constraints ->
        val x = left.roundToPx()
        val y = top.roundToPx()
        val width = x + right.roundToPx()
        val height = y + bottom.roundToPx()
        val placeable = measurable.measure(constraints.offset(width, height))
        layout((placeable.width - width).coerceAtLeast(0), (placeable.height - height).coerceAtLeast(0)) {
            placeable.place(-x, -y)
        }
    }

/**
 * Stock `Box`-based positioning helper for CSS `position: absolute` children (dual insets,
 * auto margins, align-self overflow clamping, static position, unbounded overflow).
 * Uses strictly stock Compose `Box`, `matchParentSize`, `absolutePadding`, `offset`,
 * and `wrapContentSize(unbounded = true)` — zero custom `Layout`/`MeasurePolicy`/`Modifier.layout`.
 */
@Composable
fun BoxScope.KilnAbsoluteSlot(
    left: Double? = null,
    top: Double? = null,
    right: Double? = null,
    bottom: Double? = null,
    parentBorderLeft: Double = 0.0,
    parentBorderTop: Double = 0.0,
    parentBorderRight: Double = 0.0,
    parentBorderBottom: Double = 0.0,
    parentPadLeft: Double = 0.0,
    parentPadTop: Double = 0.0,
    parentPadRight: Double = 0.0,
    parentPadBottom: Double = 0.0,
    padBoxW: Double? = null,
    padBoxH: Double? = null,
    explicitW: Double? = null,
    explicitH: Double? = null,
    autoMarginLeft: Boolean = false,
    autoMarginRight: Boolean = false,
    autoMarginTop: Boolean = false,
    autoMarginBottom: Boolean = false,
    alignSelf: LayoutAlignment = LayoutAlignment.Auto,
    parentAlignItems: LayoutAlignment = LayoutAlignment.Stretch,
    parentJustify: LayoutAlignment = LayoutAlignment.Start,
    parentIsRow: Boolean = true,
    zIndex: Float? = null,
    aspectRatio: Double? = null,
    content: @Composable (stretchW: Boolean, stretchH: Boolean, ratioW: Double?, ratioH: Double?) -> Unit,
) {
    // Insets can differ between variants and select another branch below: the content moves with them.
    val latestContent by rememberUpdatedState(content)
    val moved = remember {
        movableContentOf<Boolean, Boolean, Double?, Double?> { w, h, rw, rh -> latestContent(w, h, rw, rh) }
    }
    val dualX = left != null && right != null
    val dualY = top != null && bottom != null
    val staticPos = left == null && right == null && top == null && bottom == null

    var wrapper: Modifier = Modifier.absolutePadding(
        left = parentBorderLeft.dp,
        top = parentBorderTop.dp,
        right = parentBorderRight.dp,
        bottom = parentBorderBottom.dp,
    )
    if (zIndex != null) wrapper = wrapper.zIndex(zIndex)

    fun hAlignOf(a: LayoutAlignment): Alignment.Horizontal = when (a) {
        LayoutAlignment.End -> Alignment.End
        LayoutAlignment.Center -> Alignment.CenterHorizontally
        else -> Alignment.Start
    }
    fun vAlignOf(a: LayoutAlignment): Alignment.Vertical = when (a) {
        LayoutAlignment.End -> Alignment.Bottom
        LayoutAlignment.Center -> Alignment.CenterVertically
        else -> Alignment.Top
    }
    fun combine(h: Alignment.Horizontal, v: Alignment.Vertical): Alignment = when (v) {
        Alignment.CenterVertically -> when (h) {
            Alignment.CenterHorizontally -> Alignment.Center
            Alignment.End -> Alignment.CenterEnd
            else -> Alignment.CenterStart
        }
        Alignment.Bottom -> when (h) {
            Alignment.CenterHorizontally -> Alignment.BottomCenter
            Alignment.End -> Alignment.BottomEnd
            else -> Alignment.BottomStart
        }
        else -> when (h) {
            Alignment.CenterHorizontally -> Alignment.TopCenter
            Alignment.End -> Alignment.TopEnd
            else -> Alignment.TopStart
        }
    }

    if (staticPos) {
        val hAlign = hAlignOf(if (parentIsRow) parentJustify else if (alignSelf != LayoutAlignment.Auto) alignSelf else parentAlignItems)
        val vAlign = vAlignOf(if (!parentIsRow) parentJustify else if (alignSelf != LayoutAlignment.Auto) alignSelf else parentAlignItems)
        Box(
            modifier = wrapper.matchParentSize().absolutePadding(
                left = parentPadLeft.dp,
                top = parentPadTop.dp,
                right = parentPadRight.dp,
                bottom = parentPadBottom.dp,
            ),
            contentAlignment = combine(hAlign, vAlign),
        ) {
            moved(false, false, null, null)
        }
        return
    }

    val autoMX = autoMarginLeft || autoMarginRight
    val autoMY = autoMarginTop || autoMarginBottom
    val blockStretch = alignSelf == LayoutAlignment.Auto ||
        (alignSelf == LayoutAlignment.Stretch && !autoMarginTop && !autoMarginBottom)
    val stretchH = dualY && explicitH == null && blockStretch && (aspectRatio == null || alignSelf == LayoutAlignment.Stretch || (!dualX && explicitW == null))
    val stretchW = dualX && explicitW == null && (aspectRatio == null || (!stretchH && explicitH == null))

    val ratioW: Double?
    val ratioH: Double?
    if (aspectRatio != null && (stretchW != stretchH) && padBoxW != null && padBoxH != null) {
        val sw = if (stretchW) max(0.0, padBoxW - left!! - right!!) else null
        val sh = if (stretchH) max(0.0, padBoxH - top!! - bottom!!) else null
        ratioW = sw ?: sh?.let { it * aspectRatio }
        ratioH = sh ?: sw?.let { it / aspectRatio }
    } else {
        ratioW = null
        ratioH = null
    }

    if (dualX || dualY) {
        val hAlign = when {
            dualX && autoMarginLeft && autoMarginRight -> Alignment.CenterHorizontally
            dualX && autoMarginLeft -> Alignment.End
            right != null && left == null -> Alignment.End
            else -> Alignment.Start
        }
        val vAlign = when {
            dualY && autoMarginTop && autoMarginBottom -> Alignment.CenterVertically
            dualY && autoMarginTop -> Alignment.Bottom
            dualY && alignSelf != LayoutAlignment.Auto && alignSelf != LayoutAlignment.Stretch -> vAlignOf(alignSelf)
            bottom != null && top == null -> Alignment.Bottom
            else -> Alignment.Top
        }
        val overflowsV = dualY && explicitH != null && padBoxH != null && (padBoxH - top - bottom) < explicitH
        val overflowsH = dualX && explicitW != null && padBoxW != null && (padBoxW - left - right) < explicitW
        val ratioOverflowsV = aspectRatio != null && dualY && ratioH != null && padBoxH != null && ratioH > (padBoxH - top - bottom)
        val padMod = wrapper.matchParentSize().absolutePadding(
            left = (left ?: 0.0).coerceAtLeast(0.0).dp,
            top = (top ?: 0.0).coerceAtLeast(0.0).dp,
            right = (right ?: 0.0).coerceAtLeast(0.0).dp,
            bottom = (bottom ?: 0.0).coerceAtLeast(0.0).dp,
        ).kilnOutset(outward(left), outward(top), outward(right), outward(bottom))
        if (overflowsV || overflowsH || ratioOverflowsV) {
            if (autoMX || autoMY) {
                val effH = if (overflowsH && autoMX) Alignment.Start else hAlign
                val alignBox = combine(effH, vAlign)
                Box(modifier = padMod, contentAlignment = alignBox) {
                    Box(modifier = Modifier.wrapContentSize(align = alignBox, unbounded = true)) {
                        moved(stretchW && ratioW == null, stretchH && ratioH == null, ratioW, ratioH)
                    }
                }
            } else if (ratioOverflowsV) {
                Box(modifier = padMod, contentAlignment = combine(hAlign, Alignment.Top)) {
                    Box(modifier = Modifier.wrapContentSize(align = Alignment.TopStart, unbounded = true)) {
                        moved(stretchW && ratioW == null, false, ratioW, ratioH)
                    }
                }
            } else {
                val availH = padBoxH ?: 0.0
                val usedH = explicitH ?: 0.0
                val freeY = availH - usedH - (top ?: 0.0) - (bottom ?: 0.0)
                val alignedY = (top ?: 0.0) + when (alignSelf) {
                    LayoutAlignment.End -> freeY
                    LayoutAlignment.Center -> freeY / 2.0
                    else -> 0.0
                }
                val clampedY = alignedY.coerceIn(0.0, max(0.0, availH - usedH))
                Box(modifier = wrapper.matchParentSize().offset(x = (left ?: 0.0).dp, y = clampedY.dp), contentAlignment = Alignment.TopStart) {
                    moved(stretchW && ratioW == null, stretchH && ratioH == null, ratioW, ratioH)
                }
            }
        } else {
            Box(modifier = padMod, contentAlignment = combine(hAlign, vAlign)) {
                moved(stretchW && ratioW == null, stretchH && ratioH == null, ratioW, ratioH)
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
                moved(false, false, null, null)
            }
        }
    }
}

/** The geometry of [kilnAbsolutePlace]; lengths are border-box dp, `null` is `auto` or none. */
class KilnAbsoluteBox(
    val left: Double? = null,
    val top: Double? = null,
    val right: Double? = null,
    val bottom: Double? = null,
    val marginLeft: Double? = 0.0,
    val marginTop: Double? = 0.0,
    val marginRight: Double? = 0.0,
    val marginBottom: Double? = 0.0,
    val width: Double? = null,
    val height: Double? = null,
    val minWidth: Double? = null,
    val maxWidth: Double? = null,
    val minHeight: Double? = null,
    val maxHeight: Double? = null,
    /** `style` of the component sets the size: the root has it, this does not. */
    val ownWidth: Boolean = false,
    val ownHeight: Boolean = false,
    val aspectRatio: Double? = null,
    val alignSelf: LayoutAlignment = LayoutAlignment.Auto,
    val parentAlignItems: LayoutAlignment = LayoutAlignment.Stretch,
    val parentJustify: LayoutAlignment = LayoutAlignment.Start,
    val parentIsRow: Boolean = true,
    val parentPadLeft: Double = 0.0,
    val parentPadTop: Double = 0.0,
    val parentPadRight: Double = 0.0,
    val parentPadBottom: Double = 0.0,
)

private fun staticShare(a: LayoutAlignment): Double = when (a) {
    LayoutAlignment.End -> 1.0
    LayoutAlignment.Center, LayoutAlignment.SpaceAround, LayoutAlignment.SpaceEvenly -> 0.5
    else -> 0.0
}

/** Where a box of [size] starts in a containing block of [block], along one axis, by CSS 2.1 10.3.7 and 10.6.4. */
private fun absolutePosition(
    block: Double, size: Double, start: Double?, end: Double?, marginStart: Double?, marginEnd: Double?,
    padStart: Double, padEnd: Double, share: Double, horizontal: Boolean, alignShare: Double,
): Double {
    val before = marginStart ?: 0.0
    val after = marginEnd ?: 0.0
    val autos = (if (marginStart == null) 1 else 0) + (if (marginEnd == null) 1 else 0)
    fun auto(free: Double): Double = when {
        marginStart != null -> before
        marginEnd != null -> free
        // Too wide a box with both margins `auto` starts at its left edge, and overflows evenly upwards.
        horizontal && free < 0 -> 0.0
        else -> free / 2
    }
    if (start != null && end != null) {
        val free = block - start - end - size - before - after
        if (autos > 0) return start + auto(free)
        val moved = start + before + free * alignShare
        return if (alignShare != 0.0 && free < 0) moved.coerceIn(0.0, max(0.0, block - size)) else moved
    }
    if (start != null) return start + before
    if (end != null) return block - end - after - size
    // With neither inset an `auto` margin is zero: the static position decides.
    return padStart + before + (block - padStart - padEnd - size - before - after) * share
}

/**
 * CSS `position: absolute` of a component root whose geometry its own state selects, which the
 * caller learns only inside the modifier it hands to the component. The node is as large as the
 * containing block ([BoxScope.matchParentSize] goes with it) and places what follows in the chain.
 */
fun Modifier.kilnAbsolutePlace(
    borderLeft: Double = 0.0,
    borderTop: Double = 0.0,
    borderRight: Double = 0.0,
    borderBottom: Double = 0.0,
    geometry: (blockWidth: Double, blockHeight: Double) -> KilnAbsoluteBox,
): Modifier = layout { measurable, constraints ->
    val blockWidth = max(0.0, constraints.maxWidth.toDp().value - borderLeft - borderRight)
    val blockHeight = max(0.0, constraints.maxHeight.toDp().value - borderTop - borderBottom)
    val g = geometry(blockWidth, blockHeight)
    fun px(value: Double) = value.coerceAtLeast(0.0).dp.roundToPx()
    fun limit(value: Double, min: Double?, max: Double?) = max(min(value, max ?: value), min ?: 0.0)
    val dualX = g.left != null && g.right != null
    val dualY = g.top != null && g.bottom != null
    val availableW = max(0.0, blockWidth - (g.left ?: 0.0) - (g.right ?: 0.0) - (g.marginLeft ?: 0.0) - (g.marginRight ?: 0.0))
    val availableH = max(0.0, blockHeight - (g.top ?: 0.0) - (g.bottom ?: 0.0) - (g.marginTop ?: 0.0) - (g.marginBottom ?: 0.0))
    val blockStretch = g.alignSelf == LayoutAlignment.Auto ||
        (g.alignSelf == LayoutAlignment.Stretch && g.marginTop != null && g.marginBottom != null)
    val stretchH = dualY && g.height == null && !g.ownHeight && blockStretch &&
        (g.aspectRatio == null || g.alignSelf == LayoutAlignment.Stretch || (!dualX && g.width == null))
    val stretchW = dualX && g.width == null && !g.ownWidth && (g.aspectRatio == null || (!stretchH && g.height == null))
    var width = g.width ?: if (stretchW) limit(availableW, g.minWidth, g.maxWidth) else null
    var height = g.height ?: if (stretchH) limit(availableH, g.minHeight, g.maxHeight) else null
    if (g.aspectRatio != null) {
        // A `max-height` of a box with a ratio limits its width too, and the other way round.
        width = width?.let { if (g.width == null) limit(min(it, g.maxHeight?.times(g.aspectRatio) ?: it), g.minWidth, g.maxWidth) else it }
        height = height?.let { if (g.height == null) limit(min(it, g.maxWidth?.div(g.aspectRatio) ?: it), g.minHeight, g.maxHeight) else it }
        if (height == null && !g.ownHeight) height = width?.let { limit(it / g.aspectRatio, g.minHeight, g.maxHeight) }
        if (width == null && !g.ownWidth) width = height?.let { limit(it * g.aspectRatio, g.minWidth, g.maxWidth) }
    }
    // An `auto` size between two insets shrinks to the room there; otherwise the content decides.
    fun range(size: Double?, own: Boolean, dual: Boolean, available: Double, block: Double, min: Double?, max: Double?): Pair<Int, Int> {
        if (size != null) return px(size).let { it to it }
        val room = when {
            own -> block
            dual -> available
            else -> null
        }
        val most = if (max == null) room else min(room ?: max, max)
        val least = px(min ?: 0.0)
        return least to (most?.let { px(it).coerceAtLeast(least) } ?: Constraints.Infinity)
    }
    val (minW, maxW) = range(width, g.ownWidth, dualX, availableW, blockWidth, g.minWidth, g.maxWidth)
    val (minH, maxH) = range(height, g.ownHeight, dualY, availableH, blockHeight, g.minHeight, g.maxHeight)
    val placeable = measurable.measure(Constraints(minW, maxW, minH, maxH))
    val x = absolutePosition(
        blockWidth, placeable.width.toDp().value.toDouble(), g.left, g.right, g.marginLeft, g.marginRight,
        g.parentPadLeft, g.parentPadRight,
        staticShare(if (g.parentIsRow) g.parentJustify else if (g.alignSelf != LayoutAlignment.Auto) g.alignSelf else g.parentAlignItems),
        true, 0.0,
    )
    val y = absolutePosition(
        blockHeight, placeable.height.toDp().value.toDouble(), g.top, g.bottom, g.marginTop, g.marginBottom,
        g.parentPadTop, g.parentPadBottom,
        staticShare(if (!g.parentIsRow) g.parentJustify else if (g.alignSelf != LayoutAlignment.Auto) g.alignSelf else g.parentAlignItems),
        false, if (g.alignSelf == LayoutAlignment.Auto) 0.0 else staticShare(g.alignSelf),
    )
    layout(constraints.maxWidth, constraints.maxHeight) {
        placeable.place((borderLeft + x).dp.roundToPx(), (borderTop + y).dp.roundToPx())
    }
}

val KilnDefaultPlatformTextStyle = PlatformTextStyle(includeFontPadding = false)
val KilnDefaultLineHeightStyle = LineHeightStyle(
    alignment = LineHeightStyle.Alignment.Center,
    trim = LineHeightStyle.Trim.None,
    mode = LineHeightStyle.Mode.Tight,
)

/**
 * Non-inline restartable recomposition boundary.
 * Isolates signal reads inside `<Show>`, `<Switch>`, `<For>`, or dynamic-class subtrees
 * so state changes only recompose the affected branch instead of the enclosing screen.
 */
@Composable
fun KilnScope(content: @Composable () -> Unit) {
    content()
}

/** The handlers of a screen without a router, where a Back press and a Back gesture both arrive. */
@Composable
private fun KilnScreenBack(host: KilnUiFocus) = KilnBackOrNext(true, host::handleBack)

/** Takes a Back press while [enabled]; one which [handle] does not take goes on. */
@Composable
internal fun KilnBackOrNext(enabled: Boolean, handle: () -> Boolean) {
    val dispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher ?: return
    val latest by rememberUpdatedState(handle)
    val callback = remember(dispatcher) {
        object : OnBackPressedCallback(enabled) {
            override fun handleOnBackPressed() {
                if (latest()) return
                // Nobody took it: the next in line, up to the system, does.
                isEnabled = false
                dispatcher.onBackPressed()
                isEnabled = true
            }
        }
    }
    SideEffect { callback.isEnabled = enabled }
    DisposableEffect(dispatcher, callback) {
        dispatcher.addCallback(callback)
        onDispose { callback.remove() }
    }
}

/**
 * Screen-level host providing shared focus controller, virtual list registry,
 * Inter 4.1 font family, and reduced-motion flag.
 */
@Composable
fun KilnScreenHost(content: @Composable () -> Unit) {
    val existingHost = LocalKilnUiFocus.current
    val existingRegistry = LocalKilnVirtualListRegistry.current
    val fontFamily = rememberKilnFontFamily()
    val reduced = !android.animation.ValueAnimator.areAnimatorsEnabled()

    if (existingHost != null) {
        CompositionLocalProvider(
            LocalKilnFontFamily provides fontFamily,
            LocalKilnReducedMotion provides reduced,
        ) {
            Box(Modifier.kilnFocusHost(existingHost.controller, back = { false })) {
                content()
            }
        }
        return
    }

    val focusManager = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    val registry = existingRegistry ?: remember { KilnVirtualListRegistry() }
    val host = remember(registry, scope) {
        KilnUiFocus(registry = registry, scope = scope, clear = { focusManager.clearFocus() })
    }
    CompositionLocalProvider(
        LocalKilnVirtualListRegistry provides registry,
        LocalKilnUiFocus provides host,
        LocalKilnFontFamily provides fontFamily,
        LocalKilnReducedMotion provides reduced,
    ) {
        // Back is not a focus key here: it goes on to the handlers and the system, and a layer leaves only
        // with its dialog.
        if (host.hasBackHandlers) KilnScreenBack(host)
        Box(Modifier.kilnFocusHost(host.controller, back = { false })) {
            content()
        }
    }
}

/**
 * Declarative focus group registration (works both with a visual container and with `display: none`).
 */
@Composable
fun KilnFocusGroupHost(
    id: String?,
    kind: String? = null,
    targets: List<String>? = null,
    left: String? = null,
    right: String? = null,
    up: String? = null,
    down: String? = null,
    entry: String? = null,
    initialFocus: String? = null,
    listId: String? = null,
    outerListId: String? = null,
    outerKey: String? = null,
) {
    val focusHost = LocalKilnUiFocus.current ?: return
    val leaving = LocalKilnLeaving.current
    if (leaving || id == null || targets == null) return
    val focusKind = when (kind) {
        "rail" -> FocusKind.Rail
        "grid" -> FocusKind.Grid
        "modal" -> FocusKind.Modal
        "anchor" -> FocusKind.Anchor
        "spatial" -> FocusKind.Spatial
        else -> FocusKind.Shelf
    }
    val edges = remember(left, right, up, down) {
        buildMap {
            left?.let { put(FocusDirection.Left, it) }
            right?.let { put(FocusDirection.Right, it) }
            up?.let { put(FocusDirection.Up, it) }
            down?.let { put(FocusDirection.Down, it) }
        }
    }
    // A group stays in the layer it appeared in: a dialog opened above must not take the groups below.
    // Read in the effect, which runs after the effect of the dialog around it has opened its layer.
    val layer = remember { arrayOfNulls<String>(1) }
    val route = focusHost.controller.route
    val binding = remember(listId, outerListId, outerKey) {
        if (listId != null || outerListId != null) FocusGroupScrollBinding(listId, outerListId, outerKey) else null
    }
    // Leaving is one thing, new data of the same group another: the second keeps its place and memory.
    DisposableEffect(focusHost, id, route) {
        focusHost.liveGroups += layer
        onDispose {
            focusHost.liveGroups -= layer
            focusHost.unregisterGroup(id)
        }
    }
    DisposableEffect(focusHost, id, route, focusKind, targets, edges, entry, binding) {
        val scope = layer[0] ?: (focusHost.controller.scope ?: "page").also { layer[0] = it }
        focusHost.registerGroup(id, FocusGroup(route = route, scope = scope, kind = focusKind,
            targets = targets, edges = edges, entry = entry), binding)
        onDispose {}
    }
    if (initialFocus != null) {
        LaunchedEffect(focusHost, initialFocus, targets) {
            var attempts = 0
            while (attempts < 40) {
                withFrameNanos { }
                if (focusHost.claimInitialFocus(initialFocus)) break
                attempts++
            }
        }
    }
}

/**
 * The containing block of a modal dialog which has no positioned ancestor: the screen. The layer is
 * as large as the window and starts at its corner, wherever in the tree the dialog stands, and takes
 * no room there.
 */
@Composable
fun KilnScreenLayer(content: @Composable BoxScope.(width: Double, height: Double) -> Unit) {
    val window = LocalWindowInfo.current.containerSize
    val density = LocalDensity.current.density
    Box(
        modifier = Modifier.layout { measurable, constraints ->
            val placeable = measurable.measure(Constraints.fixed(window.width, window.height))
            layout(constraints.minWidth, constraints.minHeight) {
                val at = coordinates?.positionInRoot() ?: Offset.Zero
                placeable.place(-at.x.roundToInt(), -at.y.roundToInt())
            }
        },
        content = { content((window.width / density).toDouble(), (window.height / density).toDouble()) },
    )
}

/** The width of the page in CSS pixels: what `body` gives a screen's root in a browser. */
@Composable
fun BoxWithConstraintsScope.kilnPageWidth(): Double =
    if (constraints.hasBoundedWidth) maxWidth.value.toDouble()
    else (LocalWindowInfo.current.containerSize.width / LocalDensity.current.density).toDouble()

@Composable
fun KilnModalOverlayEffect(id: String?, modal: Boolean) {
    if (!modal || LocalKilnLeaving.current) return
    val focusHost = LocalKilnUiFocus.current ?: return
    val modalScope = id ?: remember { "modal-${Any().hashCode()}" }
    DisposableEffect(focusHost, modalScope) {
        focusHost.controller.open(modalScope, null)
        onDispose {
            focusHost.forgetInitialFocus(modalScope)
            focusHost.controller.back()
        }
    }
}

/**
 * `ref` of an element: `focus()` moves focus where the element takes it, and does nothing elsewhere,
 * as `focus()` of the DOM does.
 */
@Composable
fun Modifier.kilnRef(ref: ((KilnElementRef) -> Unit)?): Modifier {
    val requester = remember { FocusRequester() }
    val handle = remember(requester) { KilnElementRef(requester) }
    if (ref != null && !LocalKilnLeaving.current) {
        DisposableEffect(handle) { ref(handle); onDispose {} }
    }
    return if (ref != null) focusRequester(requester) else this
}

/**
 * Interactive button modifier wiring Compose focus, KilnFocus target registration,
 * nested virtual list focus tracking, keyboard OK activation, click, and semantics.
 */
@Composable
fun Modifier.kilnButton(
    id: String? = null,
    disabled: Boolean = false,
    title: String? = null,
    ref: ((KilnElementRef) -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
    onFocusChange: ((Boolean) -> Unit)? = null,
    onFocus: (() -> Unit)? = null,
    onBlur: (() -> Unit)? = null,
    onClick: (() -> Unit)? = null,
    onContextMenu: (() -> Unit)? = null,
    onKeyDown: ((KilnKeyEvent) -> Unit)? = null,
    onKeyUp: ((KilnKeyEvent) -> Unit)? = null,
): Modifier {
    LocalKilnRecompositionObserver.current?.invoke("btn:${id ?: ""}")
    val leaving = LocalKilnLeaving.current
    val focusHost = LocalKilnUiFocus.current
    val listRegistry = LocalKilnVirtualListRegistry.current
    val listItemScope = LocalKilnVirtualListItem.current
    val routeEntry = LocalKilnRouteEntry.current
    // `visibility: hidden`, own or inherited: in CSS the element takes neither focus nor clicks.
    @Suppress("NAME_SHADOWING")
    val disabled = disabled || LocalKilnTextStyle.current.hidden
    val interactiveNode = !leaving && !disabled
    val requester = remember { FocusRequester() }
    val handle = remember(requester) { KilnElementRef(requester) }
    val interaction = interactionSource ?: remember { MutableInteractionSource() }
    val target = if (!leaving && id != null) focusHost?.targets?.get(id) else null

    if (listRegistry != null && id != null) {
        DisposableEffect(listRegistry, id, requester, interactiveNode) {
            if (interactiveNode) listRegistry.focusRequesters[id] = requester
            else listRegistry.focusRequesters.remove(id)
            onDispose {
                if (listRegistry.focusRequesters[id] === requester) listRegistry.focusRequesters.remove(id)
            }
        }
    }
    if (!leaving && ref != null) {
        DisposableEffect(handle) { ref(handle); onDispose {} }
    }

    val latestOnFocus = rememberUpdatedState(onFocus)
    val latestOnBlur = rememberUpdatedState(onBlur)
    val latestOnFocusChange = rememberUpdatedState(onFocusChange)
    val latestOnClick = rememberUpdatedState(onClick)
    val latestOnContextMenu = rememberUpdatedState(onContextMenu)
    val menu = remember { { latestOnContextMenu.value?.invoke(); Unit } }
    var wasFocused by remember { mutableStateOf(false) }

    // An `aria-label` of nothing but ASCII white space is no name, as in Chromium: the content names
    // the button. A no-break or an ideographic space is a name there, so not `isBlank`.
    val name = title?.takeUnless { label -> label.all { it in " \t\n\r\u000C" } }
    var mod = this
    if (id != null) mod = mod.testTag(id)
    if (name != null) mod = mod.semantics { contentDescription = name }
    if (leaving) return if (name != null) mod.kilnButtonContent(named = true) else mod

    if (interactiveNode) {
        mod = mod.hoverable(interaction, enabled = true)
    }
    if (interactiveNode && (onKeyDown != null || onKeyUp != null)) {
        mod = mod.kilnKeyButton(focusHost, onKeyDown, onKeyUp)
    }
    mod = mod.onFocusChanged { state ->
        val next = state.isFocused
        if (next != wasFocused) {
            wasFocused = next
            latestOnFocusChange.value?.invoke(next)
            if (next) {
                if (id != null && listRegistry != null && routeEntry != null && listItemScope?.parent != null) {
                    listRegistry.recordNestedFocus(
                        routeEntry.id,
                        NestedVirtualFocusTarget(
                            outerListId = listItemScope.parent.listId,
                            rowKey = listItemScope.parent.itemKey,
                            innerListId = listItemScope.listId,
                            itemKey = listItemScope.itemKey,
                            targetId = id,
                        ),
                    )
                }
                latestOnFocus.value?.invoke()
            } else {
                latestOnBlur.value?.invoke()
            }
        }
    }.focusRequester(requester)
    if (onContextMenu != null) {
        val controller = focusHost?.controller
        mod = mod.kilnMenuActions(disabled, menu) { controller?.cancelPress() }
    }

    val button = if (focusHost != null && target != null) {
        SideEffect {
            focusHost.change(target.id) { it.copy(disabled = disabled, leaving = false) }
            val click = latestOnClick.value
            if (click == null) focusHost.actions.remove(target.id) else focusHost.actions[target.id] = click
            if (onContextMenu == null) focusHost.menus.remove(target.id) else focusHost.menus[target.id] = menu
        }
        DisposableEffect(focusHost, target.id) {
            onDispose {
                focusHost.actions.remove(target.id)
                focusHost.menus.remove(target.id)
            }
        }
        // Before the focus target: its own gesture detector must see the pointer first.
        val observed = if (interactionSource != null && !disabled) mod.kilnPressSource(interaction) else mod
        val pressed = if (onContextMenu == null) observed
            else observed.kilnGroupHold(focusHost.controller, target.id, interaction)
        val targeted = pressed.kilnFocusPlace(focusHost, target.id)
            .kilnFocusTarget(focusHost.controller, target.id, requester).semantics {
            role = Role.Button
            onClick { if (disabled) false else { focusHost.actions[target.id]?.invoke(); true } }
        }
        // The system can focus the button before its group is registered. The observers of the target
        // come with the group and get no event for a focus which is already held: tell the controller.
        // After the target, so that it is mounted by now.
        DisposableEffect(focusHost, target.id) {
            if (wasFocused) focusHost.controller.confirm(target.id)
            onDispose {}
        }
        targeted
    } else if (onContextMenu != null) {
        mod.kilnOwnHold(focusHost?.controller, disabled, interaction, { latestOnClick.value?.invoke() }, menu)
    } else {
        // Whether OK went down on this button: the release of a press begun elsewhere is not a click.
        val down = remember { BooleanArray(1) }
        mod
            .kilnOwnPress(focusHost?.controller) { down[0] = false }
            .onPreviewKeyEvent(KilnMenuKey::swallow)
            .onKeyEvent { event ->
                if (event.key !in okKeys || disabled) return@onKeyEvent false
                if (event.type == KeyEventType.KeyDown) {
                    if (event.nativeKeyEvent.repeatCount == 0) down[0] = true
                } else if (down[0]) {
                    down[0] = false
                    latestOnClick.value?.invoke()
                }
                true
            }
            .focusable(enabled = !disabled, interactionSource = interaction)
            .clickable(interaction, null, enabled = !disabled, role = Role.Button) {
                latestOnClick.value?.invoke()
            }
    }
    // Last, so that the semantics of the button itself are ahead of it.
    return button.kilnButtonContent(named = name != null)
}

@Composable
fun KilnLoading(
    whenLoading: Boolean,
    keepPrevious: Boolean = true,
    fallback: @Composable () -> Unit,
    content: @Composable () -> Unit,
) {
    // Not snapshot state: it only matters on a later composition, which [whenLoading] itself triggers.
    val loaded = remember { BooleanArray(1) }
    val showContent = !whenLoading || (keepPrevious && loaded[0])
    if (showContent) {
        content()
        if (!whenLoading) SideEffect { loaded[0] = true }
    } else {
        fallback()
    }
}

@Composable
fun KilnErrored(
    error: String? = null,
    onReset: (() -> Unit)? = null,
    fallback: @Composable (String, () -> Unit) -> Unit,
    content: @Composable () -> Unit,
) {
    val boundary = remember { KilnErrorBoundaryState() }
    var dismissedPropError by remember { mutableStateOf<String?>(null) }
    // A cleared error prop re-arms the boundary, so that the same message can be reported again.
    SideEffect { if (error == null) dismissedPropError = null }
    DisposableEffect(boundary) { onDispose { boundary.caughtError = null } }
    val effectiveError = boundary.caughtError ?: error?.takeIf { it != dismissedPropError }
    if (effectiveError != null) {
        val reset: () -> Unit = {
            if (error != null) dismissedPropError = error
            boundary.reset()
            onReset?.invoke()
        }
        fallback(effectiveError, reset)
    }
    if (boundary.retrying) {
        // Posted after what the content posts while it is composed: an error of a memo comes first.
        val handler = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
        SideEffect { handler.post(boundary::retried) }
    }
    if (effectiveError == null || boundary.retrying) {
        CompositionLocalProvider(LocalKilnErrorBoundary provides boundary) {
            key(boundary.resetEpoch) { content() }
        }
    }
}

@Composable
fun <T> KilnFor(
    items: List<T>?,
    selector: (T, Double) -> Any?,
    fallback: @Composable () -> Unit = {},
    /** The border of the list and the clip at its inner edge: the viewport is inside them. */
    scrollport: Modifier = Modifier,
    content: @Composable (() -> T, () -> Double) -> Unit,
) {
    if (items.isNullOrEmpty()) {
        fallback()
        return
    }
    val keys = items.mapIndexed { index, item -> selector(item, index.toDouble()) }
    if (keys.toSet().size != keys.size) {
        SideEffect { android.util.Log.e("Kiln", "K201: duplicate list key") }
        fallback()
        return
    }
    items.forEachIndexed { index, item ->
        key(keys[index]) {
            content(kilnUiSource(item), kilnUiSource(index.toDouble()))
        }
    }
}

/**
 * What the content of a leaving `<Show>` reads: the last value of `when` which showed it — the current
 * one is already falsy, and the content is still there.
 */
@Composable
fun <T> kilnShowValue(value: T): () -> (T & Any) {
    val last = remember { arrayOfNulls<Any>(1) }
    if (kilnUiTruthy(value)) last[0] = value
    val current = kilnUiSource(last[0])
    return remember {
        {
            @Suppress("UNCHECKED_CAST")
            (requireNotNull(current()) as (T & Any))
        }
    }
}

@Composable
fun KilnShowPresence(
    visible: Boolean,
    exitDurationMs: Long,
    fallback: @Composable () -> Unit = {},
    content: @Composable () -> Unit,
) {
    // [present] outlives [visible] by the exit duration and is written by the effect only.
    var present by remember { mutableStateOf(visible) }
    val leaves = exitDurationMs > 0L
    LaunchedEffect(visible, exitDurationMs) {
        if (visible) {
            present = true
        } else {
            if (leaves) delay(exitDurationMs)
            present = false
        }
    }
    // Derived here, so that hiding has no frame without the content.
    val shown = visible || (present && leaves)

    // One call site for the content: an element which leaves keeps its state and can animate away.
    if (shown) {
        val inherited = LocalKilnLeaving.current
        CompositionLocalProvider(LocalKilnLeaving provides (inherited || !visible)) { content() }
    } else {
        fallback()
    }
}

/**
 * How far before and after the viewport a `VirtualList` keeps items composed, in dp: ahead and behind.
 * The defaults are those of the web: 2 items on each side, an item without a size guessed as 100.
 */
internal fun kilnKeptExtent(itemSize: Double?, estimatedItemSize: Double?, overscan: Double?, prefetch: Double?): Pair<Double, Double> {
    val unit = (itemSize ?: estimatedItemSize ?: 100.0).coerceAtLeast(1.0)
    val ahead = (prefetch?.toInt() ?: overscan?.toInt() ?: 2).coerceAtLeast(0)
    val behind = (overscan?.toInt() ?: 2).coerceAtLeast(0)
    return ahead * unit to behind * unit
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun <T> KilnVirtualList(
    items: List<T>?,
    keyed: (T) -> Any?,
    contentType: ((T) -> String)? = null,
    direction: String? = null,
    itemSize: Double? = null,
    estimatedItemSize: Double? = null,
    overscan: Double? = null,
    prefetch: Double? = null,
    anchorKey: Any? = null,
    onAnchorChange: ((String, Double) -> Unit)? = null,
    onReachEnd: (() -> Unit)? = null,
    onVisibleKeys: ((MutableList<String>) -> Unit)? = null,
    id: String? = null,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(0.dp),
    itemSpacing: Dp = 0.dp,
    scrollSnapType: String? = null,
    scrollPadding: PaddingValues = PaddingValues(0.dp),
    smoothScroll: Boolean = false,
    fallback: @Composable () -> Unit = {},
    /** The border of the list and the clip at its inner edge: the viewport is inside them. */
    scrollport: Modifier = Modifier,
    content: @Composable (() -> T, () -> Double) -> Unit,
) {
    val list = items.orEmpty()
    if (list.isEmpty()) {
        fallback()
        return
    }
    val (keys, duplicate) = remember(list) { checkDuplicateVirtualKeys(list, keyed) }
    if (duplicate != null) {
        SideEffect { android.util.Log.e("Kiln", "K201: duplicate list key \"$duplicate\"") }
        fallback()
        return
    }

    val prefetchCount = (prefetch?.toInt() ?: overscan?.toInt() ?: 2).coerceAtLeast(0)
    val (ahead, behind) = kilnKeptExtent(itemSize, estimatedItemSize, overscan, prefetch)
    val cacheWindow = remember(ahead, behind) { LazyLayoutCacheWindow(ahead = ahead.dp, behind = behind.dp) }
    val initialIndex = remember(anchorKey) {
        val wanted = anchorKey?.toString()
        if (wanted != null) keys.indexOf(wanted).coerceAtLeast(0) else 0
    }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialIndex)
    val tracker = remember { KilnVirtualAnchorTracker() }
    val activeFocusKeyRef = remember { arrayOfNulls<String>(1) }
    val latestKeys by rememberUpdatedState(keys)
    val latestOnAnchorChange by rememberUpdatedState(onAnchorChange)
    val latestOnReachEnd by rememberUpdatedState(onReachEnd)
    val latestOnVisibleKeys by rememberUpdatedState(onVisibleKeys)
    var reachEndTriggeredForSize by remember { mutableStateOf(-1) }

    val registry = LocalKilnVirtualListRegistry.current
    val parentItemScope = LocalKilnVirtualListItem.current
    val scrollerRef = remember { arrayOfNulls<KilnScroller>(1) }
    if (registry != null && id != null) {
        DisposableEffect(registry, id, listState) {
            registry.lists[id] = KilnVirtualListRegistry.Entry(
                state = listState,
                keys = { latestKeys },
                setActiveKey = { activeFocusKeyRef[0] = it },
                scroller = { scrollerRef[0] },
            )
            onDispose { registry.lists.remove(id) }
        }
    }

    LaunchedEffect(keys) {
        val target = tracker.relocate(keys)
        // A move is under way: `scrollToItem` would end it. The list keeps its first item by its key,
        // and the move keeps its target in place ([KilnScroller.placed]).
        if (target != null && scrollerRef[0]?.moving != true) {
            listState.scrollToItem(target.first, target.second)
        }
    }

    LaunchedEffect(listState) {
        // What the screen was told last: a scroll which changes neither is not news (as on the web).
        var toldKeys: List<String>? = null
        var toldAnchor: Pair<String, Int>? = null
        snapshotFlow {
            val info = listState.layoutInfo
            val visibleIndices = info.visibleItemsInfo.map { it.index }
            // The keys as laid out: a change of the data may leave every index where it was.
            Triple(
                listState.firstVisibleItemIndex to listState.firstVisibleItemScrollOffset,
                info.visibleItemsInfo.map { it.index to it.key },
                info.totalItemsCount,
            )
        }.distinctUntilChanged().collect { (first, shown, total) ->
            val visibleIndices = shown.map { it.first }
            val currentKeys = latestKeys
            if (currentKeys.isNotEmpty()) {
                tracker.recordPosition(currentKeys, first.first, first.second)
                val anchorChange = latestOnAnchorChange
                val anchor = tracker.anchorKey?.let { it to first.second }
                if (anchorChange != null && anchor != null && anchor != toldAnchor) {
                    toldAnchor = anchor
                    anchorChange(anchor.first, anchor.second.toDouble())
                }
                val visibleKeyList = visibleIndices.mapNotNull { currentKeys.getOrNull(it) }
                val activeFocusKey = activeFocusKeyRef[0]
                // The kept item stands by its index, as in the window of the web list.
                val kept = activeFocusKey?.takeIf { it !in visibleKeyList }?.let { it to currentKeys.indexOf(it) }
                val mounted = when {
                    kept == null || kept.second < 0 -> visibleKeyList
                    kept.second < (visibleIndices.firstOrNull() ?: 0) -> listOf(kept.first) + visibleKeyList
                    else -> visibleKeyList + kept.first
                }
                val visibleChange = latestOnVisibleKeys
                if (visibleChange != null && mounted != toldKeys) {
                    toldKeys = mounted
                    visibleChange(mounted.toMutableList())
                }

                val lastVisible = visibleIndices.maxOrNull() ?: -1
                val prefetchCount = (prefetch?.toInt() ?: overscan?.toInt() ?: 2).coerceAtLeast(1)
                val threshold = (total - 1 - prefetchCount).coerceAtLeast(0)
                if (total > 0 && lastVisible >= threshold && reachEndTriggeredForSize != total) {
                    reachEndTriggeredForSize = total
                    latestOnReachEnd?.invoke()
                }
            }
        }
    }

    // The tag names the element with its border, so the border comes after it.
    val taggedModifier = (if (id != null) modifier.testTag(id) else modifier).then(scrollport)
    val horizontal = direction == "horizontal"
    KilnScrollContainer(horizontal, scrollSnapType, scrollPadding, { listState.canScrollForward }, smoothScroll) { host ->
        // Without mandatory snap the list keeps the default fling.
        val fling = if (host.snapping && host.align != KilnSnapAlign.None) {
            val density = LocalDensity.current
            val position = remember(host, density, scrollPadding, horizontal) {
                val (start, end) = with(density) { kilnScrollPadding(scrollPadding, horizontal) }
                KilnSnapPosition(start, end) { host.align }
            }
            rememberSnapFlingBehavior(remember(listState, position) { SnapLayoutInfoProvider(listState, position) })
        } else {
            ScrollableDefaults.flingBehavior()
        }
        val scroller = LocalKilnScroller.current!!
        scroller.state = listState
        scrollerRef[0] = scroller
        scroller.endPadding = { listState.layoutInfo.afterContentPadding }
        val direction = LocalLayoutDirection.current
        val ends = with(contentPadding) {
            if (horizontal) calculateLeftPadding(direction) + calculateRightPadding(direction)
            else calculateTopPadding() + calculateBottomPadding()
        }
        // `itemSize` is the box of each item along the list, as the DOM list gives its wrapper.
        val extent = itemSize?.takeIf { it > 0 }?.let {
            if (horizontal) Modifier.width(it.dp) else Modifier.height(it.dp)
        } ?: Modifier
        val listModifier = taggedModifier.onPlaced { scroller.viewport = it }
            .then(KilnListSizes(horizontal, list.size, itemSize?.takeIf { it > 0 }, itemSpacing, ends))
        if (horizontal) {
            LazyRow(
                state = listState,
                modifier = listModifier,
                contentPadding = contentPadding,
                horizontalArrangement = Arrangement.spacedBy(itemSpacing),
                cacheWindow = cacheWindow,
                flingBehavior = fling,
            ) {
                itemsIndexed(
                    items = list,
                    key = { index, _ -> keys[index] },
                    contentType = { _, item -> contentType?.invoke(item) ?: "default" },
                ) { index, item ->
                    KilnVirtualListItemWrapper(id, keys[index], parentItemScope, { activeFocusKeyRef[0] = it }, extent) {
                        content(kilnUiSource(item), kilnUiSource(index.toDouble()))
                    }
                }
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = listModifier,
                contentPadding = contentPadding,
                verticalArrangement = Arrangement.spacedBy(itemSpacing),
                cacheWindow = cacheWindow,
                flingBehavior = fling,
            ) {
                itemsIndexed(
                    items = list,
                    key = { index, _ -> keys[index] },
                    contentType = { _, item -> contentType?.invoke(item) ?: "default" },
                ) { index, item ->
                    KilnVirtualListItemWrapper(id, keys[index], parentItemScope, { activeFocusKeyRef[0] = it }, extent) {
                        content(kilnUiSource(item), kilnUiSource(index.toDouble()))
                    }
                }
            }
        }
    }
}

@Composable
private fun KilnVirtualListItemWrapper(
    listId: String?,
    itemKey: String,
    parentScope: VirtualListItemScope?,
    onActiveKey: (String) -> Unit,
    extent: Modifier,
    content: @Composable () -> Unit,
) {
    var itemFocused by remember(itemKey) { mutableStateOf(false) }
    val pinnable = LocalPinnableContainer.current
    DisposableEffect(itemFocused, pinnable) {
        val handle = if (itemFocused) pinnable?.pin() else null
        onDispose { handle?.release() }
    }
    val itemScope = remember(listId, itemKey, parentScope) {
        if (listId != null) VirtualListItemScope(listId, itemKey, parentScope) else parentScope
    }
    val scroller = LocalKilnScroller.current
    Box(extent.then(if (scroller != null) Modifier.kilnInstantReveal(scroller, itemKey) else Modifier).onFocusChanged { state ->
        itemFocused = state.hasFocus
        if (state.hasFocus) onActiveKey(itemKey)
    }) {
        CompositionLocalProvider(LocalKilnVirtualListItem provides itemScope) {
            content()
        }
    }
}

fun Modifier.kilnMaskImage(mask: KilnGradient.Linear): Modifier = this
    .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
    .drawWithCache {
        val maskBrush = KilnBackground(gradient = mask).brush(size, density)?.second
        onDrawWithContent {
            drawContent()
            if (maskBrush != null) {
                drawRect(brush = maskBrush, blendMode = BlendMode.DstIn)
            }
        }
    }

fun Modifier.kilnFilter(filters: List<KilnFilter>): Modifier {
    if (filters.isEmpty()) return this
    return this.drawWithCache {
        val matrix = filters.fold(ColorMatrix()) { result, effect ->
            val amount = effect.amount
            val next = when (effect) {
                is KilnFilter.Brightness -> ColorMatrix().apply { setScale(amount, amount, amount, 1f) }
                is KilnFilter.Saturate -> ColorMatrix(floatArrayOf(
                    .213f + .787f * amount, .715f - .715f * amount, .072f - .072f * amount, 0f, 0f,
                    .213f - .213f * amount, .715f + .285f * amount, .072f - .072f * amount, 0f, 0f,
                    .213f - .213f * amount, .715f - .715f * amount, .072f + .928f * amount, 0f, 0f,
                    0f, 0f, 0f, 1f, 0f,
                ))
            }
            result.apply { postConcat(next) }
        }
        val paint = android.graphics.Paint().apply { colorFilter = ColorMatrixColorFilter(matrix) }
        onDrawWithContent {
            drawIntoCanvas { canvas ->
                val native = canvas.nativeCanvas
                val restore = native.saveLayer(null, paint)
                try {
                    drawContent()
                } finally {
                    native.restoreToCount(restore)
                }
            }
        }
    }
}

fun Modifier.kilnClipPolygon(points: List<KilnPosition>): Modifier {
    if (points.isEmpty()) return this
    return this.drawWithCache {
        fun coordinate(length: LayoutLength, extent: Float) =
            (length.resolve(extent.toDouble() / density)!! * density).toFloat()
        val path = android.graphics.Path().apply {
            for ((index, point) in points.withIndex()) {
                val x = coordinate(point.x, size.width)
                val y = coordinate(point.y, size.height)
                if (index == 0) moveTo(x, y) else lineTo(x, y)
            }
            close()
        }
        onDrawWithContent {
            drawIntoCanvas { canvas ->
                val native = canvas.nativeCanvas
                val restore = native.save()
                try {
                    native.clipPath(path)
                    drawContent()
                } finally {
                    native.restoreToCount(restore)
                }
            }
        }
    }
}

/** The window in dp for `@media`; reading a side subscribes to window size changes. */
@Stable
class KilnViewport internal constructor(private val window: WindowInfo) {
    val width: Double get() = window.containerDpSize.width.value.toDouble()
    val height: Double get() = window.containerDpSize.height.value.toDouble()
}

/** `LocalConfiguration` reports whole dp and, on old Android, less than the window. */
@Composable
fun rememberKilnViewport(): KilnViewport {
    val window = LocalWindowInfo.current
    return remember(window) { KilnViewport(window) }
}

/** Reports `:active` of an element without a click handler. Observes only, consumes nothing. */
fun Modifier.kilnPressSource(source: MutableInteractionSource): Modifier = pointerInput(source) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val press = PressInteraction.Press(down.position)
        source.tryEmit(press)
        val up = waitForUpOrCancellation()
        source.tryEmit(if (up != null) PressInteraction.Release(press) else PressInteraction.Cancel(press))
    }
}

/**
 * Dynamic inline `style={{ width, height }}` read strictly in the measure phase so that
 * updating a signal never recomposes the element, its children, or its parent.
 * Negative, NaN, and infinite values are ignored (falling back to the CSS class size).
 */
fun Modifier.kilnDynamicSize(
    width: (() -> Double)? = null,
    widthPercent: Boolean = false,
    height: (() -> Double)? = null,
    heightPercent: Boolean = false,
    fallbackWidth: Double? = null,
    fallbackHeight: Double? = null,
    basisW: Double? = null,
    basisH: Double? = null,
    minWidth: Double? = null,
    maxWidth: Double? = null,
    minHeight: Double? = null,
    maxHeight: Double? = null,
    edgeW: Double = 0.0,
    edgeH: Double = 0.0,
    contentBox: Boolean = false,
    fillWidthWhenAuto: Boolean = false,
    fillHeightWhenAuto: Boolean = false,
    floorW: Boolean = false,
    floorH: Boolean = false,
): Modifier = layout { measurable, constraints ->
    fun resolve(
        provider: (() -> Double)?,
        percent: Boolean,
        basis: Double?,
        fallback: Double?,
        minDp: Double?,
        maxDp: Double?,
        edge: Double,
        floorPx: Boolean,
    ): Int? {
        var dpVal: Double? = null
        if (provider != null) {
            val raw = provider()
            if (raw.isFinite() && raw >= 0.0) {
                val rawDp = if (percent) basis?.let { it * raw / 100.0 } else raw
                if (rawDp != null) {
                    dpVal = if (contentBox) rawDp + edge else max(rawDp, edge)
                }
            }
        }
        if (dpVal == null) dpVal = fallback
        if (dpVal == null) return null
        if (maxDp != null) dpVal = kotlin.math.min(dpVal, maxDp)
        if (minDp != null) dpVal = max(dpVal, minDp)
        val px = dpVal * density
        return (if (floorPx) floor(px) else px.roundToInt().toDouble()).toInt().coerceAtLeast(0)
    }
    val wPx = resolve(width, widthPercent, basisW, fallbackWidth, minWidth, maxWidth, edgeW, floorW)
    val hPx = resolve(height, heightPercent, basisH, fallbackHeight, minHeight, maxHeight, edgeH, floorH)
    val minW = when {
        wPx != null -> constraints.constrainWidth(wPx)
        fillWidthWhenAuto && constraints.hasBoundedWidth -> {
            val maxCap = maxWidth?.let { constraints.constrainWidth((it * density).roundToInt()) } ?: constraints.maxWidth
            val minCap = minWidth?.let { constraints.constrainWidth((it * density).roundToInt()) } ?: 0
            max(minCap, kotlin.math.min(constraints.maxWidth, maxCap))
        }
        else -> constraints.minWidth
    }
    val maxW = when {
        wPx != null -> minW
        fillWidthWhenAuto && constraints.hasBoundedWidth -> minW
        else -> constraints.maxWidth
    }
    val minH = when {
        hPx != null -> constraints.constrainHeight(hPx)
        fillHeightWhenAuto && constraints.hasBoundedHeight -> {
            val maxCap = maxHeight?.let { constraints.constrainHeight((it * density).roundToInt()) } ?: constraints.maxHeight
            val minCap = minHeight?.let { constraints.constrainHeight((it * density).roundToInt()) } ?: 0
            max(minCap, kotlin.math.min(constraints.maxHeight, maxCap))
        }
        else -> constraints.minHeight
    }
    val maxH = when {
        hPx != null -> minH
        fillHeightWhenAuto && constraints.hasBoundedHeight -> minH
        else -> constraints.maxHeight
    }
    val placeable = measurable.measure(Constraints(minW, maxW, minH, maxH))
    layout(placeable.width, placeable.height) { placeable.placeRelative(0, 0) }
}

/** The content box of the element around a slot, in dp; [height] is `NaN` when it follows the content. */
data class KilnContaining(val width: Double, val height: Double)

val LocalKilnContaining = compositionLocalOf { KilnContaining(Double.NaN, Double.NaN) }
