package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableStateListOf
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
    /**
     * Layers which have had their initial focus, with the groups of that time: the screen once, a dialog
     * once each time it opens, and again when none of those groups is left — that is another screen.
     */
    private val initialFocusClaimed = mutableMapOf<String, Set<Any>>()
    /** One entry for each `FocusGroup` which is on the screen now. */
    internal val liveGroups = mutableSetOf<Any>()
    /** The layer and the target of an initial focus which waits for its list to compose the target. */
    private var initialRequest: Pair<String, String>? = null
    internal fun forgetInitialFocus(scope: String) {
        initialFocusClaimed.remove(scope)
        if (initialRequest?.first == scope) initialRequest = null
    }
    internal fun update(target: FocusTarget) {
        if (published.put(target.id, target) != target) controller.updateTarget(target)
    }
    /** Changes what is published about a target; the controller keeps its own copy. */
    internal fun change(id: String, change: (FocusTarget) -> FocusTarget) {
        published[id]?.let { update(change(it)) }
    }
    private class BackHandlerEntry(val depth: Int, val handle: () -> Boolean)
    private val backHandlers = mutableStateListOf<BackHandlerEntry>()
    internal val hasBackHandlers get() = backHandlers.isNotEmpty()
    /** `useBackHandler` of a screen which has no router; the router keeps its own. */
    internal fun addBackHandler(depth: Int, handle: () -> Boolean): () -> Unit {
        val entry = BackHandlerEntry(depth, handle)
        backHandlers.add(entry)
        return { backHandlers.remove(entry) }
    }
    /** The last registered first, greater depth before it. */
    internal fun handleBack(): Boolean = backHandlers.asReversed().sortedByDescending { it.depth }.any { it.handle() }

    internal val actions = mutableMapOf<String, () -> Unit>()
    /** `onContextMenu` of the buttons which are on the screen: what holding them does. */
    internal val menus = mutableMapOf<String, () -> Unit>()

    val controller: KilnFocus = KilnFocus(
        groups = groups,
        targets = targets,
        route = route,
        clearFocus = clear,
        activate = { id, long -> ((if (long) menus[id] else null) ?: actions[id])?.invoke() },
        materialize = { request, _ ->
            val reg = registry
            val coroutines = scope
            val zone = this.targets[request.target]?.zone
            val binding = zone?.let { zoneBindings[it] }
            if (reg != null && coroutines != null && binding != null) {
                // Focus which is given back (Back) puts the list where it was; a move scrolls as little
                // as the browser does.
                val restoring = controller.restoring
                suspend fun bring(listId: String, key: String) =
                    if (restoring) reg.scrollToKey(listId, key) else reg.revealKey(listId, key)
                val job = coroutines.launch {
                    if (binding.outerListId != null && binding.outerKey != null &&
                        (!restoring || binding.listId !in reg.lists)
                    ) {
                        bring(binding.outerListId, binding.outerKey)
                        if (binding.listId !in reg.lists) withFrameNanos { }
                    }
                    if (binding.listId != null) {
                        var attempts = 0
                        while (attempts < 20) {
                            if (bring(binding.listId, request.target)) {
                                // An initial focus is asked for inside a frame: left to the next one,
                                // the list would be drawn once where the item is only being brought in.
                                if (initialRequest?.second == request.target) controller.placed(request)
                                break
                            }
                            withFrameNanos { }
                            attempts++
                        }
                    }
                }
                ({ job.cancel() })
            } else null
        },
        autoPlace = registry != null,
        offScreen = { target ->
            val reg = registry
            val binding = this.targets[target]?.zone?.let { zoneBindings[it] }
            // Back puts the lists where they were and asks for the focus then.
            reg != null && binding != null && !controller.restoring &&
                (reg.offScreen(binding.outerListId, binding.outerKey) || reg.offScreen(binding.listId, target))
        },
    )

    init { controller.holds = { it in menus } }

    internal fun registerGroup(
        id: String,
        group: FocusGroup,
        binding: FocusGroupScrollBinding?,
    ) {
        if (binding != null) zoneBindings[id] = binding else zoneBindings.remove(id)
        // First, so that a target which comes back to the focus is already known to the host.
        for (targetId in group.targets) {
            val known = targets[targetId]
            if (known == null || known.zone != id) {
                val target = known?.copy(zone = id) ?: FocusTarget(targetId, id)
                targets[targetId] = target
                published[targetId] = target
            }
        }
        controller.registerGroup(id, group)
    }

    internal fun unregisterGroup(id: String) {
        zoneBindings.remove(id)
        controller.unregisterGroup(id)
        // Also the targets which left the list of the group while it lived.
        targets.entries.filter { it.value.zone == id }.map { it.key }.forEach {
            targets.remove(it)
            published.remove(it)
        }
    }

    internal fun claimInitialFocus(targetId: String): Boolean {
        val layer = controller.scope ?: "page"
        if (initialFocusClaimed[layer]?.any { it in liveGroups } == true) return true
        val asked = initialRequest == layer to targetId
        if (asked && controller.pending?.target == targetId) return false
        if (!asked) {
            if (!controller.usable(targetId, live = true)) {
                // An item which the list has not composed: the list scrolls to it, as for a move.
                if (controller.usable(targetId) && registry != null && zoneBindings[targets[targetId]?.zone]?.listId != null) {
                    initialRequest = layer to targetId
                    controller.request(targetId)
                }
                return false
            }
            controller.request(targetId)
        }
        // Once asked for, a focus which went elsewhere instead is not taken back.
        if (asked || controller.focus == targetId) {
            initialFocusClaimed[layer] = liveGroups.toSet()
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
