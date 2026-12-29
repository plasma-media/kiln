package app.kiln.runtime

import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Box
import android.os.Bundle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.runtime.rememberDecoratedNavEntries
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.URI
import java.net.URLDecoder

enum class SearchKind { String, Number, Boolean }
data class SearchField(val kind: SearchKind, val optional: Boolean)
data class RouteSpec(
    val path: String,
    val parent: String?,
    val params: List<String>,
    val search: Map<String, SearchField>,
    val history: Boolean,
)

data class Destination(
    val to: String,
    val params: Map<String, String> = emptyMap(),
    val search: Map<String, Any> = emptyMap(),
)

data class PageContext(
    val scrollAnchor: String? = null,
    val focusKey: String? = null,
    val input: Map<String, String> = emptyMap(),
)

@ConsistentCopyVisibility
data class RouteEntry internal constructor(val id: String, val destination: Destination)

private fun validField(value: Any?, kind: SearchKind): Boolean = when (kind) {
    SearchKind.String -> value is String
    SearchKind.Number -> value is Number && value.toDouble().isFinite()
    SearchKind.Boolean -> value is Boolean
}

private fun validSegment(value: String) = value.isNotEmpty() && value != "." && value != ".."

private val DECIMAL_NUMBER = Regex("^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?$")

private fun decode(value: String, query: Boolean = false): String =
    URLDecoder.decode(if (query) value else value.replace("+", "%2B"), "UTF-8")

fun matchRoute(routes: List<RouteSpec>, url: String): Destination? = runCatching {
    val uri = URI(url)
    val rawPath = uri.rawPath.orEmpty().ifEmpty { "/" }
    val path = rawPath.split('/').map { decode(it) }
    val query = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).groupBy(
        { decode(it.substringBefore('='), query = true) },
        { decode(it.substringAfter('=', ""), query = true) },
    )
    // Static segments take precedence at the first different segment.
    val route = routes.sortedBy { candidate ->
        candidate.path.split('/').joinToString("") { if (it.startsWith('$')) "1" else "0" }
    }.firstOrNull { candidate ->
        val pattern = candidate.path.split('/')
        pattern.size == path.size && pattern.zip(path).all { (segment, value) ->
            if (segment.startsWith('$')) validSegment(value) else segment == value
        }
    } ?: return null
    val params = route.path.split('/').zip(path).filter { it.first.startsWith('$') }
        .associate { (segment, value) -> segment.drop(1) to value }
    val search = buildMap<String, Any> {
        for ((key, field) in route.search) {
            val values = query[key]
            if (values == null && field.optional) continue
            val raw = values?.singleOrNull() ?: return null
            val value: Any = when (field.kind) {
                SearchKind.String -> raw
                SearchKind.Number -> {
                    val trimmed = raw.trim()
                    if (!DECIMAL_NUMBER.matches(trimmed)) return null
                    trimmed.toDoubleOrNull()?.takeIf(Double::isFinite) ?: return null
                }
                SearchKind.Boolean -> raw.toBooleanStrictOrNull() ?: return null
            }
            put(key, value)
        }
    }
    Destination(route.path, params, search)
}.getOrNull()

class KilnRouter(
    routes: List<RouteSpec>,
    initial: Destination,
    private val systemBack: () -> Boolean = { false },
    private val onExit: () -> Boolean = { false },
) {
    private val specs = routes.associateBy(RouteSpec::path)
    private var sequence = 0
    private data class State(val timeline: List<RouteEntry>, val index: Int)
    private data class Screen(val entry: String, val depth: Int, val handle: () -> Boolean)
    private data class Layer(val close: () -> Unit, val handle: () -> Boolean)
    private var state by mutableStateOf(State(listOf(newEntry(initial)), 0))
    private val displayStack = mutableStateListOf(state.timeline.single())
    private val contexts = mutableMapOf<String, PageContext>()
    private val screens = mutableListOf<Screen>()
    private val layers = mutableListOf<Layer>()

    val current: RouteEntry get() = state.timeline[state.index]
    val backStack: List<RouteEntry> get() = displayStack

    private fun isTransient(entry: RouteEntry): Boolean = !specs.getValue(entry.destination.to).history

    private fun visibleStack(next: State): List<RouteEntry> =
        next.timeline.take(next.index + 1).filterIndexed { i, entry -> i == next.index || !isTransient(entry) }

    private fun findTarget(from: Int, step: Int): Int? {
        var cursor = from + step
        while (cursor in state.timeline.indices) {
            if (!isTransient(state.timeline[cursor])) return cursor
            cursor += step
        }
        return null
    }

    private fun normalizeSearch(search: Map<String, Any>): Map<String, Any> =
        // `-0.0 + 0.0` is `0.0`: the address of the web has no negative zero.
        search.mapValues { (_, value) -> if (value is Number) value.toDouble() + 0.0 else value }

    private fun validateDestination(destination: Destination): Destination {
        val spec = requireNotNull(specs[destination.to]) { "Unknown route" }
        require(destination.params.keys == spec.params.toSet() && destination.params.values.all(::validSegment))
        require(destination.search.keys.all(spec.search::containsKey))
        require(spec.search.all { (key, field) ->
            val value = destination.search[key]
            (value == null && field.optional) || validField(value, field.kind)
        })
        return destination.copy(params = destination.params.toMap(), search = normalizeSearch(destination.search))
    }

    private fun newEntry(destination: Destination): RouteEntry =
        RouteEntry("route-${++sequence}", validateDestination(destination))

    fun saveState(): Bundle {
        val bundle = Bundle()
        val entries = state.timeline.toMutableList()
        var currentIndex = state.index
        while (entries.size > MAX_SAVED_ENTRIES) {
            if (currentIndex > 0) {
                entries.removeAt(0)
                currentIndex--
            } else {
                entries.removeAt(entries.lastIndex)
            }
        }
        var bytes = encodeState(entries, currentIndex, sequence, includeContext = true)
        while (bytes.size > MAX_SAVED_BYTES && entries.size > 1) {
            if (currentIndex > 0) {
                entries.removeAt(0)
                currentIndex--
            } else {
                entries.removeAt(entries.lastIndex)
            }
            bytes = encodeState(entries, currentIndex, sequence, includeContext = true)
        }
        if (bytes.size > MAX_SAVED_BYTES) {
            bytes = encodeState(entries, currentIndex, sequence, includeContext = false)
        }
        if (bytes.size <= MAX_SAVED_BYTES) {
            bundle.putByteArray(SAVED_STATE_KEY, bytes)
        }
        return bundle
    }

    private fun encodeState(
        entries: List<RouteEntry>,
        index: Int,
        seq: Int,
        includeContext: Boolean,
    ): ByteArray {
        val output = ByteArrayOutputStream()
        DataOutputStream(output).use { out ->
            out.writeInt(FORMAT_VERSION)
            out.writeInt(seq)
            out.writeInt(index)
            out.writeInt(entries.size)
            for (entry in entries) {
                out.writeUTF(entry.id)
                out.writeUTF(entry.destination.to)
                out.writeBoolean(specs.getValue(entry.destination.to).history)
                out.writeInt(entry.destination.params.size)
                for ((key, value) in entry.destination.params) {
                    out.writeUTF(key)
                    out.writeUTF(value)
                }
                out.writeInt(entry.destination.search.size)
                for ((key, value) in entry.destination.search) {
                    out.writeUTF(key)
                    when (value) {
                        is String -> {
                            out.writeByte(SEARCH_TAG_STRING)
                            out.writeUTF(value)
                        }
                        is Number -> {
                            out.writeByte(SEARCH_TAG_NUMBER)
                            out.writeDouble(value.toDouble())
                        }
                        is Boolean -> {
                            out.writeByte(SEARCH_TAG_BOOLEAN)
                            out.writeBoolean(value)
                        }
                        else -> error("Unsupported search value: $value")
                    }
                }
                val ctx = if (includeContext) contexts[entry.id] else null
                out.writeBoolean(ctx?.scrollAnchor != null)
                ctx?.scrollAnchor?.let(out::writeUTF)
                out.writeBoolean(ctx?.focusKey != null)
                ctx?.focusKey?.let(out::writeUTF)
            }
        }
        return output.toByteArray()
    }

    private fun applyRestored(
        restoredTimeline: List<RouteEntry>,
        restoredIndex: Int,
        restoredSequence: Int,
        restoredContexts: Map<String, PageContext>,
    ) {
        sequence = maxOf(restoredSequence, restoredTimeline.size)
        contexts.clear()
        contexts.putAll(restoredContexts)
        switch(State(restoredTimeline, restoredIndex))
    }

    fun saveContext(context: PageContext) {
        contexts[current.id] = context.copy(input = context.input.toMap())
    }

    fun context(entry: RouteEntry): PageContext = contexts[entry.id] ?: PageContext()

    fun restoreFocus(entry: RouteEntry, focus: KilnFocus, initialFocus: String? = null, restoreScroll: (String) -> Unit) {
        val context = context(entry)
        context.scrollAnchor?.let(restoreScroll)
        focus.switchRoute(entry.id, context.focusKey ?: initialFocus)
    }

    private fun switch(next: State) {
        while (layers.isNotEmpty()) layers.removeAt(layers.lastIndex).close()
        val retained = next.timeline.mapTo(mutableSetOf(), RouteEntry::id)
        contexts.keys.retainAll(retained)
        Snapshot.withMutableSnapshot {
            state = next
            displayStack.clear()
            displayStack.addAll(visibleStack(next))
        }
        kilnUiNotifyDep(this)
    }

    fun navigate(destination: Destination, replace: Boolean = false) {
        val entry = newEntry(destination)
        val replacing = replace || isTransient(current)
        val next = if (replacing) {
            val timeline = state.timeline.toMutableList()
            timeline[state.index] = entry
            State(timeline, state.index)
        } else {
            val prefix = state.timeline.take(state.index + 1)
            State(prefix + entry, prefix.size)
        }
        switch(next)
    }

    fun openDirect(url: String): Boolean {
        val destination = matchRoute(specs.values.toList(), url) ?: return false
        switch(State(listOf(newEntry(destination)), 0))
        return true
    }

    fun forward(): Boolean {
        val target = findTarget(state.index, 1) ?: return false
        switch(state.copy(index = target))
        return true
    }

    fun back(): Boolean {
        if (systemBack()) return true
        val layer = layers.lastOrNull()
        if (layer != null) {
            if (!layer.handle()) {
                layers.remove(layer)
                layer.close()
            }
            return true
        }
        if (screens.filter { it.entry == current.id }.sortedByDescending(Screen::depth).any { it.handle() }) return true
        val target = findTarget(state.index, -1)
        if (target != null) switch(state.copy(index = target))
        else return onExit()
        return true
    }

    fun registerBackHandler(entry: RouteEntry, depth: Int = 0, handle: () -> Boolean): () -> Unit {
        val screen = Screen(entry.id, depth, handle)
        screens.add(screen)
        return { screens.remove(screen) }
    }

    fun openLayer(close: () -> Unit, handle: () -> Boolean = { false }): () -> Unit {
        val layer = Layer(close, handle)
        layers.add(layer)
        return { if (layers.remove(layer)) close() }
    }

    companion object {
        const val SAVED_STATE_KEY = "kiln_router_state"
        const val MAX_SAVED_ENTRIES = 50
        const val MAX_SAVED_BYTES = 32 * 1024
        private const val FORMAT_VERSION = 1
        private const val SEARCH_TAG_STRING = 0
        private const val SEARCH_TAG_NUMBER = 1
        private const val SEARCH_TAG_BOOLEAN = 2

        fun restore(
            routes: List<RouteSpec>,
            initial: Destination,
            savedState: Bundle?,
            systemBack: () -> Boolean = { false },
            onExit: () -> Boolean = { false },
        ): KilnRouter {
            val router = KilnRouter(routes, initial, systemBack, onExit)
            val bytes = savedState?.getByteArray(SAVED_STATE_KEY) ?: return router
            if (bytes.size > MAX_SAVED_BYTES) return router
            val decoded = runCatching {
                val specs = routes.associateBy(RouteSpec::path)
                DataInputStream(ByteArrayInputStream(bytes)).use { input ->
                    val version = input.readInt()
                    if (version != FORMAT_VERSION) return@runCatching null
                    val savedSequence = input.readInt()
                    val savedIndex = input.readInt()
                    val count = input.readInt()
                    if (count !in 1..MAX_SAVED_ENTRIES || savedIndex !in 0 until count) return@runCatching null
                    val timeline = mutableListOf<RouteEntry>()
                    val restoredContexts = mutableMapOf<String, PageContext>()
                    val seenIds = mutableSetOf<String>()
                    var adjustedIndex = -1
                    for (i in 0 until count) {
                        val id = input.readUTF()
                        val to = input.readUTF()
                        val history = input.readBoolean()
                        val paramCount = input.readInt()
                        if (paramCount < 0) return@runCatching null
                        val params = buildMap(paramCount) {
                            repeat(paramCount) { put(input.readUTF(), input.readUTF()) }
                        }
                        val searchCount = input.readInt()
                        if (searchCount < 0) return@runCatching null
                        val search = buildMap<String, Any>(searchCount) {
                            repeat(searchCount) {
                                val key = input.readUTF()
                                val value: Any = when (input.readByte().toInt()) {
                                    SEARCH_TAG_STRING -> input.readUTF()
                                    SEARCH_TAG_NUMBER -> input.readDouble()
                                    SEARCH_TAG_BOOLEAN -> input.readBoolean()
                                    else -> return@runCatching null
                                }
                                put(key, value)
                            }
                        }
                        val scrollAnchor = if (input.readBoolean()) input.readUTF() else null
                        val focusKey = if (input.readBoolean()) input.readUTF() else null
                        val spec = specs[to]
                        val destination = if (spec != null && spec.history == history && id.isNotEmpty() && seenIds.add(id)) {
                            runCatching { router.validateDestination(Destination(to, params, search)) }.getOrNull()
                        } else null
                        if (destination != null) {
                            if (i == savedIndex) adjustedIndex = timeline.size
                            timeline.add(RouteEntry(id, destination))
                            if (scrollAnchor != null || focusKey != null) {
                                restoredContexts[id] = PageContext(scrollAnchor = scrollAnchor, focusKey = focusKey)
                            }
                        }
                    }
                    if (timeline.isEmpty()) return@runCatching null
                    val finalIndex = if (adjustedIndex in timeline.indices) adjustedIndex else timeline.lastIndex
                    Triple(timeline, finalIndex, savedSequence to restoredContexts)
                }
            }.getOrNull() ?: return router
            val (timeline, finalIndex, meta) = decoded
            router.applyRestored(timeline, finalIndex, meta.first, meta.second)
            return router
        }

        fun saver(
            routes: List<RouteSpec>,
            initial: Destination,
            systemBack: () -> Boolean = { false },
            onExit: () -> Boolean = { false },
        ): Saver<KilnRouter, Bundle> = Saver(
            save = { it.saveState() },
            restore = { restore(routes, initial, it, systemBack, onExit) },
        )
    }
}

@Composable
fun rememberKilnRouter(
    routes: List<RouteSpec>,
    initial: Destination,
    systemBack: () -> Boolean = { false },
    onExit: () -> Boolean = { false },
): KilnRouter {
    val latestSystemBack by rememberUpdatedState(systemBack)
    val latestOnExit by rememberUpdatedState(onExit)
    return rememberSaveable(
        saver = KilnRouter.saver(
            routes = routes,
            initial = initial,
            systemBack = { latestSystemBack() },
            onExit = { latestOnExit() },
        ),
    ) {
        KilnRouter(
            routes = routes,
            initial = initial,
            systemBack = { latestSystemBack() },
            onExit = { latestOnExit() },
        )
    }
}

@Composable
fun useBackHandler(router: KilnRouter, entry: RouteEntry, depth: Int = 0, handle: () -> Boolean) {
    val latest by rememberUpdatedState(handle)
    DisposableEffect(router, entry, depth) {
        val dispose = router.registerBackHandler(entry, depth) { latest() }
        onDispose(dispose)
    }
}

/**
 * The page of the current entry, replaced at once as in the DOM. `NavDisplay` is not used: even with
 * `EnterTransition.None` it starts the change from an effect, so the leaving page stays for one
 * frame and both are composed for two more.
 */
@Composable
fun KilnNavDisplay(router: KilnRouter, content: @Composable (RouteEntry) -> Unit) {
    val stack = router.backStack
    val registry = LocalKilnVirtualListRegistry.current ?: remember { KilnVirtualListRegistry() }
    val focusHost = LocalKilnUiFocus.current
    // Not `BackHandler`: what the router and `onExit` do not take is the system's.
    KilnBackOrNext(enabled = true) { router.back() }
    androidx.compose.runtime.CompositionLocalProvider(
        LocalKilnRouter provides router,
        LocalKilnVirtualListRegistry provides registry,
    ) {
        // The entries keep the saved state of the pages which are in the stack and not on the screen.
        val pages = rememberDecoratedNavEntries(
            backStack = stack,
            entryDecorators = listOf(rememberSaveableStateHolderNavEntryDecorator()),
        ) { route ->
            NavEntry(route, contentKey = route.id) { entry ->
                LaunchedEffect(entry.id) {
                    val nested = registry.nestedFocus(entry.id)
                    if (nested != null) {
                        registry.restoreRowBack(
                            outerListId = nested.outerListId,
                            rowKey = nested.rowKey,
                            innerListId = nested.innerListId,
                            itemKey = nested.itemKey,
                            focus = focusHost?.controller,
                            targetId = nested.targetId,
                        )
                    }
                }
                androidx.compose.runtime.CompositionLocalProvider(LocalKilnRouteEntry provides entry) {
                    // The page is as large as the window, as in a browser, whatever its root takes. A navigation
                    // layer which wraps a screen of `position: absolute` content is empty, and Android then draws
                    // no `BasicText` of a focused dialog in it. Minimum sizes are not passed on to the root.
                    Box(Modifier.fillMaxSize()) { content(entry) }
                }
            }
        }
        val page = pages.last()
        key(page.contentKey) { page.Content() }
    }
}
