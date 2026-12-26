package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorProducer
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.text.TextStyle

/**
 * The themed tokens of a project: their values under no theme, and what each `[data-theme]` gives
 * them — a [Color], or the index of the themed token whose value it takes.
 */
@Immutable
class KilnThemeSet(internal val root: List<Color>, internal val themes: Map<String, Map<Int, Any>>) {
    internal val base: KilnTheme = KilnTheme(this, null) { null }
}

/**
 * The tokens as one element with `data-theme` computes them. The object stays the same when the
 * theme changes; only who reads a colour sees the change — a draw phase redraws, nothing recomposes.
 */
@Stable
class KilnTheme internal constructor(
    internal val set: KilnThemeSet,
    private val parent: KilnTheme?,
    name: () -> String?,
) {
    private val colors: List<Color> by derivedStateOf {
        val outer = parent?.colors ?: set.root
        val own = name()?.let { set.themes[it] } ?: return@derivedStateOf outer
        val result = outer.toMutableList()
        val done = BooleanArray(outer.size)
        // A reference takes what this element computes, from its own theme or from above.
        fun compute(index: Int): Color {
            if (!done[index]) {
                when (val value = own[index]) {
                    is Color -> result[index] = value
                    is Int -> result[index] = compute(value)
                }
                done[index] = true
            }
            return result[index]
        }
        for (index in own.keys) compute(index)
        result
    }

    fun color(index: Int): Color = colors[index]

    private val refs = arrayOfNulls<KilnColorRef>(set.root.size)
    fun ref(index: Int): KilnColorRef = refs[index] ?: KilnColorRef(this, index).also { refs[index] = it }
}

/** One themed colour of one element, read by whoever paints with it. */
@Stable
class KilnColorRef internal constructor(private val theme: KilnTheme, private val index: Int) : ColorProducer {
    override fun invoke(): Color = theme.color(index)
    override fun equals(other: Any?): Boolean = other is KilnColorRef && other.theme === theme && other.index == index
    override fun hashCode(): Int = System.identityHashCode(theme) * 31 + index
}

val LocalKilnTheme = staticCompositionLocalOf<KilnTheme?> { null }

/** The theme where this is composed; the one of a different project's set is not this one's. */
@Composable
fun kilnTheme(set: KilnThemeSet): KilnTheme = LocalKilnTheme.current?.takeIf { it.set === set } ?: set.base

/** A themed colour read in composition: the caller recomposes when it changes. */
@Composable
fun kilnColor(set: KilnThemeSet, index: Int): Color = kilnTheme(set).color(index)

/** A themed colour to be read later, by a draw phase. */
@Composable
fun kilnColorRef(set: KilnThemeSet, index: Int): KilnColorRef = kilnTheme(set).ref(index)

/** `data-theme` of an element: [name] is read by who reads a colour, not by this composition. */
@Composable
fun KilnThemed(set: KilnThemeSet, name: () -> String?, content: @Composable () -> Unit) {
    val parent = kilnTheme(set)
    val current = rememberUpdatedState(name)
    val theme = remember(set, parent) { KilnTheme(set, parent) { current.value() } }
    CompositionLocalProvider(LocalKilnTheme provides theme, content = content)
}

/** `background-color` of a themed token, read in the draw phase. */
fun Modifier.kilnThemeFill(color: KilnColorRef, shape: Shape = RectangleShape): Modifier = drawBehind {
    if (shape === RectangleShape) drawRect(color())
    else drawOutline(shape.createOutline(size, layoutDirection, this), color())
}

/** A text field draws with a value: the themed colour it declares, or the one it inherits. */
@Composable
fun TextStyle.kilnPainted(own: KilnColorRef?, declared: Boolean): TextStyle {
    val color = own ?: if (declared) null else LocalKilnTextStyle.current.themed
    return if (color == null) this else copy(color = color())
}
