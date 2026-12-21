package app.kiln.runtime

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.ui.NavDisplay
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

    private fun newEntry(destination: Destination): RouteEntry {
        val spec = requireNotNull(specs[destination.to]) { "Unknown route" }
        require(destination.params.keys == spec.params.toSet() && destination.params.values.all(::validSegment))
        require(destination.search.keys.all(spec.search::containsKey))
        require(spec.search.all { (key, field) ->
            val value = destination.search[key]
            (value == null && field.optional) || validField(value, field.kind)
        })
        return RouteEntry("route-${++sequence}", destination.copy(params = destination.params.toMap(), search = destination.search.toMap()))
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
}

@Composable
fun useBackHandler(router: KilnRouter, entry: RouteEntry, depth: Int = 0, handle: () -> Boolean) {
    val latest by rememberUpdatedState(handle)
    DisposableEffect(router, entry, depth) {
        val dispose = router.registerBackHandler(entry, depth) { latest() }
        onDispose(dispose)
    }
}

@Composable
fun KilnNavDisplay(router: KilnRouter, content: @Composable (RouteEntry) -> Unit) {
    val stack = router.backStack
    BackHandler(enabled = stack.size == 1) { router.back() }
    NavDisplay(backStack = stack, onBack = { router.back() }) { key ->
        NavEntry(key, contentKey = key.id, content = content)
    }
}
