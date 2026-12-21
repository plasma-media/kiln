package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.SubcomposeLayout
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
    val content: @Composable () -> Unit = {},
)

/**
 * Lays out one CSS tree. Keys are unique within this tree. Supply paint and semantics through
 * each node's modifier and leaf content. Use the outer modifier for host-level Compose concerns.
 */
@Composable
fun KilnLayout(root: LayoutNode, modifier: Modifier = Modifier) {
    val rtl = LocalLayoutDirection.current == ComposeDirection.Rtl
    val nodes = paintOrder(root)
    SubcomposeLayout(modifier = modifier) { constraints ->
        fun dp(px: Int) = px.toDouble() / density
        fun px(dp: Double) = (dp * density).roundToInt()
        val engine = FlexLayout(root, constraints.maxWidth.takeIf { constraints.hasBoundedWidth }?.let(::dp),
            constraints.maxHeight.takeIf { constraints.hasBoundedHeight }?.let(::dp), rtl)
        val bounds = engine.solve()
        val placements = nodes.map { entry ->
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
            val placeable = subcompose(entry.node.key) {
                Layout(content = entry.node.content, modifier = entry.node.modifier) { measurables, constraints ->
                    val children = measurables.map {
                        it.measure(Constraints(maxWidth = contentWidth, maxHeight = contentHeight))
                    }
                    layout(constraints.minWidth, constraints.minHeight) {
                        children.forEach { it.place(contentX - x, contentY - y) }
                    }
                }
            }.single().measure(Constraints.fixed(width, height))
            val clip = entry.clips.fold(null as BoxRect?) { clip, ancestor ->
                val ancestorRect = engine.boxes.getValue(ancestor)
                val border = ancestor.style.border
                val paddingBox = BoxRect(ancestorRect.x + border.left, ancestorRect.y + border.top,
                    ancestorRect.width - border.left - border.right,
                    ancestorRect.height - border.top - border.bottom)
                if (clip == null) paddingBox else intersect(clip, paddingBox)
            }?.let { clip ->
                Rect((px(clip.x) - x).toFloat(), (px(clip.y) - y).toFloat(),
                    (px(clip.right) - x).toFloat(), (px(clip.bottom) - y).toFloat())
            }
            Placement(placeable, x, y, clip)
        }
        layout(constraints.constrainWidth(px(max(0.0, bounds.right))),
            constraints.constrainHeight(px(max(0.0, bounds.bottom)))) {
            placements.forEach { (placeable, x, y, clip) ->
                if (clip == null) placeable.place(x, y)
                else placeable.placeWithLayer(x, y) {
                    shape = ClipShape(clip)
                    this.clip = true
                }
            }
        }
    }
}

private data class Placement(val placeable: androidx.compose.ui.layout.Placeable, val x: Int, val y: Int, val clip: Rect?)
private data class PaintEntry(val node: LayoutNode, val clips: List<LayoutNode>)
private data class PaintLayer(val entry: PaintEntry, val z: Int, val phase: Int, val contents: List<PaintLayer>)

private fun paintOrder(root: LayoutNode): List<PaintEntry> {
    if (root.style.display == LayoutDisplay.None) return emptyList()
    fun layers(parent: LayoutNode, clips: List<LayoutNode>, absoluteClips: List<LayoutNode>,
               positioned: Boolean): List<PaintLayer> {
        val inherited = if (parent.style.overflow == LayoutOverflow.Hidden) clips + parent else clips
        val containingClips = if (parent.style.position != LayoutPosition.Static) inherited else absoluteClips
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
            val descendants = layers(child, childClips, containingClips, isPositioned || positioned)
            val stacking = style.zIndex != null && (isPositioned || flex)
            val own = PaintLayer(PaintEntry(child, childClips), z, phase, if (stacking) descendants else emptyList())
            if (stacking) listOf(own) else listOf(own) + descendants
        }
    }
    fun flatten(layers: List<PaintLayer>): List<PaintEntry> =
        layers.sortedWith(compareBy({ it.phase }, { it.z })).flatMap { listOf(it.entry) + flatten(it.contents) }
    return listOf(PaintEntry(root, emptyList())) + flatten(layers(root, emptyList(), emptyList(), false))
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
