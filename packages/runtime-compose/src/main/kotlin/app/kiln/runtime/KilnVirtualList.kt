package app.kiln.runtime

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListPrefetchStrategy
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.flow.distinctUntilChanged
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
        focus?.request(wantedTargetId)
        val requester = withTimeoutOrNull(1000L) {
            snapshotFlow { focusRequesters[wantedTargetId] ?: focusRequesters[resolvedKey] }
                .filterNotNull()
                .first()
        }
        if (requester != null && runCatching { requester.requestFocus() }.isSuccess) {
            return true
        }
        for (candidate in inner.keys()) {
            if (candidate == resolvedKey) continue
            val fallbackReq = focusRequesters[candidate] ?: continue
            if (runCatching { fallbackReq.requestFocus() }.isSuccess) {
                focus?.request(candidate)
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

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun <T> kilnUiVirtualList(
    items: List<T>?,
    keyed: (T) -> Any?,
    contentType: ((T) -> String)? = null,
    direction: String? = null,
    itemSize: Double? = null,
    estimatedItemSize: Double? = null,
    overscan: Double? = null,
    prefetch: Double? = null,
    anchorKey: Any? = null,
    onAnchorChange: ((String, Double) -> Unit)? = null,
    onReachEnd: (() -> Unit)? = null,
    onVisibleKeys: ((MutableList<String>) -> Unit)? = null,
    rules: List<KilnUiRule> = emptyList(),
    classes: List<String> = emptyList(),
    id: String? = null,
    fallback: @Composable () -> List<LayoutNode> = { emptyList() },
    content: @Composable (() -> T, () -> Double) -> List<LayoutNode>,
): List<LayoutNode> {
    val list = items.orEmpty()
    if (list.isEmpty()) return fallback()

    val (keys, duplicate) = remember(list) { checkDuplicateVirtualKeys(list, keyed) }
    if (duplicate != null) {
        SideEffect { android.util.Log.e("Kiln", "K201: duplicate list key \"$duplicate\"") }
        return fallback()
    }

    val prefetchCount = (prefetch?.toInt() ?: overscan?.toInt() ?: 2).coerceAtLeast(0)
    val strategy = remember(prefetchCount) { LazyListPrefetchStrategy(nestedPrefetchItemCount = prefetchCount) }
    val initialIndex = remember(anchorKey) {
        val wanted = anchorKey?.toString()
        if (wanted != null) keys.indexOf(wanted).coerceAtLeast(0) else 0
    }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialIndex, prefetchStrategy = strategy)
    val tracker = remember { KilnVirtualAnchorTracker() }
    var activeFocusKey by remember { mutableStateOf<String?>(null) }
    val latestKeys by rememberUpdatedState(keys)
    val latestOnAnchorChange by rememberUpdatedState(onAnchorChange)
    val latestOnReachEnd by rememberUpdatedState(onReachEnd)
    val latestOnVisibleKeys by rememberUpdatedState(onVisibleKeys)
    var reachEndTriggeredForSize by remember { mutableStateOf(-1) }

    val registry = LocalKilnVirtualListRegistry.current
    val parentItemScope = LocalKilnVirtualListItem.current
    if (registry != null && id != null) {
        androidx.compose.runtime.DisposableEffect(registry, id, listState) {
            registry.lists[id] = KilnVirtualListRegistry.Entry(
                state = listState,
                keys = { latestKeys },
                setActiveKey = { activeFocusKey = it },
            )
            onDispose { registry.lists.remove(id) }
        }
    }

    // Relocate anchor on mutations (insert at top, delete above/target).
    LaunchedEffect(keys) {
        val target = tracker.relocate(keys)
        if (target != null) {
            listState.scrollToItem(target.first, target.second)
        }
    }

    // Track visible keys, anchor changes, and end-of-list proximity for pagination.
    LaunchedEffect(listState) {
        snapshotFlow {
            val info = listState.layoutInfo
            val visibleIndices = info.visibleItemsInfo.map { it.index }
            Triple(
                listState.firstVisibleItemIndex to listState.firstVisibleItemScrollOffset,
                visibleIndices,
                info.totalItemsCount,
            )
        }.distinctUntilChanged().collect { (first, visibleIndices, total) ->
            val currentKeys = latestKeys
            if (currentKeys.isNotEmpty()) {
                tracker.recordPosition(currentKeys, first.first, first.second)
                tracker.anchorKey?.let { ak ->
                    latestOnAnchorChange?.invoke(ak, first.second.toDouble())
                }
                val visibleKeyList = visibleIndices.mapNotNull { currentKeys.getOrNull(it) }
                val mounted = if (activeFocusKey != null && activeFocusKey in currentKeys && activeFocusKey !in visibleKeyList) {
                    visibleKeyList + activeFocusKey!!
                } else visibleKeyList
                latestOnVisibleKeys?.invoke(mounted.toMutableList())

                val lastVisible = visibleIndices.maxOrNull() ?: -1
                val threshold = (total - 1 - prefetchCount.coerceAtLeast(1)).coerceAtLeast(0)
                if (total > 0 && lastVisible >= threshold && reachEndTriggeredForSize != total) {
                    reachEndTriggeredForSize = total
                    latestOnReachEnd?.invoke()
                }
            }
        }
    }

    val horizontal = direction == "horizontal"
    val nodeKey = remember { Any() }
    val styles = resolveUiStyles(rules, classes, disabled = false, hovered = false, pressed = false, focused = false, focusVisible = false)
    val style = layoutStyle(styles, "VirtualList")
    val listPadding = PaddingValues(
        start = (style.padding.left.dp).dp,
        top = (style.padding.top.dp).dp,
        end = (style.padding.right.dp).dp,
        bottom = (style.padding.bottom.dp).dp,
    )
    val nodeStyle = style.copy(padding = LayoutEdges(LayoutLength()))
    val paint = paintStyle(styles)
    var modifier: Modifier = Modifier
    if (id != null) modifier = modifier.testTag(id)

    return listOf(
        LayoutNode(nodeKey, nodeStyle, emptyList(), modifier = modifier, paint = paint) {
            val listModifier = Modifier.fillMaxSize()
            if (horizontal) {
                LazyRow(
                    state = listState,
                    modifier = listModifier,
                    contentPadding = listPadding,
                    horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(style.columnGap.dp),
                ) {
                    itemsIndexed(
                        items = list,
                        key = { index, _ -> keys[index] },
                        contentType = { _, item -> contentType?.invoke(item) ?: "default" },
                    ) { index, item ->
                        val currentItem = rememberUpdatedState(item)
                        val currentIndex = rememberUpdatedState(index.toDouble())
                        val itemKey = keys[index]
                        var itemFocused by remember(itemKey) { mutableStateOf(false) }
                        val pinnable = LocalPinnableContainer.current
                        androidx.compose.runtime.DisposableEffect(itemFocused, pinnable) {
                            val handle = if (itemFocused) pinnable?.pin() else null
                            onDispose { handle?.release() }
                        }
                        Box(Modifier.onFocusChanged { state ->
                            itemFocused = state.hasFocus
                            if (state.hasFocus) activeFocusKey = itemKey
                        }) {
                            val itemScope = if (id != null) VirtualListItemScope(id, itemKey, parentItemScope) else parentItemScope
                            CompositionLocalProvider(LocalKilnVirtualListItem provides itemScope) {
                                kilnUiMount(content({ currentItem.value }, { currentIndex.value }))
                            }
                        }
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    modifier = listModifier,
                    contentPadding = listPadding,
                    verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(style.rowGap.dp),
                ) {
                    itemsIndexed(
                        items = list,
                        key = { index, _ -> keys[index] },
                        contentType = { _, item -> contentType?.invoke(item) ?: "default" },
                    ) { index, item ->
                        val currentItem = rememberUpdatedState(item)
                        val currentIndex = rememberUpdatedState(index.toDouble())
                        val itemKey = keys[index]
                        var itemFocused by remember(itemKey) { mutableStateOf(false) }
                        val pinnable = LocalPinnableContainer.current
                        androidx.compose.runtime.DisposableEffect(itemFocused, pinnable) {
                            val handle = if (itemFocused) pinnable?.pin() else null
                            onDispose { handle?.release() }
                        }
                        Box(Modifier.onFocusChanged { state ->
                            itemFocused = state.hasFocus
                            if (state.hasFocus) activeFocusKey = itemKey
                        }) {
                            val itemScope = if (id != null) VirtualListItemScope(id, itemKey, parentItemScope) else parentItemScope
                            CompositionLocalProvider(LocalKilnVirtualListItem provides itemScope) {
                                kilnUiMount(content({ currentItem.value }, { currentIndex.value }))
                            }
                        }
                    }
                }
            }
        }
    )
}
