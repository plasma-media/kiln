package app.kiln.runtime

import androidx.compose.ui.Modifier
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.SemanticsModifierNode
import androidx.compose.ui.semantics.SemanticsPropertyReceiver

/**
 * The content of a button with a name of its own is presentational, as in WAI-ARIA: the button is the
 * one node which accessibility gets. It is what `clearAndSetSemantics` does, but only while the button
 * has a name. There is no control inside to lose: the build refuses one (K129).
 *
 * The last modifier of every button, named or not, so that a new name adds nothing to the chain.
 * Semantics are collected from the tail to the head: what is cleared is only the content, not the test
 * tag, the name and the actions ahead of this node.
 */
internal fun Modifier.kilnButtonContent(named: Boolean): Modifier = then(ButtonContentElement(named))

private class ButtonContentNode(var named: Boolean) : Modifier.Node(), SemanticsModifierNode {
    override val shouldClearDescendantSemantics: Boolean get() = named

    override fun SemanticsPropertyReceiver.applySemantics() {}
}

private data class ButtonContentElement(val named: Boolean) : ModifierNodeElement<ButtonContentNode>() {
    override fun create() = ButtonContentNode(named)

    override fun update(node: ButtonContentNode) {
        node.named = named
    }
}
