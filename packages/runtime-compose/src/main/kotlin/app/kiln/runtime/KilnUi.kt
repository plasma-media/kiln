package app.kiln.runtime

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import app.kiln.logic.kilnToString

class KilnUiFocus(
    groups: Map<String, FocusGroup>,
    targets: List<FocusTarget>,
    route: String,
    clear: () -> Unit,
) {
    internal val targets = targets.associateBy { it.id }
    private val published = targets.associateBy { it.id }.toMutableMap()
    internal fun update(target: FocusTarget) {
        if (published.put(target.id, target) != target) controller.updateTarget(target)
    }
    internal val actions = mutableMapOf<String, () -> Unit>()
    val controller = KilnFocus(groups, targets, route, clear, activate = { id, _ -> actions[id]?.invoke() })
}

val LocalKilnUiFocus = compositionLocalOf<KilnUiFocus?> { null }
val LocalKilnImage = compositionLocalOf<@Composable (String) -> Painter?> { { null } }

class KilnElementRef(private val requester: FocusRequester) {
    fun focus() { runCatching { requester.requestFocus() } }
}

data class KilnUiRule(
    val className: String,
    val state: String,
    val media: Map<String, String>,
    val values: Map<String, String>,
    val phase: String = "normal",
)

@Composable
fun kilnUiMount(nodes: List<LayoutNode>) {
    val id = remember { Any() }
    val host = LocalKilnUiFocus.current
    val modifier = if (host == null) Modifier else Modifier.kilnFocusHost(host.controller)
    KilnLayout(LayoutNode(id, style = LayoutStyle(direction = FlexDirection.Column), children = nodes), modifier)
}

@Composable
fun kilnUiTextNodes(value: Any?): List<LayoutNode> = when (value) {
    null, is Boolean, Unit -> emptyList()
    else -> listOf(LayoutNode(remember { Any() }, text = KilnText(kilnToString(value), 16f, color = Color.Unspecified)))
}

@Composable
internal fun resolveUiStyles(
    rules: List<KilnUiRule>,
    classes: List<String>,
    disabled: Boolean,
    hovered: Boolean,
    pressed: Boolean,
    focused: Boolean,
    focusVisible: Boolean,
    leaving: Boolean = false,
    phase: String = "normal",
): Map<String, String> {
    val config = LocalConfiguration.current
    val reduced = !android.animation.ValueAnimator.areAnimatorsEnabled()
    return buildMap {
        for (rule in rules) {
            if (rule.className !in classes) continue
            if (rule.phase != phase) continue
            if (!rule.media.all { (feature, bound) ->
                val number = bound.removeSuffix("px").toDoubleOrNull()
                val size = if (feature.endsWith("width")) config.screenWidthDp else config.screenHeightDp
                when {
                    number == null -> feature == "prefers-reduced-motion" && (bound == "reduce") == reduced
                    feature.startsWith("min-") -> size >= number
                    else -> size <= number
                }
            }) continue
            val active = when (rule.state) {
                "base" -> true
                "leaving" -> leaving
                "disabled" -> !leaving && disabled
                "hover" -> !leaving && hovered && !disabled
                "active" -> !leaving && pressed && !disabled
                "focus" -> !leaving && focused && !disabled
                "focus-visible" -> !leaving && focused && !disabled && focusVisible
                else -> false
            }
            if (active) putAll(rule.values)
        }
    }
}

@Composable
fun kilnUiNode(
    tag: String,
    rules: List<KilnUiRule>,
    classes: List<String>,
    children: List<LayoutNode>,
    id: String? = null,
    title: String? = null,
    ref: ((KilnElementRef) -> Unit)? = null,
    onFocus: (() -> Unit)? = null,
    onBlur: (() -> Unit)? = null,
    heading: Double? = null,
    src: String? = null,
    alt: String? = null,
    disabled: Boolean? = null,
    onClick: (() -> Unit)? = null,
    value: String? = null,
    placeholder: String? = null,
    onInput: ((String) -> Unit)? = null,
    onSubmit: ((String) -> Unit)? = null,
    direction: String? = null,
    modal: Boolean? = null,
    keyframes: Map<String, List<Pair<Double, Map<String, String>>>> = emptyMap(),
    onLoad: (() -> Unit)? = null,
    onError: (() -> Unit)? = null,
): LayoutNode {
    val key = remember { Any() }
    val focusHost = LocalKilnUiFocus.current
    val leaving = kilnIsLeaving()
    val target = if (tag == "Button" && !leaving) focusHost?.targets?.get(id) else null
    val interaction = remember { MutableInteractionSource() }
    val hovered by interaction.collectIsHoveredAsState()
    val pressed by interaction.collectIsPressedAsState()
    var focused by remember { mutableStateOf(false) }
    val reduced = !android.animation.ValueAnimator.areAnimatorsEnabled()
    val styles = resolveUiStyles(
        rules = rules,
        classes = classes,
        disabled = disabled == true,
        hovered = hovered,
        pressed = pressed,
        focused = focused,
        focusVisible = target == null || focusHost?.controller?.focusVisible == true,
        leaving = leaving,
        phase = "normal",
    )
    val startingDecls = remember(rules, classes) {
        rules.filter { it.className in classes && it.phase == "starting" }
    }
    val style = layoutStyle(styles, tag)
    val paint = paintStyle(styles)
    val requester = remember { FocusRequester() }
    val handle = remember(requester) { KilnElementRef(requester) }
    val interactiveNode = !leaving && disabled != true
    val listRegistry = LocalKilnVirtualListRegistry.current
    val listItemScope = LocalKilnVirtualListItem.current
    val routeEntry = LocalKilnRouteEntry.current
    if (listRegistry != null && id != null && (tag == "Button" || tag == "Input")) {
        DisposableEffect(listRegistry, id, requester, interactiveNode) {
            if (interactiveNode) {
                listRegistry.focusRequesters[id] = requester
            } else {
                listRegistry.focusRequesters.remove(id)
            }
            onDispose {
                if (listRegistry.focusRequesters[id] === requester) {
                    listRegistry.focusRequesters.remove(id)
                }
            }
        }
    }
    var modifier: Modifier = if (interactiveNode) Modifier.hoverable(interaction, enabled = true) else Modifier
    if (id != null) modifier = modifier.testTag(id)
    if (title != null || alt != null || heading != null) modifier = modifier.semantics {
        (alt ?: title)?.let { contentDescription = it }
        if (heading != null) heading()
    }
    if (!leaving && (tag == "Button" || tag == "Input" || ref != null || onFocus != null || onBlur != null)) {
        modifier = modifier.onFocusChanged {
            val nextFocused = if (tag == "Input") it.hasFocus else it.isFocused
            if (nextFocused != focused) {
                focused = nextFocused
                if (focused) {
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
                    onFocus?.invoke()
                } else {
                    onBlur?.invoke()
                }
            }
        }.focusRequester(requester)
    }
    when (tag) {
        "Button" -> if (!leaving && focusHost != null && target != null) {
            SideEffect {
                focusHost.update(target.copy(disabled = disabled == true, leaving = false))
                if (onClick == null) focusHost.actions.remove(target.id) else focusHost.actions[target.id] = onClick
            }
            DisposableEffect(focusHost, target.id) { onDispose { focusHost.actions.remove(target.id) } }
            modifier = modifier.kilnFocusTarget(focusHost.controller, target.id, requester).semantics {
                role = Role.Button
                onClick { if (disabled == true) false else { focusHost.actions[target.id]?.invoke(); true } }
            }
        } else if (!leaving) {
            modifier = modifier
                .onKeyEvent { event ->
                    if (event.type == KeyEventType.KeyUp &&
                        (event.key == Key.DirectionCenter || event.key == Key.Enter || event.key == Key.NumPadEnter) &&
                        disabled != true
                    ) {
                        onClick?.invoke()
                        true
                    } else false
                }
                .focusable(enabled = disabled != true, interactionSource = interaction)
                .clickable(interaction, null, enabled = disabled != true, role = Role.Button) { onClick?.invoke() }
        }
        "FocusGroup" -> if (!leaving) modifier = modifier.kilnFocusGroup()
        "Overlay" -> if (!leaving && modal == true) {
            val modalScope = id ?: "modal-$key"
            if (focusHost != null) {
                DisposableEffect(focusHost, modalScope) {
                    focusHost.controller.open(modalScope, null)
                    onDispose { focusHost.controller.back() }
                }
            }
            modifier = modifier
                .kilnFocusGroup()
                .clickable(interaction, null, enabled = true) { /* modal isolation: block background clicks */ }
        }
    }
    if (!leaving && ref != null) DisposableEffect(handle) { ref(handle); onDispose {} }
    val ownTextColor = styles["color"]?.let { parseCssColor(it, Color.Unspecified) }?.takeIf { it != Color.Unspecified }
    val text = when {
        tag == "Text" -> children.singleOrNull()?.text
        tag == "Button" && children.isEmpty() && title != null -> KilnText(title, 16f, color = Color.Unspecified)
        else -> null
    }?.let { textStyle(it, styles) }
    val startingFrame = if (startingDecls.isNotEmpty()) {
        val merged = styles + startingDecls.flatMap { it.values.entries }.associate { it.key to it.value }
        KilnStyleFrame(layoutStyle(merged, tag), paintStyle(merged), text?.let { textStyle(it, merged) })
    } else null
    val frame = uiAnimatedStyle(KilnStyleFrame(style, paint, text), styles, reduced, starting = startingFrame, keyframes = keyframes)
    return LayoutNode(key, frame.layout, if (text == null && tag != "Scroll") children else emptyList(), modifier = modifier,
        text = frame.text, paint = frame.paint, interactive = interactiveNode, textColor = ownTextColor) {
        when (tag) {
            "Input" -> BasicTextField(
                value.orEmpty(),
                { onInput?.invoke(it) },
                modifier = if (leaving && id != null) Modifier.testTag(id) else Modifier,
                enabled = interactiveNode,
                singleLine = true, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { onSubmit?.invoke(value.orEmpty()) }),
                decorationBox = { input ->
                    Box {
                        if (value.isNullOrEmpty() && placeholder != null) androidx.compose.foundation.text.BasicText(placeholder)
                        input()
                    }
                })
            "Image" -> if (src != null) KilnImageContent(src, alt, styles["object-fit"], onLoad, onError)
            "Scroll" -> {
                val scroll = rememberScrollState()
                Box(if (direction == "horizontal") Modifier.horizontalScroll(scroll) else Modifier.verticalScroll(scroll)) {
                    kilnUiMount(children)
                }
            }
        }
    }
}
