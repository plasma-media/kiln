package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.layout.SubcomposeMeasureScope
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection as ComposeDirection
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** The modifier and content belong to the node's own box. Child nodes use CSS layout. */
class LayoutNode(
    val key: Any,
    val style: LayoutStyle = LayoutStyle(),
    val children: List<LayoutNode> = emptyList(),
    val intrinsic: LayoutIntrinsic? = null,
    val modifier: Modifier = Modifier,
    val text: KilnText? = null,
    val paint: KilnPaint? = null,
    val interactive: Boolean = true,
    val textColor: androidx.compose.ui.graphics.Color? = null,
    val content: @Composable () -> Unit = {},
) {
    constructor(
        key: Any, style: LayoutStyle, children: List<LayoutNode>, intrinsic: LayoutIntrinsic?,
        modifier: Modifier, leafContent: @Composable () -> Unit,
    ) : this(key, style, children, intrinsic, modifier, null, null, true, null, leafContent)
}

/**
 * Lays out one CSS tree. Keys are unique within this tree. Supply paint and semantics through
 * each node's modifier and leaf content. Use the outer modifier for host-level Compose concerns.
 */
@Composable
fun KilnLayout(root: LayoutNode, modifier: Modifier = Modifier) {
    val textEnv = rememberKilnTextEnvironment()
    CompositionLocalProvider(LocalKilnTextEnvironment provides textEnv) {
        KilnLayoutTree(root, modifier, textEnv)
    }
}

@Composable
private fun KilnLayoutTree(root: LayoutNode, modifier: Modifier, textEnv: KilnTextEnvironment) {
    val direction = LocalLayoutDirection.current
    val preparedRoot = prepareText(root, direction, textEnv)
    val nodes = paintOrder(preparedRoot, direction)
    SubcomposeLayout(modifier = modifier) { constraints ->
        fun dp(px: Int) = px.toDouble() / density
        fun px(dp: Double) = (dp * density).roundToInt()
        val engine = FlexLayout(preparedRoot, constraints.maxWidth.takeIf { constraints.hasBoundedWidth }?.let(::dp),
            constraints.maxHeight.takeIf { constraints.hasBoundedHeight }?.let(::dp), direction == ComposeDirection.Rtl)
        val bounds = engine.solve()
        fun paddingBox(node: LayoutNode): BoxRect {
            val rect = engine.boxes.getValue(node)
            val border = node.style.border
            return BoxRect(rect.x + border.left, rect.y + border.top,
                rect.width - border.left - border.right, rect.height - border.top - border.bottom)
        }
        fun shape(clips: List<LayoutNode>, x: Int, y: Int): Shape? {
            if (clips.isEmpty()) return null
            fun relative(rect: BoxRect) = Rect(
                (px(rect.x) - x).toFloat(), (px(rect.y) - y).toFloat(),
                (px(rect.right) - x).toFloat(), (px(rect.bottom) - y).toFloat(),
            )
            if (clips.none { it.paint != null }) {
                return ClipShape(relative(clips.map(::paddingBox).reduce(::intersect)))
            }
            val outline = clips.map { ancestor ->
                val outer = relative(engine.boxes.getValue(ancestor))
                val border = ancestor.style.border.toPixels(density)
                val corners = ancestor.paint?.radius ?: KilnCorners(LayoutLength())
                Path().apply { addRoundRect(corners.resolve(outer, density).inset(border)) }
            }.reduce { a, b -> Path.combine(PathOperation.Intersect, a, b) }
            return PathClipShape(outline)
        }
        fun SubcomposeMeasureScope.placeEntry(entry: PaintEntry): Placement {
            val rect = engine.boxes.getValue(entry.node)
            val x = px(rect.x)
            val y = px(rect.y)
            val width = max(0, px(rect.right) - x)
            val height = max(0, px(rect.bottom) - y)
            val content = engine.contents.getValue(entry.node)
            val contentX = px(content.x)
            val contentY = px(content.y)
            val contentWidth = max(0, px(content.right) - contentX)
            val contentHeight = max(0, px(content.bottom) - contentY)
            val contentClip = if (entry.node.style.overflow == LayoutOverflow.Hidden)
                shape(listOf(entry.node), contentX, contentY) else null
            val placeable = subcompose(entry.node.key) {
                CompositionLocalProvider(LocalLayoutDirection provides entry.direction) {
                    val shadowCache = remember { KilnShadowCache() }
                    DisposableEffect(shadowCache) {
                        onDispose { shadowCache.clear() }
                    }
                    val paint = remember(entry.node.paint, entry.node.style.border, shadowCache) {
                        entry.node.paint?.modifier(entry.node.style.border, shadowCache) ?: Modifier
                    }
                    val effects = remember(entry.node.paint) {
                        entry.node.paint?.effectModifier() ?: Modifier
                    }
                    val ownBox: @Composable () -> Unit = {
                        Layout(content = entry.node.content, modifier = (if (entry.node.interactive) entry.node.modifier else Modifier).then(paint)) { measurables, constraints ->
                            val children = measurables.map {
                                it.measure(Constraints(maxWidth = contentWidth, maxHeight = contentHeight))
                            }
                            layout(constraints.minWidth, constraints.minHeight) {
                                children.forEach { child ->
                                    if (contentClip == null) child.place(contentX - x, contentY - y)
                                    else child.placeWithLayer(contentX - x, contentY - y) {
                                        shape = contentClip
                                        clip = true
                                    }
                                }
                            }
                        }
                    }
                    if (entry.group.isEmpty()) {
                        Layout(content = ownBox, modifier = effects) { measurables, constraints ->
                            val own = measurables.single().measure(constraints)
                            layout(own.width, own.height) { own.place(0, 0) }
                        }
                    } else SubcomposeLayout(modifier = effects) { constraints ->
                        val own = subcompose(GroupSurface, ownBox).single().measure(constraints)
                        val children = entry.group.map { placeEntry(it) }
                        layout(own.width, own.height) {
                            own.place(0, 0)
                            children.forEach { place(it, x, y) }
                        }
                    }
                }
            }.single().measure(Constraints.fixed(width, height))
            val clip = shape(entry.clips, x, y)
            return Placement(placeable, x, y, clip)
        }
        val placements = nodes.map { placeEntry(it) }
        layout(constraints.constrainWidth(px(max(0.0, bounds.right))),
            constraints.constrainHeight(px(max(0.0, bounds.bottom)))) {
            placements.forEach { place(it, 0, 0) }
        }
    }
}

@Composable
private fun prepareText(
    node: LayoutNode,
    inherited: ComposeDirection,
    textEnv: KilnTextEnvironment,
    parentInteractive: Boolean = true,
    inheritedColor: androidx.compose.ui.graphics.Color? = null,
): LayoutNode {
    if (node.style.display == LayoutDisplay.None) return node
    val direction = nodeDirection(node, inherited)
    val interactive = parentInteractive && node.interactive
    val effectiveColor = node.textColor ?: inheritedColor
    val resolvedText = node.text?.let { t ->
        if (t.color == androidx.compose.ui.graphics.Color.Unspecified) {
            t.copy(color = effectiveColor ?: androidx.compose.ui.graphics.Color.Black)
        } else t
    }
    val text = resolvedText?.prepare(direction, node.style.overflow == LayoutOverflow.Hidden, interactive, textEnv)
    val children = node.children.map { child ->
        androidx.compose.runtime.key(child.key) { prepareText(child, direction, textEnv, interactive, effectiveColor) }
    }
    if (interactive == node.interactive && text == null && children.zip(node.children).all { (a, b) -> a === b }) return node
    return LayoutNode(node.key, node.style, children, text?.intrinsic ?: node.intrinsic, node.modifier,
        paint = node.paint, interactive = interactive, textColor = node.textColor, content = if (text == null) node.content else ({
            Layout(content = {}, modifier = text.modifier) { _, constraints ->
                val baseline = text.intrinsic.baseline
                    ?.invoke(constraints.maxWidth.toDouble() / density)
                    ?.let { mapOf<AlignmentLine, Int>(FirstBaseline to (it * density).roundToInt()) }.orEmpty()
                layout(constraints.maxWidth, constraints.maxHeight, baseline) {}
            }
        }))
}

private fun nodeDirection(node: LayoutNode, inherited: ComposeDirection) = when (node.style.layoutDirection) {
    LayoutDirection.Ltr -> ComposeDirection.Ltr
    LayoutDirection.Rtl -> ComposeDirection.Rtl
    null -> inherited
}

private data object GroupSurface

private fun Placeable.PlacementScope.place(placement: Placement, originX: Int, originY: Int) {
    val (placeable, x, y, clip) = placement
    if (clip == null) placeable.place(x - originX, y - originY)
    else placeable.placeWithLayer(x - originX, y - originY) {
        shape = clip
        this.clip = true
    }
}

private data class Placement(val placeable: androidx.compose.ui.layout.Placeable, val x: Int, val y: Int, val clip: Shape?)
private data class PaintEntry(
    val node: LayoutNode, val clips: List<LayoutNode>, val direction: ComposeDirection,
    val group: List<PaintEntry> = emptyList(),
)
private data class PaintLayer(val entry: PaintEntry, val z: Int, val phase: Int, val contents: List<PaintLayer>)

private fun paintOrder(root: LayoutNode, hostDirection: ComposeDirection): List<PaintEntry> {
    if (root.style.display == LayoutDisplay.None) return emptyList()
    fun flatten(layers: List<PaintLayer>): List<PaintEntry> =
        layers.sortedWith(compareBy({ it.phase }, { it.z })).flatMap { listOf(it.entry) + flatten(it.contents) }
    fun layers(parent: LayoutNode, clips: List<LayoutNode>, absoluteClips: List<LayoutNode>,
               positioned: Boolean, inheritedDirection: ComposeDirection): List<PaintLayer> {
        val inherited = if (parent.style.overflow == LayoutOverflow.Hidden) clips + parent else clips
        val containingClips = if (parent.establishesContainingBlock()) inherited else absoluteClips
        val flex = parent.style.display == LayoutDisplay.Flex || parent.style.display == LayoutDisplay.InlineFlex
        return parent.children.flatMap { child ->
            val style = child.style
            if (style.display == LayoutDisplay.None) return@flatMap emptyList()
            if (!flex && style.position != LayoutPosition.Absolute) {
                error("Block and inline-block only accept isolated content and absolute children")
            }
            val isPositioned = style.position != LayoutPosition.Static
            val z = style.zIndex?.takeIf { isPositioned || flex } ?: 0
            val childClips = if (style.position == LayoutPosition.Absolute) containingClips else inherited
            val phase = when {
                z < 0 -> -1
                z > 0 -> 2
                isPositioned || positioned || style.zIndex != null -> 1
                else -> 0
            }
            val childDirection = nodeDirection(child, inheritedDirection)
            if (child.paint?.groupsContent == true) {
                val descendants = layers(child, emptyList(), emptyList(), false, childDirection)
                return@flatMap listOf(PaintLayer(PaintEntry(child, childClips, childDirection, flatten(descendants)), z, phase, emptyList()))
            }
            val descendants = layers(child, childClips, containingClips, isPositioned || positioned, childDirection)
            val stacking = style.zIndex != null && (isPositioned || flex)
            val own = PaintLayer(PaintEntry(child, childClips, childDirection), z, phase, if (stacking) descendants else emptyList())
            if (stacking) listOf(own) else listOf(own) + descendants
        }
    }
    val rootDirection = nodeDirection(root, hostDirection)
    val positioned = root.style.position != LayoutPosition.Static
    val rootEntry = PaintEntry(root, emptyList(), rootDirection)
    val descendants = layers(root, emptyList(), emptyList(), positioned, rootDirection)
    if (root.paint?.groupsContent == true) return listOf(rootEntry.copy(group = flatten(descendants)))
    if (positioned && root.style.zIndex != null) return listOf(rootEntry) + flatten(descendants)
    return flatten(listOf(PaintLayer(rootEntry, 0, if (positioned) 1 else 0, emptyList())) + descendants)
}

private fun intersect(a: BoxRect, b: BoxRect): BoxRect {
    val left = max(a.x, b.x)
    val top = max(a.y, b.y)
    return BoxRect(left, top, max(0.0, min(a.right, b.right) - left), max(0.0, min(a.bottom, b.bottom) - top))
}

private data class ClipShape(val bounds: Rect) : Shape {
    override fun createOutline(size: Size, layoutDirection: ComposeDirection, density: Density): Outline =
        Outline.Rectangle(bounds)
}

private class PathClipShape(private val path: Path) : Shape {
    override fun createOutline(size: Size, layoutDirection: ComposeDirection, density: Density): Outline =
        Outline.Generic(path)
}

internal fun LayoutNode.establishesContainingBlock(): Boolean = style.position != LayoutPosition.Static ||
    paint?.transform?.isNotEmpty() == true || paint?.filters?.isNotEmpty() == true
