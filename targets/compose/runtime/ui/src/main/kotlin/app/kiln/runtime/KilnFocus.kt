package app.kiln.runtime

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlin.math.abs

enum class FocusDirection { Left, Right, Up, Down }
enum class FocusModality { Dpad, Pointer, Touch }
enum class FocusKind { Shelf, Grid, Rail, Modal, Anchor, Spatial }

fun focusId(route: String, zone: String, key: String, control: String): String =
    listOf(route, zone, key, control).onEach { require(it.isNotEmpty() && '/' !in it) }.joinToString("/")

data class FocusGroup(
    val route: String,
    val scope: String,
    val kind: FocusKind,
    val targets: List<String>,
    val edges: Map<FocusDirection, String> = emptyMap(),
    val entry: String? = null,
    val fallback: String? = null,
    val rtl: Boolean = false,
)

/** The border box of a target in the coordinates of the root, not cut by what scrolls or clips. */
data class FocusRect(val left: Double = 0.0, val top: Double = 0.0, val width: Double = 0.0, val height: Double = 0.0) {
    internal val centerX get() = left + width / 2
}

/**
 * A rectangle as an arrow sees it: [near] and [far] grow in the direction of the arrow, [low] and
 * [high] lie across it. One set of comparisons then serves the four directions.
 */
private class Seen(rect: FocusRect, direction: FocusDirection) {
    private val horizontal = direction == FocusDirection.Left || direction == FocusDirection.Right
    private val back = direction == FocusDirection.Left || direction == FocusDirection.Up
    private val start = if (horizontal) rect.left else rect.top
    private val end = start + if (horizontal) rect.width else rect.height
    val near = if (back) -end else start
    val far = if (back) -start else end
    val low = if (horizontal) rect.top else rect.left
    val high = low + if (horizontal) rect.height else rect.width
}

/**
 * Which of two targets an arrow of a spatial group prefers, as `FocusFinder` of Android does
 * (`docs/guide/reference/focus.md`): the source is [from].
 */
private class Aim(rect: FocusRect, private val direction: FocusDirection) {
    private val from = Seen(rect, direction)
    private val vertical = direction == FocusDirection.Up || direction == FocusDirection.Down

    /** The candidate reaches further than the source, and begins further or behind its far edge. */
    private fun ahead(to: Seen) = (from.near < to.near || from.far <= to.near) && from.far < to.far
    private fun inBeam(to: Seen) = to.high > from.low && to.low < from.high
    private fun gap(to: Seen) = (to.near - from.far).coerceAtLeast(0.0)

    /** [a] is in the row (or column) of the source and [b] is not, and that decides. */
    private fun beamBeats(a: Seen, b: Seen) = inBeam(a) && !inBeam(b) &&
        // Up and down: unless [b] lies wholly ahead and ends before [a] begins.
        (!vertical || from.far > b.near || gap(a) < (b.far - from.far).coerceAtLeast(1.0))

    private fun score(to: Seen): Double {
        val major = gap(to)
        val minor = (to.low + to.high - from.low - from.high) / 2
        return 13 * major * major + minor * minor
    }

    /** The first of [candidates] which none that follows it beats. */
    fun best(candidates: List<Pair<String, FocusRect>>): String? {
        var best: Pair<String, Seen>? = null
        for ((id, rect) in candidates) {
            val next = Seen(rect, direction)
            if (!ahead(next)) continue
            val held = best?.second
            if (held == null || beamBeats(next, held) || !beamBeats(held, next) && score(next) < score(held)) best = id to next
        }
        return best?.first
    }
}

data class FocusTarget(
    val id: String,
    val zone: String,
    val rect: FocusRect = FocusRect(),
    val disabled: Boolean = false,
    val leaving: Boolean = false,
    val hidden: Boolean = false,
    val activatable: Boolean = true,
)

data class FocusRequest(val target: String, val epoch: Int, val revision: Int, val generation: Int)
data class FocusPosition(val id: String, val index: Int)

class KilnFocus(
    groups: Map<String, FocusGroup>,
    targets: List<FocusTarget>,
    route: String,
    private val clearFocus: () -> Unit,
    private val activate: (String, Boolean) -> Unit = { _, _ -> },
    private val materialize: (FocusRequest, Int) -> (() -> Unit)? = { _, _ -> null },
    private val onTargetRequest: ((String) -> Unit)? = null,
    internal val autoPlace: Boolean = false,
    /** A target which is composed and not on the screen: a lazy list composes ahead without placing. */
    private val offScreen: (String) -> Boolean = { false },
) {
    val groups: MutableMap<String, FocusGroup> = groups.toMutableMap()
    private val targets = targets.associateBy { it.id }.toMutableMap()
    private val mounted = mutableMapOf<String, () -> Unit>()
    private val anchors = mutableMapOf<Pair<String, String?>, FocusPosition>()
    private val content = mutableMapOf<Pair<String, String?>, FocusPosition>()
    private val layers = mutableListOf<Pair<String?, FocusPosition?>>()
    internal val rows = groups.mapValues { it.value.targets }.toMutableMap()
    internal val memory = mutableMapOf<String, FocusPosition>()
    var route = route
        private set
    var scope by mutableStateOf<String?>("page")
        private set
    var focus by mutableStateOf<String?>(null)
        private set
    /** A text field has the system focus: its own keys are not navigation. */
    var editing = false
    var modality by mutableStateOf(FocusModality.Dpad)
        private set
    var pending by mutableStateOf<FocusRequest?>(null)
        private set
    private var waitingPosition: FocusPosition? = null
    private var stopMaterialization: (() -> Unit)? = null
    private var explicitVisible by mutableStateOf<String?>(null)
    var column = 0
        private set
    var epoch = 1
        private set
    var revision = 0
        private set
    var hover by mutableStateOf<String?>(null)
        private set
    var active by mutableStateOf<String?>(null)
        private set
    var scrollAnchor: String? = null
        private set
    private var generation = 0
    private var direction: FocusDirection? = null
    private var pressSource: FocusModality? = null
    private var okHeld = false
    internal var keyboardMenuDelivered = false
        private set
    /** The press has given its long action: its release gives nothing. */
    private var held = false
    /** Grows with every press, so that a host measuring a hold starts again. */
    internal var presses by mutableStateOf(0)
        private set
    /** Whether holding this target has an action of its own, as `onContextMenu` gives. */
    var holds: (String) -> Boolean = { false }
    internal val pressedBy get() = pressSource
    /** False once the finger of the press has moved: then it is no longer held. */
    internal var steady by mutableStateOf(true)
        private set
    internal fun moved() { steady = false }
    /**
     * Set while the focused button is outside the focus groups and takes OK itself: what ends a press
     * which it has in progress. The arrows and Back are taken before the button would see them.
     */
    internal var ownPress: (() -> Unit)? = null
    private var availability by mutableStateOf(0)

    init {
        require(this.targets.size == targets.size) { "KFOC0001: duplicate focus target" }
    }

    private val scopeKey get() = route to scope
    val dpadAnchor get() = anchors[scopeKey]?.id
    val focusVisible get() = focus?.let {
        (modality == FocusModality.Dpad || explicitVisible == it) && usable(it, true) && group(it)?.kind != FocusKind.Anchor
    } ?: false

    private fun group(id: String) = targets[id]?.let { groups[it.zone] }

    fun usable(id: String, live: Boolean = false): Boolean {
        // Invalidate modifier availability when publication or target flags change.
        availability
        val target = targets[id] ?: return false
        val group = groups.getValue(target.zone)
        return !target.disabled && !target.leaving && !target.hidden && group.route == route &&
            group.scope == scope && id in rows[target.zone].orEmpty() && (!live || id in mounted)
    }

    fun mount(id: String, request: () -> Unit): () -> Unit {
        require(id in targets) { "Unknown focus target: $id" }
        check(id !in mounted) { "KFOC0001: $id" }
        mounted[id] = request
        return {
            if (mounted.remove(id) != null) {
                if (active == id) cancelPress()
                if (focus == id) confirm(null)
            }
        }
    }

    /** Where the focus was when the element under it went away, until something takes it again. */
    private var released: FocusPosition? = null

    internal fun initialize(modality: FocusModality, scope: String?, epoch: Int, revision: Int) {
        this.modality = modality
        this.scope = scope
        this.epoch = epoch
        this.revision = revision
    }

    fun position(id: String?): FocusPosition? = targets[id]?.let {
        FocusPosition(it.id, rows[it.zone].orEmpty().indexOf(it.id).coerceAtLeast(0))
    }

    private fun atIndex(ids: List<String>, index: Int): String? {
        if (ids.isEmpty()) return null
        val clamped = index.coerceIn(ids.indices)
        return ids.withIndex().filter { usable(it.value) }.minByOrNull { abs(it.index - clamped) }?.value
    }

    fun resolve(position: FocusPosition?): String? {
        position ?: return null
        if (usable(position.id)) return position.id
        val zone = targets[position.id]?.zone ?: return null
        return atIndex(rows[zone].orEmpty(), position.index) ?: groups[zone]?.fallback?.takeIf { usable(it) }
    }

    private fun enter(zone: String, index: Int? = null, from: String? = null): String? {
        val group = groups[zone] ?: return null
        val ids = rows[zone].orEmpty()
        if (group.kind == FocusKind.Anchor) return null
        if (group.kind == FocusKind.Grid && index != null) return atIndex(ids, index)
        if (group.kind == FocusKind.Shelf && zone in memory) return resolve(memory[zone])
        group.entry?.takeIf { usable(it) }?.let { return it }
        val origin = targets[from]
        if (group.kind == FocusKind.Spatial && origin != null) {
            return ids.filter { usable(it) }.minByOrNull { abs(targets.getValue(it).rect.centerX - origin.rect.centerX) }
        }
        return ids.firstOrNull { usable(it) }
    }

    private fun first(anchor: Boolean): String? = rows.values.asSequence().flatten().firstOrNull {
        (group(it)?.kind == FocusKind.Anchor) == anchor && usable(it, live = anchor)
    }

    private fun firstContent(): String? = targets.keys.firstOrNull {
        val kind = group(it)?.kind
        kind != FocusKind.Anchor && kind != FocusKind.Rail && usable(it, live = false)
    }

    private fun apply(id: String?) {
        when {
            id == null -> clearFocus()
            id == focus -> confirm(id)
            else -> mounted[id]?.invoke()
        }
    }

    fun showFocus(id: String?) {
        explicitVisible = id.takeIf { it == focus }
    }

    private fun wait(position: FocusPosition?): FocusRequest? {
        val stop = stopMaterialization
        stopMaterialization = null
        waitingPosition = position
        pending = position?.let { FocusRequest(it.id, epoch, revision, ++generation) }
        stop?.invoke()
        return pending
    }

    fun request(id: String?, rescue: Boolean = false) {
        val target = id?.takeIf { usable(it) } ?: first(false) ?: first(true)
        if (target != null) onTargetRequest?.invoke(target)
        if (target == null || usable(target, true) && !offScreen(target)) {
            wait(null)
            apply(target)
        }
        if (target != null && target != focus) {
            val position = position(target)!!
            val next = wait(position)!!
            if (rescue && focus?.let { usable(it, true) } != true) apply(first(true))
            val stop = materialize(next, position.index)
            if (pending === next) stopMaterialization = stop else stop?.invoke()
        }
    }

    fun placed(request: FocusRequest): Boolean {
        if (pending != request || !usable(request.target, true) || offScreen(request.target)) return false
        // Placement can be reported before the modifier is ready to take focus.
        // Keep this generation until confirmation or another navigation request.
        apply(request.target)
        return true
    }

    /** From a change of route until something gets focus: that focus is given back, not moved. */
    internal var restoring = false
        private set

    fun confirm(id: String?) {
        if (id != null && !usable(id, true)) return
        if (id != null) restoring = false
        if (id != null) released = null else if (focus != null) released = position(focus)
        if (focus != id) {
            cancelPress()
            explicitVisible = null
        }
        focus = id
        if (id == pending?.target) wait(null)
        if (id != null && modality == FocusModality.Dpad && group(id)?.kind != FocusKind.Anchor) {
            val position = position(id)!!
            val zone = targets.getValue(id).zone
            column = position.index
            memory[zone] = position
            anchors[scopeKey] = position
            scrollAnchor = id
            if (groups.getValue(zone).kind != FocusKind.Rail) content[scopeKey] = position
        }
    }

    private fun navigateFrom(id: String, direction: FocusDirection): String? {
        val zone = targets.getValue(id).zone
        val group = groups.getValue(zone)
        val ids = rows[zone].orEmpty()
        val index = ids.indexOf(id)
        val horizontal = direction == FocusDirection.Left || direction == FocusDirection.Right
        if (group.kind == FocusKind.Spatial) {
            Aim(targets.getValue(id).rect, direction)
                .best(ids.filter { it != id && usable(it) }.map { it to targets.getValue(it).rect })
                ?.let { return it }
        } else if ((group.kind == FocusKind.Rail) != horizontal) {
            val forward = direction == FocusDirection.Down ||
                (horizontal && ((direction == FocusDirection.Right) != group.rtl))
            val indices = if (forward) index + 1 until ids.size else index - 1 downTo 0
            indices.firstOrNull { usable(ids[it]) }?.let { return ids[it] }
        }
        var edge = group.edges[direction]
        val visited = mutableSetOf(zone)
        while (edge != null && visited.add(edge)) {
            val destination = groups[edge] ?: return null
            if (destination.route != route || destination.scope != scope) return null
            if (group.kind == FocusKind.Rail && direction == FocusDirection.Right) {
                resolve(content[scopeKey])?.let { return it }
            }
            enter(edge, index, id)?.let { return it }
            edge = destination.edges[direction]
        }
        return null
    }

    fun arrow(direction: FocusDirection, repeat: Boolean = false) {
        dropHold()
        val wasSpatial = modality == FocusModality.Dpad
        changeModality(FocusModality.Dpad)
        val from = pending?.target ?: dpadAnchor?.takeIf { !wasSpatial && usable(it) } ?: focus
        val changed = this.direction != direction
        this.direction = direction
        val next = if (from != null && usable(from) && group(from)?.kind != FocusKind.Anchor) {
            navigateFrom(from, direction)
        } else first(false)
        when {
            next != null -> request(next)
            pending != null && !changed && repeat -> request(pending?.target)
            changed -> {
                wait(null)
                focus?.takeIf { usable(it, true) }?.let(::confirm)
            }
        }
    }

    fun arrowUp(direction: FocusDirection) {
        if (this.direction == direction) this.direction = null
    }

    fun changeModality(next: FocusModality) {
        if (next == modality) return
        modality = next
        cancelPress()
        if (next != FocusModality.Pointer) hover = null
        if (next != FocusModality.Dpad) wait(null)
    }

    fun pointerMove(id: String?) {
        changeModality(FocusModality.Pointer)
        hover = id?.takeIf { usable(it, true) }
    }

    fun press(id: String?, source: FocusModality) {
        changeModality(source)
        active = id?.takeIf { usable(it, true) && group(it)?.kind != FocusKind.Anchor && targets[it]?.activatable != false }
        pressSource = source.takeIf { active != null }
        held = false
        steady = true
        presses++
    }

    /**
     * The hold time of the press has passed (the host measures it): the long action, once. The press
     * stays until the release, which then gives nothing. A mouse button is not held: it has the right one.
     */
    fun hold() {
        val id = active ?: return
        if (held || pressSource == FocusModality.Pointer || !holds(id) || !usable(id, true)) return
        held = true
        keyboardMenuDelivered = pressSource == FocusModality.Dpad
        activate(id, true)
    }

    /** An arrow or Back ends a press which could be held; any other press is not touched. */
    internal fun dropHold() {
        if (active?.let(holds) == true) cancelPress()
    }

    fun cancelPress() {
        held = false
        active = null
        pressSource = null
    }

    fun release(id: String?, source: FocusModality) {
        val deliver = !held && id != null && id == active && source == pressSource && usable(id, true)
        if (source == pressSource) cancelPress()
        if (deliver) activate(id, false)
    }

    internal fun resetKeyboardActivation() {
        okHeld = false
        keyboardMenuDelivered = false
        if (pressSource == FocusModality.Dpad) cancelPress()
    }

    fun resetInput() {
        okHeld = false
        keyboardMenuDelivered = false
        direction = null
        cancelPress()
    }

    fun okDown(repeat: Boolean = false, long: Boolean = false) {
        if (okHeld || repeat) {
            val id = active
            if (long && okHeld && id != null && pressSource == FocusModality.Dpad && usable(id, true)) {
                keyboardMenuDelivered = true
                cancelPress()
                activate(id, true)
            }
            return
        }
        okHeld = true
        press(focus, FocusModality.Dpad)
    }

    fun okUp() {
        keyboardMenuDelivered = false
        if (!okHeld) return
        okHeld = false
        release(focus, FocusModality.Dpad)
    }

    fun open(scope: String, entry: String? = null) {
        layers += this.scope to position(focus ?: dpadAnchor)
        this.scope = scope
        cancelPress()
        request(entry, rescue = true)
    }

    fun back(
        system: () -> Boolean = { false },
        layer: () -> Boolean = { false },
        screen: () -> Boolean = { false },
        history: () -> Boolean = { false },
    ): Boolean {
        dropHold()
        if (system()) return true
        if (layers.isNotEmpty()) {
            if (layer()) return true
            val (previous, opener) = layers.removeAt(layers.lastIndex)
            scope = previous
            cancelPress()
            request(resolve(opener), rescue = true)
            return true
        }
        return screen() || history()
    }

    fun switchRoute(route: String, entry: String?, modality: FocusModality = this.modality, revision: Int = this.revision) {
        restoring = true
        this.route = route
        this.modality = modality
        this.revision = revision
        scope = "page"
        layers.clear()
        epoch++
        generation = 0
        direction = null
        hover = null
        cancelPress()
        column = position(entry)?.index ?: 0
        request(entry, rescue = true)
    }

    fun exit() {
        scope = null
        wait(null)
        apply(null)
    }

    fun publish(rows: Map<String, List<String>>, revision: Int, loading: Boolean = false) {
        if (revision < this.revision) return
        val old = waitingPosition ?: position(focus)
        this.revision = revision
        this.rows.putAll(rows)
        availability++
        if (active?.let { !usable(it, true) } == true) cancelPress()
        val anchored = old != null && group(old.id)?.kind == FocusKind.Anchor
        if (old != null && loading && !usable(old.id)) {
            wait(old)
            if (focus?.let { usable(it, true) } != true) apply(first(true))
        } else if (anchored && !loading) {
            firstContent()?.let { request(it, rescue = true) }
        } else if (old != null && (pending != null || !usable(old.id, true))) {
            request(resolve(old), rescue = true)
        }
    }

    fun updateTarget(target: FocusTarget) {
        var old = position(target.id) ?: error("Unknown focus target: ${target.id}")
        val dropped = released?.takeIf { focus == null && pending == null && it.id == target.id }
        if (dropped != null) old = dropped
        targets[target.id] = target
        availability++
        if (active == target.id && !usable(target.id, true)) cancelPress()
        if ((focus == target.id || pending?.target == target.id || dropped != null) && !usable(target.id)) {
            request(resolve(old), rescue = true)
        }
    }

    /**
     * The same group with other data: its place among the groups and what it remembers stay. When the
     * focused target is no longer in it, the focus goes to the one now standing at its index.
     */
    private fun updateGroup(id: String, group: FocusGroup) {
        val current = focus ?: pending?.target ?: released?.id
        val old = waitingPosition ?: position(focus) ?: released
        groups[id] = group
        rows[id] = group.targets
        for (targetId in group.targets) {
            val target = targets[targetId]
            if (target == null || target.zone != id) targets[targetId] = target?.copy(zone = id) ?: FocusTarget(targetId, id)
        }
        availability++
        if (current != null && old != null && targets[current]?.zone == id && group.route == route &&
            group.scope == scope && !usable(current)
        ) request(resolve(old), rescue = true)
    }

    fun registerGroup(id: String, group: FocusGroup) {
        if (id in groups) return updateGroup(id, group)
        groups[id] = group
        rows[id] = group.targets
        for (targetId in group.targets) {
            targets.putIfAbsent(targetId, FocusTarget(targetId, id))
        }
        availability++
    }

    fun unregisterGroup(id: String) {
        val old = groups.remove(id) ?: return
        rows.remove(id)
        targets.entries.removeAll { it.value.zone == id }
        availability++
    }
}
