package app.kiln.runtime

import androidx.compose.ui.Modifier
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.SemanticsModifierNode
import androidx.compose.ui.node.TraversableNode
import androidx.compose.ui.node.invalidateSemantics
import androidx.compose.ui.node.traverseAncestors
import androidx.compose.ui.semantics.SemanticsPropertyReceiver

private data object KilnButtonContentKey

/**
 * The content of a button with a name of its own is presentational, as in WAI-ARIA: the button is the
 * one node which accessibility gets. It is what `clearAndSetSemantics` does, but only while the button
 * has a name and no control inside, which would be lost together with the rest.
 *
 * The last modifier of every button, named or not, so that a new name adds nothing to the chain and a
 * control which is already inside is known. Semantics are collected from the tail to the head: what is
 * cleared is only the content, not the test tag, the name and the actions ahead of this node.
 */
internal fun Modifier.kilnButtonContent(named: Boolean): Modifier = then(ButtonContentElement(named))

/** A button or a field: the named buttons around it keep their content in the tree. */
internal fun Modifier.kilnControl(): Modifier = then(ControlElement)

private class ButtonContentNode(var named: Boolean) : Modifier.Node(), SemanticsModifierNode, TraversableNode {
    var controls = 0

    override val traverseKey: Any get() = KilnButtonContentKey

    override val shouldClearDescendantSemantics: Boolean get() = named && controls == 0

    override fun SemanticsPropertyReceiver.applySemantics() {}
}

private data class ButtonContentElement(val named: Boolean) : ModifierNodeElement<ButtonContentNode>() {
    override fun create() = ButtonContentNode(named)

    override fun update(node: ButtonContentNode) {
        node.named = named
    }
}

private class ControlNode : Modifier.Node() {
    private var around = emptyList<ButtonContentNode>()

    override fun onAttach() {
        val found = mutableListOf<ButtonContentNode>()
        traverseAncestors(KilnButtonContentKey) {
            found.add(it as ButtonContentNode)
            true
        }
        around = found
        count(1)
    }

    override fun onDetach() {
        count(-1)
        around = emptyList()
    }

    private fun count(by: Int) = around.forEach {
        it.controls += by
        if (it.isAttached) it.invalidateSemantics()
    }
}

private data object ControlElement : ModifierNodeElement<ControlNode>() {
    override fun create() = ControlNode()

    override fun update(node: ControlNode) {}
}
