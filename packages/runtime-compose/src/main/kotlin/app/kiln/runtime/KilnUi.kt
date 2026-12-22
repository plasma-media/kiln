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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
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
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import app.kiln.logic.kilnToString
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

internal data class FocusGroupScrollBinding(
    val listId: String?,
    val outerListId: String?,
    val outerKey: String?,
)

class KilnUiFocus(
    groups: Map<String, FocusGroup> = emptyMap(),
    targets: List<FocusTarget> = emptyList(),
    route: String = "home",
    private val registry: KilnVirtualListRegistry? = null,
    private val scope: CoroutineScope? = null,
    clear: () -> Unit = {},
) {
    constructor(
        groups: Map<String, FocusGroup>,
        targets: List<FocusTarget>,
        route: String,
        clear: () -> Unit,
    ) : this(groups, targets, route, null, null, clear)
    internal val targets = mutableStateMapOf<String, FocusTarget>().apply {
        targets.forEach { put(it.id, it) }
    }
    private val published = targets.associateBy { it.id }.toMutableMap()
    private val zoneBindings = mutableMapOf<String, FocusGroupScrollBinding>()
    private var initialFocusClaimed = false
    internal fun update(target: FocusTarget) {
        if (published.put(target.id, target) != target) controller.updateTarget(target)
    }
    internal val actions = mutableMapOf<String, () -> Unit>()

    val controller = KilnFocus(
        groups = groups,
        targets = targets,
        route = route,
        clearFocus = clear,
        activate = { id, _ -> actions[id]?.invoke() },
        materialize = { request, _ ->
            val reg = registry
            val coroutines = scope
            val zone = this.targets[request.target]?.zone
            val binding = zone?.let { zoneBindings[it] }
            if (reg != null && coroutines != null && binding != null) {
                val job = coroutines.launch {
                    if (binding.outerListId != null && binding.outerKey != null && binding.listId !in reg.lists) {
                        reg.scrollToKey(binding.outerListId, binding.outerKey)
                        withFrameNanos { }
                    }
                    if (binding.listId != null) {
                        var attempts = 0
                        while (attempts < 20) {
                            if (reg.scrollToKey(binding.listId, request.target)) break
                            withFrameNanos { }
                            attempts++
                        }
                    }
                }
                ({ job.cancel() })
            } else null
        },
        autoPlace = registry != null,
    )

    internal fun registerGroup(
        id: String,
        group: FocusGroup,
        binding: FocusGroupScrollBinding?,
    ) {
        if (binding != null) zoneBindings[id] = binding else zoneBindings.remove(id)
        controller.registerGroup(id, group)
        for (targetId in group.targets) {
            if (targetId !in targets) {
                val ft = FocusTarget(targetId, id)
                targets[targetId] = ft
                published[targetId] = ft
            }
        }
    }

    internal fun unregisterGroup(id: String) {
        zoneBindings.remove(id)
        val old = controller.groups[id]
        controller.unregisterGroup(id)
        if (old != null) {
            for (targetId in old.targets) {
                if (targets[targetId]?.zone == id) {
                    targets.remove(targetId)
                    published.remove(targetId)
                }
            }
        }
    }

    internal fun claimInitialFocus(targetId: String): Boolean {
        if (initialFocusClaimed) return true
        if (!controller.usable(targetId, live = true)) return false
        controller.request(targetId)
        if (controller.focus == targetId) {
            initialFocusClaimed = true
            return true
        }
        return false
    }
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
fun kilnUiMount(content: @Composable () -> List<LayoutNode>) {
    val existingHost = LocalKilnUiFocus.current
    val existingRegistry = LocalKilnVirtualListRegistry.current
    if (existingHost != null) {
        kilnUiMount(content())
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
    ) {
        kilnUiMount(content())
    }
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
    val width = config.screenWidthDp
    val height = config.screenHeightDp
    val matching = remember(rules, classes, phase, width, height, reduced) {
        rules.filter { rule ->
            rule.className in classes && rule.phase == phase && rule.media.all { (feature, bound) ->
                val number = bound.removeSuffix("px").toDoubleOrNull()
                val size = if (feature.endsWith("width")) width else height
                when {
                    number == null -> feature == "prefers-reduced-motion" && (bound == "reduce") == reduced
                    feature.startsWith("min-") -> size >= number
                    else -> size <= number
                }
            }
        }
    }
    return remember(matching, leaving, disabled, hovered, pressed, focused, focusVisible) {
        buildMap {
            for (rule in matching) {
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
        focusVisible = focused && (target == null || focusHost?.controller?.focusVisible == true),
        leaving = leaving,
        phase = "normal",
    )
    val startingDecls = remember(rules, classes) {
        rules.filter { it.className in classes && it.phase == "starting" }
    }
    val style = remember(styles, tag) { layoutStyle(styles, tag) }
    val paint = remember(styles) { paintStyle(styles) }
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
        "FocusGroup" -> if (!leaving) {
            if (focusHost != null && id != null && targets != null) {
                val focusKind = when (kind) {
                    "rail" -> FocusKind.Rail
                    "grid" -> FocusKind.Grid
                    "modal" -> FocusKind.Modal
                    "anchor" -> FocusKind.Anchor
                    "spatial" -> FocusKind.Spatial
                    else -> FocusKind.Shelf
                }
                val edges = buildMap {
                    left?.let { put(FocusDirection.Left, it) }
                    right?.let { put(FocusDirection.Right, it) }
                    up?.let { put(FocusDirection.Up, it) }
                    down?.let { put(FocusDirection.Down, it) }
                }
                val group = FocusGroup(
                    route = focusHost.controller.route,
                    scope = focusHost.controller.scope ?: "page",
                    kind = focusKind,
                    targets = targets,
                    edges = edges,
                    entry = entry,
                )
                val binding = if (listId != null || outerListId != null) {
                    FocusGroupScrollBinding(listId, outerListId, outerKey)
                } else null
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
            modifier = modifier.kilnFocusGroup()
        }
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
            "Input" -> {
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
                            if (sync.pendingEchoes.size >= 64) sync.pendingEchoes.removeFirst()
                            sync.pendingEchoes.addLast(current)
                            latestOnInput?.invoke(current)
                        }
                    }
                }
                BasicTextField(
                    state = textFieldState,
                    modifier = if (leaving && id != null) Modifier.testTag(id) else Modifier,
                    enabled = interactiveNode,
                    lineLimits = TextFieldLineLimits.SingleLine,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    onKeyboardAction = { latestOnSubmit?.invoke(textFieldState.text.toString()) },
                    decorator = { innerTextField ->
                        Box {
                            if (textFieldState.text.isEmpty() && placeholder != null) {
                                androidx.compose.foundation.text.BasicText(placeholder)
                            }
                            innerTextField()
                        }
                    },
                )
            }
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
