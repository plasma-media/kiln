package app.kiln.runtime

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

internal data class BoxSize(val width: Double, val height: Double)
internal data class BoxRect(val x: Double, val y: Double, val width: Double, val height: Double) {
    val right get() = x + width
    val bottom get() = y + height
}
private data class Basis(val width: Double?, val height: Double?)
private data class Limits(val min: Double, val max: Double) {
    fun clamp(value: Double) = value.coerceIn(min, max)
}

internal class FlexLayout(private val root: LayoutNode, width: Double?, height: Double?, rtl: Boolean) {
    private val viewport = Basis(width, height)
    private val viewportBox = ContainingBlock(BoxRect(0.0, 0.0, width ?: 0.0, height ?: 0.0), rtl)
    private val direction = rtl
    val boxes = LinkedHashMap<LayoutNode, BoxRect>()
    val contents = LinkedHashMap<LayoutNode, BoxRect>()
    private val intrinsicWidths = HashMap<WidthQuery, Double>()
    private val sizes = HashMap<SizeQuery, BoxSize>()

    fun solve(): BoxRect {
        if (root.style.display == LayoutDisplay.None) return BoxRect(0.0, 0.0, 0.0, 0.0)
        val parent = Context(viewport, false, direction)
        if (root.style.position == LayoutPosition.Absolute) {
            val host = LayoutNode(Unit)
            placeAbsolute(host, root, parent, viewportBox.rect, viewportBox)
            return boxes.getValue(root)
        }
        val rootBox = box(root, parent.basis)
        val block = root.style.display == LayoutDisplay.Block || root.style.display == LayoutDisplay.Flex
        val available = viewport.width?.minus(rootBox.margin.horizontal)
        val size = dimensions(root, parent,
            width = available?.takeIf { block && rootBox.width == null }?.let(rootBox.xLimits::clamp),
            availableWidth = available)
        val free = (available ?: size.width) - size.width
        val margin = root.style.margin
        val left = rootBox.margin.left + when {
            !block -> if (direction) free else 0.0
            free < 0 -> if (direction) free else 0.0
            margin.left == null && margin.right == null -> free / 2
            margin.left == null || direction && margin.right != null -> free
            else -> 0.0
        }
        val rect = BoxRect(left, rootBox.margin.top, size.width, size.height)
        place(root, parent, rect, viewportBox)
        return rect
    }

    private data class Sides(val top: Double, val right: Double, val bottom: Double, val left: Double) {
        val horizontal get() = left + right
        val vertical get() = top + bottom
        operator fun plus(other: Sides) = Sides(
            top + other.top, right + other.right, bottom + other.bottom, left + other.left,
        )
    }

    private data class Context(val basis: Basis, val absolute: Boolean, val rtl: Boolean)
    private data class ContainingBlock(val rect: BoxRect, val rtl: Boolean)

    private class Box(val style: LayoutStyle, val basis: Basis) {
        val border = style.border.run { Sides(top, right, bottom, left) }
        val padding = style.padding.run {
            Sides(length(top), length(right), length(bottom), length(left))
        }
        val edge = padding + border
        val margin = style.margin.run {
            Sides(top?.resolve(basis.width) ?: 0.0, right?.resolve(basis.width) ?: 0.0,
                bottom?.resolve(basis.width) ?: 0.0, left?.resolve(basis.width) ?: 0.0)
        }
        val width = size(style.width, true)
        val height = size(style.height, false)
        val xLimits = limits(style.minWidth, style.maxWidth, true)
        val yLimits = limits(style.minHeight, style.maxHeight, false)

        private fun length(value: LayoutLength) = max(0.0, value.resolve(basis.width) ?: 0.0)
        fun size(value: LayoutLength?, horizontal: Boolean): Double? =
            value?.resolve(if (horizontal) basis.width else basis.height)?.let { outer(it, horizontal) }

        fun outer(value: Double, horizontal: Boolean): Double {
            val extra = if (horizontal) edge.horizontal else edge.vertical
            return if (style.boxSizing == LayoutBoxSizing.BorderBox) max(value, extra)
            else max(value, 0.0) + extra
        }

        private fun limits(low: LayoutLength?, high: LayoutLength?, horizontal: Boolean): Limits {
            val minimum = size(low, horizontal) ?: if (horizontal) edge.horizontal else edge.vertical
            return Limits(minimum, max(minimum, size(high, horizontal) ?: Double.POSITIVE_INFINITY))
        }

        fun transferred(otherSize: Double, horizontal: Boolean): Double? {
            val ratio = style.aspectRatio ?: return null
            val outer = style.boxSizing == LayoutBoxSizing.BorderBox
            val inset = if (outer) 0.0 else if (horizontal) edge.vertical else edge.horizontal
            val content = max(0.0, otherSize - inset)
            return outer(if (horizontal) content * ratio else content / ratio, horizontal)
        }
    }

    private fun box(node: LayoutNode, basis: Basis) = Box(node.style, basis)
    private fun isFlex(node: LayoutNode) =
        node.style.display == LayoutDisplay.Flex || node.style.display == LayoutDisplay.InlineFlex

    private fun inFlow(node: LayoutNode) = node.children.filter {
        it.style.display != LayoutDisplay.None && it.style.position != LayoutPosition.Absolute
    }

    private data class WidthQuery(val node: LayoutNode, val parent: Context, val minimum: Boolean, val ignorePreferred: Boolean)

    private fun intrinsicWidth(node: LayoutNode, parent: Context, minimum: Boolean, ignorePreferred: Boolean = false): Double =
        intrinsicWidths.getOrPut(WidthQuery(node, parent, minimum, ignorePreferred)) {
            measureIntrinsicWidth(node, parent, minimum, ignorePreferred)
        }

    private fun measureIntrinsicWidth(node: LayoutNode, parent: Context, minimum: Boolean, ignorePreferred: Boolean): Double {
        val b = box(node, parent.basis)
        val width = if (ignorePreferred) null else b.width ?: b.height?.let { b.transferred(b.yLimits.clamp(it), true) }
        if (width != null) return b.xLimits.clamp(width)
        node.intrinsic?.let {
            return b.xLimits.clamp(b.edge.horizontal + if (minimum) it.minWidth else it.maxWidth)
        }
        if (!isFlex(node)) return b.xLimits.min
        val style = node.style
        val row = style.direction == FlexDirection.Row
        val children = inFlow(node)
        val innerHeight = b.height?.let { b.yLimits.clamp(it) - b.edge.vertical }
        val childParent = Context(Basis(null, innerHeight), false,
            style.layoutDirection?.let { it == LayoutDirection.Rtl } ?: parent.rtl)
        val widths = children.map { child ->
            val item = box(child, childParent.basis)
            val contribution = intrinsicWidth(child, childParent, minimum)
            val flexBasis = if (row) item.size(child.style.basis, true) else null
            val adjusted = when {
                flexBasis == null -> contribution
                flexBasis < contribution && child.style.grow == 0.0 -> flexBasis
                flexBasis > contribution && child.style.shrink == 0.0 -> flexBasis
                else -> contribution
            }
            item.xLimits.clamp(adjusted) + item.margin.horizontal
        }
        val widest = widths.maxOrNull() ?: 0.0
        val wrapHeight = innerHeight ?: (b.yLimits.max - b.edge.vertical).takeIf(Double::isFinite)
        val widthOfChildren = when {
            !row && !minimum && style.wrap && wrapHeight != null ->
                flow(node, childParent, widest, innerHeight, wrapHeight).naturalCross
            !row || minimum && style.wrap -> widest
            else -> widths.sum() + style.columnGap * max(0, widths.size - 1)
        }
        return b.xLimits.clamp(b.edge.horizontal + widthOfChildren)
    }

    private data class SizeQuery(val node: LayoutNode, val parent: Context, val width: Double?, val height: Double?,
                                 val availableWidth: Double?, val intrinsicHeight: Boolean)

    private fun dimensions(
        node: LayoutNode,
        parent: Context,
        width: Double? = null,
        height: Double? = null,
        availableWidth: Double? = null,
        intrinsicHeight: Boolean = false,
    ): BoxSize = sizes.getOrPut(SizeQuery(node, parent, width, height, availableWidth, intrinsicHeight)) {
        measureDimensions(node, parent, width, height, availableWidth, intrinsicHeight)
    }

    private fun measureDimensions(
        node: LayoutNode,
        parent: Context,
        width: Double?,
        height: Double?,
        availableWidth: Double?,
        intrinsicHeight: Boolean,
    ): BoxSize {
        val b = box(node, parent.basis)
        val preferredHeight = height ?: b.height?.takeUnless { intrinsicHeight }?.let(b.yLimits::clamp)
        var usedWidth = width ?: b.width?.let(b.xLimits::clamp)
            ?: preferredHeight?.let { b.transferred(it, true) }?.let(b.xLimits::clamp)
        if (usedWidth == null) {
            val maxContent = intrinsicWidth(node, parent, false)
            val fitted = availableWidth?.let {
                min(maxContent, max(it, intrinsicWidth(node, parent, true)))
            }
            usedWidth = fitted ?: maxContent
        }
        val innerWidth = max(0.0, usedWidth - b.edge.horizontal)
        val fixedHeight = preferredHeight ?: b.transferred(usedWidth, false)?.takeUnless { intrinsicHeight }?.let(b.yLimits::clamp)
        val naturalHeight = when {
            fixedHeight != null -> fixedHeight
            node.intrinsic != null -> b.edge.vertical + node.intrinsic.height(innerWidth)
            isFlex(node) -> {
                val flow = flow(node, context(node, parent, innerWidth, null), innerWidth, null)
                b.edge.vertical + if (flow.row) flow.naturalCross else flow.naturalMain
            }
            else -> b.edge.vertical
        }
        return BoxSize(usedWidth, height ?: b.yLimits.clamp(naturalHeight))
    }

    private fun context(node: LayoutNode, parent: Context, width: Double, height: Double?) =
        Context(Basis(width, height), false, node.style.layoutDirection?.let { it == LayoutDirection.Rtl } ?: parent.rtl)

    private class Item(
        val node: LayoutNode,
        val box: Box,
        val row: Boolean,
        val base: Double,
        val limits: Limits,
        val align: LayoutAlignment,
    ) {
        var main = limits.clamp(base)
        var cross = 0.0
        var baseline = 0.0
        val mainMargin get() = if (row) box.margin.horizontal else box.margin.vertical
        val crossMargin get() = if (row) box.margin.vertical else box.margin.horizontal
        val mainEdges get() = if (row) box.edge.horizontal else box.edge.vertical
        val crossLimits get() = if (row) box.yLimits else box.xLimits
        val crossExplicit get() = if (row) box.height != null else box.width != null
    }

    private class Line {
        val items = mutableListOf<Item>()
        var cross = 0.0
        var baseline = 0.0
    }

    private data class Flow(val row: Boolean, val lines: List<Line>, val naturalMain: Double, val naturalCross: Double)

    private fun baseline(node: LayoutNode, parent: Context, size: BoxSize, definiteHeight: Boolean): Double {
        val b = box(node, parent.basis)
        val innerWidth = max(0.0, size.width - b.edge.horizontal)
        val innerHeight = max(0.0, size.height - b.edge.vertical)
        node.intrinsic?.let { return (it.baseline?.invoke(innerWidth) ?: it.height(innerWidth)) + b.edge.top }
        if (!isFlex(node)) return size.height
        val height = innerHeight.takeIf { definiteHeight || b.height != null || node.style.aspectRatio != null }
        val childParent = context(node, parent, innerWidth, height)
        val content = BoxRect(b.edge.left, b.edge.top, innerWidth, innerHeight)
        val placed = flowPlacements(node, childParent, content)
        val first = placed.firstOrNull() ?: return size.height
        val baselineItem = placed.firstOrNull { it.line == 0 && it.baselineAligned } ?: first
        return baselineItem.rect.y + baseline(baselineItem.node, childParent,
            BoxSize(baselineItem.rect.width, baselineItem.rect.height), baselineItem.definiteHeight)
    }

    private fun flow(node: LayoutNode, parent: Context, width: Double, height: Double?, usedHeight: Double? = height): Flow {
        val style = node.style
        val row = style.direction == FlexDirection.Row
        val definiteMain = if (row) width else height
        val mainSize = if (row) width else usedHeight
        val crossSize = if (row) usedHeight else width
        val gap = if (row) style.columnGap else style.rowGap
        val lineGap = if (row) style.rowGap else style.columnGap
        val lines = mutableListOf<Line>()
        var line = Line()
        var occupied = 0.0
        for (child in inFlow(node)) {
            val cs = child.style
            val b = box(child, parent.basis)
            val crossPreferred = if (row) b.height else b.width
            val crossLimits = if (row) b.yLimits else b.xLimits
            val align = if (cs.alignSelf == LayoutAlignment.Auto) style.alignItems else cs.alignSelf
            val hasAutoCrossMargins = if (row) cs.margin.top == null || cs.margin.bottom == null
                else cs.margin.left == null || cs.margin.right == null
            val stretch = if (!style.wrap && align == LayoutAlignment.Stretch && !hasAutoCrossMargins)
                crossSize?.let { crossLimits.clamp(it - if (row) b.margin.vertical else b.margin.horizontal) }
            else null
            val cross = crossPreferred?.let(crossLimits::clamp) ?: stretch
            val preferred = if (row) b.width else b.height
            val basis = cs.basis?.resolve(definiteMain)?.let { value ->
                val edge = if (row) b.edge.horizontal else b.edge.vertical
                // The inner flex base may be negative under border-box sizing.
                max(0.0, value) + if (cs.boxSizing == LayoutBoxSizing.BorderBox) 0.0 else edge
            } ?: (if (cs.basis == null) preferred else null)
                ?: cross?.let { b.transferred(it, row) }
                ?: if (row) intrinsicWidth(child, parent, false, ignorePreferred = true)
                else dimensions(child, parent, width = cross, availableWidth = width - b.margin.horizontal,
                    intrinsicHeight = true).height
            val explicitMin = if (row) cs.minWidth else cs.minHeight
            val limits = if (row) b.xLimits else b.yLimits
            val floor = if (row) b.edge.horizontal else b.edge.vertical
            val automaticMin = if (explicitMin?.resolve(definiteMain) == null && cs.overflow == LayoutOverflow.Visible) {
                val intrinsic = if (row) intrinsicWidth(child, parent, true, ignorePreferred = true)
                    else dimensions(child, parent, width = cross, availableWidth = width - b.margin.horizontal,
                        intrinsicHeight = true).height
                val transferred = crossPreferred?.let { b.transferred(crossLimits.clamp(it), row) }
                min(preferred ?: Double.POSITIVE_INFINITY, max(intrinsic, transferred ?: 0.0))
            } else floor
            val minimum = max(limits.min, min(limits.max, automaticMin))
            val item = Item(child, b, row, basis, Limits(minimum, max(limits.max, minimum)), align)
            val outer = item.main + item.mainMargin
            if (style.wrap && mainSize != null && line.items.isNotEmpty() && occupied + gap + outer > mainSize + EPSILON) {
                lines += line
                line = Line()
                occupied = 0.0
            }
            occupied += outer + if (line.items.isEmpty()) 0.0 else gap
            line.items += item
        }
        if (line.items.isNotEmpty()) lines += line
        for (current in lines) {
            if (mainSize != null) flex(current.items, mainSize - gap * (current.items.size - 1))
            var below = 0.0
            for (item in current.items) {
                val measured = dimensions(item.node, parent, width = item.main.takeIf { row },
                    height = item.main.takeUnless { row }, availableWidth = crossSize)
                item.cross = if (row) measured.height else measured.width
                val s = item.node.style
                if (row && item.align == LayoutAlignment.Baseline && s.margin.top != null && s.margin.bottom != null) {
                    item.baseline = baseline(item.node, parent, measured, false)
                    current.baseline = max(current.baseline, item.baseline + item.box.margin.top)
                    below = max(below, item.cross - item.baseline + item.box.margin.bottom)
                } else current.cross = max(current.cross, item.cross + item.crossMargin)
            }
            current.cross = max(current.cross, current.baseline + below)
        }
        val naturalMain = lines.maxOfOrNull { current ->
            current.items.sumOf { it.main + it.mainMargin } + gap * (current.items.size - 1)
        } ?: 0.0
        val naturalCross = lines.sumOf { it.cross } + lineGap * max(0, lines.size - 1)
        return Flow(row, lines, naturalMain, naturalCross)
    }

    private fun flex(items: List<Item>, available: Double) {
        val grow = items.sumOf { it.main + it.mainMargin } < available
        val factor: (Item) -> Double = { if (grow) it.node.style.grow else it.node.style.shrink }
        val frozen = items.filterTo(mutableSetOf()) {
            factor(it) == 0.0 || if (grow) it.base > it.main else it.base < it.main
        }
        fun freeSpace() = available - items.sumOf { it.mainMargin + if (it in frozen) it.main else it.base }
        val initial = freeSpace()
        while (frozen.size < items.size) {
            val active = items.filterNot { it in frozen }
            val factors = active.sumOf(factor)
            val scaled = active.sumOf { factor(it) * max(0.0, it.base - it.mainEdges) }
            var free = freeSpace()
            if (factors < 1 && abs(initial * factors) < abs(free)) free = initial * factors
            val violations = active.map {
                val delta = if (grow) free * factor(it) / factors
                    else if (scaled > 0) -abs(free) * factor(it) * max(0.0, it.base - it.mainEdges) / scaled
                    else 0.0
                val target = it.base + delta
                it.main = it.limits.clamp(target)
                it.main - target
            }
            val total = violations.sum()
            if (abs(total) < EPSILON) frozen.addAll(active)
            else active.forEachIndexed { i, item -> if (violations[i] * total > 0) frozen += item }
        }
    }

    private fun distribute(align: LayoutAlignment, free: Double, count: Int): Pair<Double, Double> {
        return when (align) {
            LayoutAlignment.End -> free to 0.0
            LayoutAlignment.Center -> free / 2 to 0.0
            LayoutAlignment.SpaceBetween -> 0.0 to if (count > 1 && free > 0) free / (count - 1) else 0.0
            LayoutAlignment.SpaceAround -> if (free > 0 && count > 0) free / (2 * count) to free / count else 0.0 to 0.0
            LayoutAlignment.SpaceEvenly -> if (free > 0) (free / (count + 1)).let { it to it } else 0.0 to 0.0
            else -> 0.0 to 0.0
        }
    }

    private fun place(node: LayoutNode, parent: Context, initial: BoxRect, containing: ContainingBlock,
                      definiteHeight: Boolean = false) {
        val b = box(node, parent.basis)
        val style = node.style
        val rtl = style.layoutDirection?.let { it == LayoutDirection.Rtl } ?: parent.rtl
        val rect = if (style.position == LayoutPosition.Relative) {
            val left = style.inset.left?.resolve(parent.basis.width)
            val right = style.inset.right?.resolve(parent.basis.width)
            val x = if (parent.rtl && right != null) -right else left ?: -(right ?: 0.0)
            val y = style.inset.top?.resolve(parent.basis.height)
                ?: -(style.inset.bottom?.resolve(parent.basis.height) ?: 0.0)
            initial.copy(x = initial.x + x, y = initial.y + y)
        } else initial
        boxes[node] = rect
        val innerWidth = max(0.0, rect.width - b.edge.horizontal)
        val innerHeight = max(0.0, rect.height - b.edge.vertical)
        val content = BoxRect(rect.x + b.edge.left, rect.y + b.edge.top, innerWidth, innerHeight)
        contents[node] = content
        val absoluteBase = if (style.position != LayoutPosition.Static) {
            ContainingBlock(BoxRect(rect.x + b.border.left, rect.y + b.border.top,
                rect.width - b.border.horizontal, rect.height - b.border.vertical), rtl)
        } else containing
        val heightBasis = innerHeight.takeIf {
            definiteHeight || parent.absolute || b.height != null || style.aspectRatio != null
        }
        val childParent = context(node, parent, innerWidth, heightBasis)
        if (isFlex(node)) {
            for (child in flowPlacements(node, childParent, content)) {
                place(child.node, childParent, child.rect, absoluteBase, child.definiteHeight)
            }
        }
        for (child in node.children) {
            if (child.style.display != LayoutDisplay.None && child.style.position == LayoutPosition.Absolute) {
                placeAbsolute(node, child, childParent, content, absoluteBase)
            }
        }
    }

    private data class FlowPlacement(val node: LayoutNode, val rect: BoxRect, val definiteHeight: Boolean,
                                     val line: Int, val baselineAligned: Boolean)

    private fun flowPlacements(node: LayoutNode, parent: Context, content: BoxRect): List<FlowPlacement> {
        val style = node.style
        val result = flow(node, parent, content.width, parent.basis.height, content.height)
        val row = result.row
        val mainSize = if (row) content.width else content.height
        val crossSize = if (row) content.height else content.width
        val mainGap = if (row) style.columnGap else style.rowGap
        val crossGap = if (row) style.rowGap else style.columnGap
        val crossFree = crossSize - result.naturalCross
        val (crossOffset, extraCrossGap) = distribute(style.alignContent, crossFree, result.lines.size)
        var crossCursor = if (style.wrap) crossOffset else 0.0
        val placements = mutableListOf<FlowPlacement>()
        for ((lineIndex, line) in result.lines.withIndex()) {
            if (!style.wrap) line.cross = crossSize
            else if (style.alignContent == LayoutAlignment.Stretch && crossFree > 0) line.cross += crossFree / result.lines.size
            val free = mainSize - line.items.sumOf { it.main + it.mainMargin } - mainGap * (line.items.size - 1)
            val autoCount = line.items.sumOf { item ->
                val m = item.node.style.margin
                (if (if (row) m.left == null else m.top == null) 1 else 0) +
                    (if (if (row) m.right == null else m.bottom == null) 1 else 0)
            }
            val auto = if (autoCount > 0) max(0.0, free) / autoCount else 0.0
            val (lead, spacing) = distribute(style.justifyContent, if (auto > 0) 0.0 else free, line.items.size)
            var mainCursor = lead
            for (item in line.items) {
                val m = item.node.style.margin
                val margin = item.box.margin
                val mainBefore = if (!row) m.top?.let { margin.top } else if (parent.rtl) m.right?.let { margin.right } else m.left?.let { margin.left }
                val mainAfter = if (!row) m.bottom?.let { margin.bottom } else if (parent.rtl) m.left?.let { margin.left } else m.right?.let { margin.right }
                val crossBefore = if (row) m.top?.let { margin.top } else if (parent.rtl) m.right?.let { margin.right } else m.left?.let { margin.left }
                val crossAfter = if (row) m.bottom?.let { margin.bottom } else if (parent.rtl) m.left?.let { margin.left } else m.right?.let { margin.right }
                val stretch = item.align == LayoutAlignment.Stretch && !item.crossExplicit &&
                    crossBefore != null && crossAfter != null
                val cross = if (stretch) item.crossLimits.clamp(line.cross - item.crossMargin) else item.cross
                val crossRoom = line.cross - cross - item.crossMargin
                val crossAlign = when {
                    crossBefore == null && crossAfter == null -> max(0.0, crossRoom) / 2
                    crossBefore == null -> max(0.0, crossRoom)
                    crossAfter == null -> 0.0
                    row && item.align == LayoutAlignment.Baseline -> line.baseline - item.baseline - crossBefore
                    else -> distribute(item.align, crossRoom, 1).first
                }
                mainCursor += mainBefore ?: auto
                val mainPos = if (row && parent.rtl) mainSize - mainCursor - item.main else mainCursor
                val crossStart = crossCursor + (crossBefore ?: 0.0) + crossAlign
                val crossPos = if (!row && parent.rtl) crossSize - crossStart - cross else crossStart
                val childRect = if (row) BoxRect(content.x + mainPos, content.y + crossPos, item.main, cross)
                    else BoxRect(content.x + crossPos, content.y + mainPos, cross, item.main)
                val heightIsDefinite = if (row) stretch && (!style.wrap && parent.basis.height != null)
                    else parent.basis.height != null || item.node.style.basis?.resolve(parent.basis.height) != null
                placements += FlowPlacement(item.node, childRect, heightIsDefinite, lineIndex,
                    row && item.align == LayoutAlignment.Baseline && crossBefore != null && crossAfter != null)
                mainCursor += item.main + (mainAfter ?: auto) + mainGap + spacing
            }
            crossCursor += line.cross + crossGap + extraCrossGap
        }
        return placements
    }

    private fun placeAbsolute(node: LayoutNode, child: LayoutNode, parent: Context, content: BoxRect, block: ContainingBlock) {
        val s = child.style
        val containing = block.rect
        val childParent = Context(Basis(containing.width, containing.height), true, parent.rtl)
        val b = box(child, childParent.basis)
        val left = s.inset.left?.resolve(containing.width)
        val right = s.inset.right?.resolve(containing.width)
        val top = s.inset.top?.resolve(containing.height)
        val bottom = s.inset.bottom?.resolve(containing.height)
        val bothInline = left != null && right != null
        val blockStretch = s.alignSelf == LayoutAlignment.Auto ||
            s.alignSelf == LayoutAlignment.Stretch && s.margin.top != null && s.margin.bottom != null
        val fitWidth = if (left != null && right != null) containing.width - left - right - b.margin.horizontal else null
        val fitHeight = if (top != null && bottom != null) containing.height - top - bottom - b.margin.vertical else null
        val stretchHeight = b.height == null && blockStretch &&
            (s.aspectRatio == null || s.alignSelf == LayoutAlignment.Stretch || !bothInline && b.width == null)
        val height = fitHeight?.takeIf { stretchHeight }?.let(b.yLimits::clamp)
        val width = fitWidth?.takeIf { b.width == null && (s.aspectRatio == null || (height ?: b.height) == null) }
            ?.let(b.xLimits::clamp)
        val size = dimensions(child, childParent, width, height,
            containing.width - (left ?: 0.0) - (right ?: 0.0) - b.margin.horizontal)
        val row = node.style.direction == FlexDirection.Row
        val align = if (s.alignSelf == LayoutAlignment.Auto) node.style.alignItems else s.alignSelf
        fun offset(
            start: Double?, end: Double?, base: Double, staticBase: Double, available: Double,
            staticAvailable: Double, used: Double, before: Double?, after: Double?,
            alignment: LayoutAlignment, staticReverse: Boolean, axisIsInline: Boolean,
        ): Double {
            val margins = (before ?: 0.0) + (after ?: 0.0)
            val staticFree = staticAvailable - used - margins
            if (start == null && end == null) {
                val shift = distribute(alignment, staticFree, 1).first
                return staticBase + (before ?: 0.0) + if (staticReverse) staticFree - shift else shift
            }
            val reverse = axisIsInline && block.rtl
            val free = available - used - (start ?: 0.0) - (end ?: 0.0) - margins
            if (start != null && end != null) {
                if (before == null && after == null) {
                    val gap = if (free >= 0 || !axisIsInline) free / 2 else if (reverse) free else 0.0
                    return base + start + gap
                }
                if (before == null) return base + start + free
                if (after == null) return base + start + before
                if (!axisIsInline && s.alignSelf != LayoutAlignment.Auto) {
                    val aligned = start + distribute(s.alignSelf, free, 1).first
                    return base + aligned.coerceIn(0.0, max(0.0, available - used - margins)) + before
                }
            }
            return if (end != null && (start == null || reverse)) base + available - end - used - (after ?: 0.0)
            else base + (start ?: 0.0) + (before ?: 0.0)
        }
        val x = offset(left, right, containing.x, content.x, containing.width, content.width, size.width,
            s.margin.left?.let { b.margin.left }, s.margin.right?.let { b.margin.right },
            if (row) node.style.justifyContent else align, parent.rtl, axisIsInline = true)
        val y = offset(top, bottom, containing.y, content.y, containing.height, content.height, size.height,
            s.margin.top?.let { b.margin.top }, s.margin.bottom?.let { b.margin.bottom },
            if (row) align else node.style.justifyContent, false, axisIsInline = false)
        place(child, childParent, BoxRect(x, y, size.width, size.height), block)
    }

    private companion object {
        const val EPSILON = 1e-8
    }
}
