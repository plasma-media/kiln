package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.painter.Painter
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
    /** Layers which have had their initial focus: the screen once, a dialog once each time it opens. */
    private val initialFocusClaimed = mutableSetOf<String>()
    internal fun forgetInitialFocus(scope: String) { initialFocusClaimed.remove(scope) }
    internal fun update(target: FocusTarget) {
        if (published.put(target.id, target) != target) controller.updateTarget(target)
    }
    /** Changes what is published about a target; the controller keeps its own copy. */
    internal fun change(id: String, change: (FocusTarget) -> FocusTarget) {
        published[id]?.let { update(change(it)) }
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
        val layer = controller.scope ?: "page"
        if (layer in initialFocusClaimed) return true
        if (!controller.usable(targetId, live = true)) return false
        controller.request(targetId)
        if (controller.focus == targetId) {
            initialFocusClaimed += layer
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
