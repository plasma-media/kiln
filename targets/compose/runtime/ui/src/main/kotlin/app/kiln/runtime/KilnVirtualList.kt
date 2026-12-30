package app.kiln.runtime

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.focus.FocusRequester
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

data class NestedVirtualFocusTarget(
    val outerListId: String,
    val rowKey: String,
    val innerListId: String,
    val itemKey: String,
    val targetId: String = itemKey,
)

internal data class VirtualListItemScope(
    val listId: String,
    val itemKey: String,
    val parent: VirtualListItemScope? = null,
)

internal val LocalKilnVirtualListItem = compositionLocalOf<VirtualListItemScope?> { null }

/**
 * Registry allowing hosts and Back restoration to materialize a virtual list
 * by its id (two-stage restoration: outer column row first, then inner card).
 */
class KilnVirtualListRegistry {
    internal val lists = mutableStateMapOf<String, Entry>()
    internal val focusRequesters = mutableStateMapOf<String, FocusRequester>()
    private val nestedTargets = mutableMapOf<String, NestedVirtualFocusTarget>()

    internal data class Entry(
        val state: LazyListState,
        val keys: () -> List<String>,
        val setActiveKey: (String?) -> Unit,
        val scroller: () -> KilnScroller? = { null },
    )

    fun recordNestedFocus(routeId: String, target: NestedVirtualFocusTarget) {
        nestedTargets[routeId] = target
    }

    fun nestedFocus(routeId: String): NestedVirtualFocusTarget? = nestedTargets[routeId]

    fun clearNestedFocus(routeId: String) {
        nestedTargets.remove(routeId)
    }

    fun requestFocus(targetId: String): Boolean {
        val requester = focusRequesters[targetId] ?: return false
        return runCatching { requester.requestFocus() }.isSuccess
    }

    suspend fun scrollToKey(listId: String, itemKey: String, offset: Int = 0): Boolean {
        val entry = lists[listId] ?: return false
        val index = entry.keys().indexOf(itemKey)
        if (index < 0) return false
        entry.state.scrollToItem(index, offset)
        return true
    }

    /** The list is measured, has [itemKey] and does not show it now. */
    internal fun offScreen(listId: String?, itemKey: String?): Boolean {
        val entry = lists[listId ?: return false] ?: return false
        val index = entry.keys().indexOf(itemKey ?: return false)
        val shown = entry.state.layoutInfo.visibleItemsInfo
        return index >= 0 && shown.isNotEmpty() && shown.none { it.index == index }
    }

    /**
     * Composes the item focus is moving to; see [kilnReveal]. False while the list is not there or
     * has not been measured, or has no such key.
     */
    internal suspend fun revealKey(listId: String, itemKey: String): Boolean {
        val entry = lists[listId] ?: return false
        var index = entry.keys().indexOf(itemKey)
        if (index < 0) return false
        // By key, so that a list which changes on the way keeps the goal or ends the move.
        return entry.state.kilnReveal({
            val keys = entry.keys()
            if (keys.getOrNull(index) != itemKey) index = keys.indexOf(itemKey)
            index
        }, entry.scroller(), itemKey)
    }

    /**
     * Two-stage Back restoration: materialize outer row in vertical list,
     * wait for inner horizontal list to mount, materialize item, then request physical focus.
     */
    suspend fun restoreRowBack(
        outerListId: String,
        rowKey: String,
        innerListId: String,
        itemKey: String,
        focus: KilnFocus? = null,
        targetId: String = itemKey,
    ): Boolean {
        val outer = withTimeoutOrNull(2000L) {
            snapshotFlow { lists[outerListId] }.filterNotNull().first()
        } ?: return false
        val rowIndex = outer.keys().indexOf(rowKey)
        if (rowIndex < 0) return false
        outer.state.scrollToItem(rowIndex, 0)
        val inner = withTimeoutOrNull(2000L) {
            snapshotFlow { lists[innerListId] }.filterNotNull().first()
        } ?: return false
        val itemIndex = inner.keys().indexOf(itemKey)
        val resolvedKey = if (itemIndex >= 0) {
            inner.state.scrollToItem(itemIndex, 0)
            inner.setActiveKey(itemKey)
            itemKey
        } else {
            inner.keys().firstOrNull() ?: return false
        }
        val wantedTargetId = if (itemIndex >= 0) targetId else resolvedKey
        kilnInstantly { focus?.request(wantedTargetId) }
        val requester = withTimeoutOrNull(1000L) {
            snapshotFlow { focusRequesters[wantedTargetId] ?: focusRequesters[resolvedKey] }
                .filterNotNull()
                .first()
        }
        if (requester != null && kilnInstantly { runCatching { requester.requestFocus() } }.isSuccess) {
            return true
        }
        for (candidate in inner.keys()) {
            if (candidate == resolvedKey) continue
            val fallbackReq = focusRequesters[candidate] ?: continue
            if (kilnInstantly { runCatching { fallbackReq.requestFocus() } }.isSuccess) {
                kilnInstantly { focus?.request(candidate) }
                return true
            }
        }
        return focus != null
    }
}

val LocalKilnVirtualListRegistry = compositionLocalOf<KilnVirtualListRegistry?> { null }

/**
 * Pure anchor + duplicate-key tracker for virtual lists.
 * Computes anchor relocation on mutations (insert at top, delete above/target)
 * identically to DOM VirtualListEngine.
 */
class KilnVirtualAnchorTracker {
    var anchorKey: String? = null
        private set
    var anchorIndex: Int = 0
        private set
    var anchorOffset: Int = 0
        private set
    private var previousKeys: List<String> = emptyList()

    fun recordPosition(keys: List<String>, firstVisibleIndex: Int, firstVisibleOffset: Int) {
        if (keys.isEmpty()) {
            anchorKey = null
            anchorIndex = 0
            anchorOffset = 0
            previousKeys = emptyList()
            return
        }
        val clamped = firstVisibleIndex.coerceIn(0, keys.lastIndex)
        anchorKey = keys[clamped]
        anchorIndex = clamped
        anchorOffset = firstVisibleOffset
        previousKeys = keys
    }

    /**
     * Given new keys after a mutation, returns the target (index, scrollOffset)
     * needed to keep the previous anchor pinned, or null if no relocation is needed.
     */
    fun relocate(newKeys: List<String>): Pair<Int, Int>? {
        if (newKeys.isEmpty()) {
            anchorKey = null
            anchorIndex = 0
            anchorOffset = 0
            previousKeys = emptyList()
            return 0 to 0
        }
        val oldKey = anchorKey
        val oldIdx = anchorIndex
        val oldOffset = anchorOffset
        previousKeys = newKeys
        if (oldKey == null) {
            anchorKey = newKeys[0]
            anchorIndex = 0
            anchorOffset = 0
            return null
        }
        val newIdx = newKeys.indexOf(oldKey)
        return if (newIdx >= 0) {
            anchorIndex = newIdx
            if (newIdx != oldIdx) newIdx to oldOffset else null
        } else {
            val fallback = oldIdx.coerceIn(0, newKeys.lastIndex)
            anchorKey = newKeys[fallback]
            anchorIndex = fallback
            anchorOffset = 0
            fallback to 0
        }
    }
}

fun <T> checkDuplicateVirtualKeys(items: List<T>, selector: (T) -> Any?): Pair<List<String>, String?> {
    val keys = ArrayList<String>(items.size)
    val seen = HashSet<String>(items.size)
    for (item in items) {
        val key = selector(item).toString()
        if (!seen.add(key)) return emptyList<String>() to key
        keys.add(key)
    }
    return keys to null
}
