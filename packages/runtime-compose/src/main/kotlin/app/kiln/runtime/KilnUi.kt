package app.kiln.runtime

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import app.kiln.logic.kilnToString

val LocalKilnImage = compositionLocalOf<@Composable (String) -> Painter?> { { null } }

class KilnElementRef(private val requester: FocusRequester) {
    fun focus() { requester.requestFocus() }
}

data class KilnUiRule(val className: String, val state: String, val media: Map<String, String>, val values: Map<String, String>)

@Composable
fun kilnUiMount(nodes: List<LayoutNode>) {
    val id = remember { Any() }
    KilnLayout(LayoutNode(id, style = LayoutStyle(direction = FlexDirection.Column), children = nodes))
}

@Composable
fun kilnUiTextNodes(value: Any?): List<LayoutNode> = when (value) {
    null, is Boolean, Unit -> emptyList()
    else -> listOf(LayoutNode(remember { Any() }, text = KilnText(kilnToString(value), 16f)))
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
): LayoutNode {
    val key = remember { Any() }
    val config = LocalConfiguration.current
    val interaction = remember { MutableInteractionSource() }
    val hovered by interaction.collectIsHoveredAsState()
    val pressed by interaction.collectIsPressedAsState()
    var focused by remember { mutableStateOf(false) }
    val styles = buildMap {
        for (rule in rules) {
            if (rule.className !in classes) continue
            if (!rule.media.all { (feature, bound) ->
                val number = bound.removeSuffix("px").toDoubleOrNull()
                val size = if (feature.endsWith("width")) config.screenWidthDp else config.screenHeightDp
                when {
                    number == null -> feature == "prefers-reduced-motion" && bound == "no-preference"
                    feature.startsWith("min-") -> size >= number
                    else -> size <= number
                }
            }) continue
            val active = when (rule.state) {
                "base" -> true
                "disabled" -> disabled == true
                "hover" -> hovered && disabled != true
                "active" -> pressed && disabled != true
                "focus", "focus-visible" -> focused && disabled != true
                else -> false
            }
            if (active) putAll(rule.values)
        }
    }
    val style = layoutStyle(styles, tag)
    val paint = paintStyle(styles)
    val requester = remember { FocusRequester() }
    val handle = remember(requester) { KilnElementRef(requester) }
    var modifier: Modifier = Modifier.hoverable(interaction, enabled = disabled != true)
    if (id != null) modifier = modifier.testTag(id)
    if (title != null || alt != null || heading != null) modifier = modifier.semantics {
        (alt ?: title)?.let { contentDescription = it }
        if (heading != null) heading()
    }
    if (tag == "Button" || tag == "Input" || ref != null) {
        modifier = modifier.focusRequester(requester).onFocusChanged {
            if (it.isFocused != focused) {
                focused = it.isFocused
                if (focused) onFocus?.invoke() else onBlur?.invoke()
            }
        }
    }
    when (tag) {
        "Button" -> modifier = modifier.clickable(interaction, null, enabled = disabled != true, role = Role.Button) { onClick?.invoke() }
        "FocusGroup" -> modifier = modifier.kilnFocusGroup()
        "Overlay" -> if (modal == true) modifier = modifier.kilnFocusGroup()
    }
    if (ref != null) DisposableEffect(handle) { ref(handle); onDispose {} }
    val text = when {
        tag == "Text" -> children.singleOrNull()?.text
        tag == "Button" && children.isEmpty() && title != null -> KilnText(title, 16f)
        else -> null
    }?.let { textStyle(it, styles) }
    val image = if (tag == "Image" && src != null) LocalKilnImage.current(src) else null
    return LayoutNode(key, style, if (text == null && tag != "Scroll") children else emptyList(), modifier = modifier,
        text = text, paint = paint, interactive = disabled != true) {
        when (tag) {
            "Input" -> BasicTextField(value.orEmpty(), { onInput?.invoke(it) }, enabled = disabled != true,
                singleLine = true, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { onSubmit?.invoke(value.orEmpty()) }),
                decorationBox = { input ->
                    Box {
                        if (value.isNullOrEmpty() && placeholder != null) androidx.compose.foundation.text.BasicText(placeholder)
                        input()
                    }
                })
            "Image" -> if (image != null) Image(image, contentDescription = alt)
            "Scroll" -> {
                val scroll = rememberScrollState()
                Box(if (direction == "horizontal") Modifier.horizontalScroll(scroll) else Modifier.verticalScroll(scroll)) {
                    kilnUiMount(children)
                }
            }
        }
    }
}
