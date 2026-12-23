package app.kiln.runtime

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import androidx.compose.animation.animateColor
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.hoverable
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.input.pointer.pointerInput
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
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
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
data class KilnInheritedTextStyle(
    val color: Color = Color(0xFFF4F3F8),
    val fontSizeSp: Float = 16f,
    val fontWeight: Int = 400,
    val italic: Boolean = false,
    val lineHeightSp: Float? = null,
    val letterSpacingSp: Float = 0f,
    val uppercase: Boolean = false,
    val tabular: Boolean = false,
)

val LocalKilnTextStyle = compositionLocalOf { KilnInheritedTextStyle() }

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
    val collapsed = if (preLine) {
        value.split(kilnLineBreaks).joinToString("\n") { it.replace(kilnCollapsibleWs, " ").trim(' ') }
    } else {
        value.replace(kilnCollapsibleWs, " ").trim(' ')
    }
    return if (uppercase) collapsed.uppercase() else collapsed
}

fun kilnTextValue(value: Any?): String = when (value) {
    null, is Boolean, Unit -> ""
    else -> kilnToString(value)
}

fun kilnFloorPxDp(dpValue: Double, density: Float): Dp =
    (floor(dpValue * density.toDouble()) / density.toDouble()).dp

fun Double?.kilnPct(pct: Double, dp: Double): Double? = this?.let { it * pct + dp }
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

@Composable
fun kilnMergeTextStyle(
    base: TextStyle,
    explicitColor: Boolean = true,
    explicitSize: Boolean = true,
): TextStyle {
    val ff = LocalKilnFontFamily.current
    if (explicitColor && explicitSize) {
        return if (ff != null) base.copy(fontFamily = ff) else base
    }
    val inherited = LocalKilnTextStyle.current
    return base.copy(
        fontFamily = ff ?: base.fontFamily,
        color = if (explicitColor) base.color else inherited.color,
        fontSize = if (explicitSize) base.fontSize else inherited.fontSizeSp.sp,
    )
}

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
) {
    val leaving = LocalKilnLeaving.current
    val interactive = !leaving && !disabled
    val latestOnFocusChange by rememberUpdatedState(onFocusChange)
    var mod = if (id != null) modifier.testTag(id) else modifier
    if (onFocusChange != null) mod = mod.onFocusChanged { latestOnFocusChange?.invoke(it.hasFocus) }
    if (interactionSource != null && interactive) mod = mod.hoverable(interactionSource)
    val externalText = value.orEmpty()
    val textFieldState = rememberTextFieldState(initialText = externalText)
    val sync = remember(textFieldState) {
        object {
            var lastExternal: String = externalText
            var lastSyncedText: String = externalText
            val pendingEchoes = ArrayDeque<String>()
        }
    }
    val latestOnInput by rememberUpdatedState(onInput)
    val latestOnSubmit by rememberUpdatedState(onSubmit)

    SideEffect {
        if (externalText != sync.lastExternal) {
            val echoIndex = sync.pendingEchoes.indexOf(externalText)
            if (echoIndex >= 0) {
                repeat(echoIndex + 1) { sync.pendingEchoes.removeFirst() }
                sync.lastExternal = externalText
            } else {
                sync.pendingEchoes.clear()
                sync.lastExternal = externalText
                sync.lastSyncedText = externalText
                if (textFieldState.text.toString() != externalText) {
                    textFieldState.setTextAndPlaceCursorAtEnd(externalText)
                }
            }
        }
    }

    LaunchedEffect(textFieldState) {
        snapshotFlow { textFieldState.text.toString() }.collect { current ->
            if (current != sync.lastSyncedText) {
                sync.lastSyncedText = current
                if (current == sync.lastExternal) {
                    // User returned to the last acknowledged external value -> discard stale rejected echoes.
                    sync.pendingEchoes.clear()
                } else {
                    // Drop rejected/divergent pending echoes that are neither prefixes of nor prefixed by `current`.
                    val iter = sync.pendingEchoes.iterator()
                    while (iter.hasNext()) {
                        val pending = iter.next()
                        if (!current.startsWith(pending) && !pending.startsWith(current)) {
                            iter.remove()
                        }
                    }
                    if (sync.pendingEchoes.size >= 64) sync.pendingEchoes.removeFirst()
                    sync.pendingEchoes.addLast(current)
                }
                latestOnInput?.invoke(current)
            }
        }
    }

    BasicTextField(
        state = textFieldState,
        modifier = mod,
        interactionSource = interactionSource,
        enabled = interactive,
        lineLimits = TextFieldLineLimits.SingleLine,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        onKeyboardAction = { latestOnSubmit?.invoke(textFieldState.text.toString()) },
        decorator = { innerTextField ->
            Box {
                if (textFieldState.text.isEmpty() && placeholder != null) {
                    BasicText(placeholder)
                }
                innerTextField()
            }
        },
    )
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
        )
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
            Box(Modifier.kilnFocusHost(existingHost.controller)) {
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
        Box(Modifier.kilnFocusHost(host.controller)) {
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
    val group = remember(focusHost.controller.route, focusHost.controller.scope, focusKind, targets, edges, entry) {
        FocusGroup(
            route = focusHost.controller.route,
            scope = focusHost.controller.scope ?: "page",
            kind = focusKind,
            targets = targets,
            edges = edges,
            entry = entry,
        )
    }
    val binding = remember(listId, outerListId, outerKey) {
        if (listId != null || outerListId != null) FocusGroupScrollBinding(listId, outerListId, outerKey) else null
    }
    DisposableEffect(focusHost, id, group, binding) {
        focusHost.registerGroup(id, group, binding)
        onDispose { focusHost.unregisterGroup(id) }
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

@Composable
fun KilnModalOverlayEffect(id: String?, modal: Boolean) {
    if (!modal || LocalKilnLeaving.current) return
    val focusHost = LocalKilnUiFocus.current ?: return
    val modalScope = id ?: remember { "modal-${Any().hashCode()}" }
    DisposableEffect(focusHost, modalScope) {
        focusHost.controller.open(modalScope, null)
        onDispose { focusHost.controller.back() }
    }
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
): Modifier {
    LocalKilnRecompositionObserver.current?.invoke("btn:${id ?: ""}")
    val leaving = LocalKilnLeaving.current
    val focusHost = LocalKilnUiFocus.current
    val listRegistry = LocalKilnVirtualListRegistry.current
    val listItemScope = LocalKilnVirtualListItem.current
    val routeEntry = LocalKilnRouteEntry.current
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
    var wasFocused by remember { mutableStateOf(false) }

    var mod = this
    if (id != null) mod = mod.testTag(id)
    if (title != null) mod = mod.semantics { contentDescription = title }
    if (leaving) return mod

    if (interactiveNode) {
        mod = mod.hoverable(interaction, enabled = true)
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

    return if (focusHost != null && target != null) {
        SideEffect {
            focusHost.update(target.copy(disabled = disabled, leaving = false))
            val click = latestOnClick.value
            if (click == null) focusHost.actions.remove(target.id) else focusHost.actions[target.id] = click
        }
        DisposableEffect(focusHost, target.id) { onDispose { focusHost.actions.remove(target.id) } }
        // Before the focus target: its own gesture detector must see the pointer first.
        val pressed = if (interactionSource != null && !disabled) mod.kilnPressSource(interaction) else mod
        pressed.kilnFocusTarget(focusHost.controller, target.id, requester).semantics {
            role = Role.Button
            onClick { if (disabled) false else { focusHost.actions[target.id]?.invoke(); true } }
        }
    } else {
        mod
            .onKeyEvent { event ->
                if (event.type == KeyEventType.KeyUp &&
                    (event.key == Key.DirectionCenter || event.key == Key.Enter || event.key == Key.NumPadEnter) &&
                    !disabled
                ) {
                    latestOnClick.value?.invoke()
                    true
                } else false
            }
            .focusable(enabled = !disabled, interactionSource = interaction)
            .clickable(interaction, null, enabled = !disabled, role = Role.Button) {
                latestOnClick.value?.invoke()
            }
    }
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
    } else {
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
            val current = rememberUpdatedState(item)
            val position = rememberUpdatedState(index.toDouble())
            content({ current.value }, { position.value })
        }
    }
}

/**
 * What the content of a leaving `<Show>` reads: the last value of `when` which showed it — the current
 * one is already falsy, and the content is still there.
 */
@Composable
fun <T> kilnShowValue(value: T): () -> (T & Any) {
    val current = rememberUpdatedState(value)
    val last = remember { arrayOfNulls<Any>(1) }
    return remember {
        {
            current.value.also { if (kilnUiTruthy(it)) last[0] = it }
            @Suppress("UNCHECKED_CAST")
            (requireNotNull(last[0]) as (T & Any))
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
    val behindCount = (overscan?.toInt() ?: 1).coerceAtLeast(0)
    val unitSizeDp = (itemSize ?: estimatedItemSize ?: 150.0).coerceAtLeast(1.0)
    val cacheWindow = remember(prefetchCount, behindCount, unitSizeDp) {
        LazyLayoutCacheWindow(
            ahead = (prefetchCount * unitSizeDp).dp,
            behind = (behindCount * unitSizeDp).dp,
        )
    }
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
    if (registry != null && id != null) {
        DisposableEffect(registry, id, listState) {
            registry.lists[id] = KilnVirtualListRegistry.Entry(
                state = listState,
                keys = { latestKeys },
                setActiveKey = { activeFocusKeyRef[0] = it },
            )
            onDispose { registry.lists.remove(id) }
        }
    }

    LaunchedEffect(keys) {
        val target = tracker.relocate(keys)
        if (target != null) {
            listState.scrollToItem(target.first, target.second)
        }
    }

    LaunchedEffect(listState) {
        snapshotFlow {
            val info = listState.layoutInfo
            val visibleIndices = info.visibleItemsInfo.map { it.index }
            Triple(
                listState.firstVisibleItemIndex to listState.firstVisibleItemScrollOffset,
                visibleIndices,
                info.totalItemsCount,
            )
        }.distinctUntilChanged().collect { (first, visibleIndices, total) ->
            val currentKeys = latestKeys
            if (currentKeys.isNotEmpty()) {
                tracker.recordPosition(currentKeys, first.first, first.second)
                tracker.anchorKey?.let { ak ->
                    latestOnAnchorChange?.invoke(ak, first.second.toDouble())
                }
                val visibleKeyList = visibleIndices.mapNotNull { currentKeys.getOrNull(it) }
                val activeFocusKey = activeFocusKeyRef[0]
                val mounted = if (activeFocusKey != null && activeFocusKey in currentKeys && activeFocusKey !in visibleKeyList) {
                    visibleKeyList + activeFocusKey
                } else visibleKeyList
                latestOnVisibleKeys?.invoke(mounted.toMutableList())

                val lastVisible = visibleIndices.maxOrNull() ?: -1
                val threshold = (total - 1 - prefetchCount.coerceAtLeast(1)).coerceAtLeast(0)
                if (total > 0 && lastVisible >= threshold && reachEndTriggeredForSize != total) {
                    reachEndTriggeredForSize = total
                    latestOnReachEnd?.invoke()
                }
            }
        }
    }

    val taggedModifier = if (id != null) modifier.testTag(id) else modifier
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
        scroller.endPadding = { listState.layoutInfo.afterContentPadding }
        val listModifier = taggedModifier.onPlaced { scroller.viewport = it }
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
                    KilnVirtualListItemWrapper(id, keys[index], parentItemScope, { activeFocusKeyRef[0] = it }) {
                        val currentItem = rememberUpdatedState(item)
                        val currentIndex = rememberUpdatedState(index.toDouble())
                        content({ currentItem.value }, { currentIndex.value })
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
                    KilnVirtualListItemWrapper(id, keys[index], parentItemScope, { activeFocusKeyRef[0] = it }) {
                        val currentItem = rememberUpdatedState(item)
                        val currentIndex = rememberUpdatedState(index.toDouble())
                        content({ currentItem.value }, { currentIndex.value })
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
    Box((if (scroller != null) Modifier.kilnInstantReveal(scroller) else Modifier).onFocusChanged { state ->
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
