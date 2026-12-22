package app.kiln.runtime

import android.os.Looper
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusManager
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalFocusManager
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import kotlin.math.abs

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w1000dp-h640dp-mdpi")
class FocusScenarioTest {
    @Test
    fun scenariosUseComposeFocusCallbacks() {
        val fixtureDir = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val scenarios = fixtureDir.resolve("../../spec/focus/scenarios")
            .listFiles().orEmpty().filter { it.extension == "json" }.sorted()
        check(scenarios.size >= 14)
        scenarios.forEach { file ->
            Robolectric.buildActivity(ComponentActivity::class.java).use { activity ->
                Scenario(JSONObject(file.readText()), activity.setup().get()).run()
            }
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(64))
            shadowOf(Looper.getMainLooper()).idle()
        }
    }

    private class Scenario(val fixture: JSONObject, activity: ComponentActivity) {
        init { require(fixture.getInt("version") == 2) { "Unsupported focus scenario version" } }

        private val screen = fixture.getJSONObject("screen")
        private val initial = fixture.getJSONObject("initial")
        private val records = screen.getJSONArray("targets").records().associateBy { it.getString("id") }
        private val zones = screen.getJSONObject("zones")
        private val groups = zones.keys().asSequence().associateWith { name ->
            val zone = zones.getJSONObject(name)
            val edges = zone.getJSONObject("edges")
            FocusGroup(
                zone.getString("route"), zone.getString("scope"),
                FocusKind.valueOf(zone.getString("kind").title()), zone.getJSONArray("targets").strings(),
                edges.keys().asSequence().associate { FocusDirection.valueOf(it.title()) to edges.getString(it) },
                zone.string("entry"), zone.string("fallback"), zone.optBoolean("rtl"),
            )
        }
        private val targets = records.mapValues { (id, record) ->
            val rect = record.getJSONArray("rect").numbers()
            FocusTarget(
                id, record.getString("zone"), rect[0] + rect[2] / 2, record.optBoolean("disabled"),
                centerY = rect[1] + rect[3] / 2, activatable = record.optBoolean("activatable", true),
            )
        }
        private val mounted = mutableStateMapOf<String, Boolean>()
        private val rects = mutableMapOf<String, List<Double>>()
        private val widths = mutableStateMapOf<String, Double>()
        private val actions = mutableListOf<String>()
        private val flexZones = fixture.getJSONArray("steps").records().mapNotNull { step ->
            val event = step.getJSONObject("event")
            if (event.getString("type") == "motionFrame") zone(event.string("target")) else null
        }.toSet()
        private lateinit var manager: FocusManager
        private var effect: JSONObject? = null
        private var exited = false
        private var touchDownTime = 0L
        private val rows = KilnFocusRows(initial.optJSONArray("visibleRows")?.strings().orEmpty(),
            groups.mapValues { (_, group) -> group.targets.filter { records.getValue(it).optBoolean("initiallyMounted", true) } })
        private val snapshotZones = mutableSetOf<String>()
        private val history = mutableListOf<Triple<String, String?, FocusModality>>()
        private val focus = KilnFocus(groups, targets.values.toList(),
            record(initial.string("focus"))?.getString("route") ?: records.values.first().getString("route"),
            clearFocus = { manager.clearFocus(force = true) }, activate = ::activate)
        private val view = ComposeView(activity)

        init {
            records.forEach { (id, record) ->
                if (record.optBoolean("initiallyMounted", true) &&
                    zones.getJSONObject(record.getString("zone")).optBoolean("initiallyMounted", true)
                ) mounted[id] = true
            }
            view.setContent {
                manager = LocalFocusManager.current
                KilnLayout(tree(), Modifier.kilnFocusKeys(focus))
            }
            activity.setContentView(view)
        }

        private fun activate(id: String, long: Boolean) {
            check(!long)
            actions += id
            effect?.let { focus.open(it.getString("openScope"), it.getString("target")) }
        }

        private fun record(id: String?) = id?.let(records::get)
        private fun zone(id: String?) = record(id)?.getString("zone")

        @Composable
        private fun targetNode(id: String, style: LayoutStyle): LayoutNode = LayoutNode(
            key = id,
            style = style,
            modifier = key(id) { Modifier.kilnFocusTarget(focus, id) }.onGloballyPositioned {
                val position = it.positionInRoot()
                rects[id] = listOf(position.x.toDouble(), position.y.toDouble(),
                    it.size.width.toDouble(), it.size.height.toDouble())
            },
        )

        @Composable
        private fun tree(): LayoutNode {
            val children = mutableListOf<LayoutNode>()
            for ((zoneName, group) in groups) {
                if (zoneName in flexZones) {
                    val mountedIds = group.targets.filter { mounted[it] == true }
                    if (mountedIds.isEmpty()) continue
                    val origin = records.getValue(group.targets.first()).getJSONArray("rect").numbers()
                    val rowItems = mountedIds.map { id ->
                        val (_, _, width, height) = records.getValue(id).getJSONArray("rect").numbers()
                        targetNode(
                            id,
                            LayoutStyle(
                                width = LayoutLength(widths[id] ?: width),
                                height = LayoutLength(height),
                                shrink = 0.0,
                            ),
                        )
                    }
                    children += LayoutNode(
                        key = "flex:$zoneName",
                        style = LayoutStyle(
                            display = LayoutDisplay.Flex,
                            position = LayoutPosition.Absolute,
                            inset = LayoutEdges(LayoutLength(origin[1]), null, null, LayoutLength(origin[0])),
                            columnGap = 18.0,
                        ),
                        children = rowItems,
                    )
                } else {
                    for (id in group.targets) {
                        if (mounted[id] != true) continue
                        val (x, y, width, height) = records.getValue(id).getJSONArray("rect").numbers()
                        children += targetNode(
                            id,
                            LayoutStyle(
                                position = LayoutPosition.Absolute,
                                inset = LayoutEdges(LayoutLength(y), null, null, LayoutLength(x)),
                                width = LayoutLength(widths[id] ?: width),
                                height = LayoutLength(height),
                            ),
                        )
                    }
                }
            }
            return LayoutNode("screen", children = children)
        }

        private fun frame() {
            Snapshot.sendApplyNotifications()
            val looper = shadowOf(Looper.getMainLooper())
            looper.idleFor(java.time.Duration.ofMillis(32))
            view.forceLayout()
            view.getChildAt(0)?.forceLayout()
            view.measure(View.MeasureSpec.makeMeasureSpec(1000, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(640, View.MeasureSpec.EXACTLY))
            view.layout(0, 0, 1000, 640)
            looper.idle()
        }

        fun run() {
            focus.initialize(FocusModality.valueOf(initial.getString("modality").title()), initial.string("scope"),
                initial.optInt("epoch", 1), initial.optInt("revision", 0))
            initial.optJSONObject("rowMemory")?.let { memory ->
                memory.keys().forEach { focus.memory[it] = focus.position(memory.getString(it))!! }
            }
            frame()
            initial.string("focus")?.let { focus.request(it) }
            checkState(initial, 0)
            val steps = fixture.getJSONArray("steps").records()
            for ((index, step) in steps.withIndex()) {
                event(step.getJSONObject("event"))
                if (snapshotZones.isNotEmpty() && rows.deferred.isNotEmpty()) {
                    rows.approach(zone(focus.focus))
                    publish(focus.revision)
                }
                frame()
                checkState(step.getJSONObject("expect"), index + 1)
            }
            println("${fixture.getString("id")}: ${steps.size + 1} states")
        }

        private fun key(code: Int, up: Boolean = false, repeat: Boolean = false) {
            view.dispatchKeyEvent(KeyEvent(0, 0, if (up) KeyEvent.ACTION_UP else KeyEvent.ACTION_DOWN,
                code, if (repeat) 1 else 0))
        }

        private fun touch(id: String, action: Int) {
            val (x, y, width, height) = rects.getValue(id)
            val time = android.os.SystemClock.uptimeMillis()
            if (action == MotionEvent.ACTION_DOWN) touchDownTime = time
            val properties = MotionEvent.PointerProperties().apply {
                this.id = 0
                toolType = MotionEvent.TOOL_TYPE_FINGER
            }
            val coordinates = MotionEvent.PointerCoords().apply {
                this.x = (x + width / 2).toFloat()
                this.y = (y + height / 2).toFloat()
                pressure = 1f
            }
            val event = MotionEvent.obtain(touchDownTime, time, action, 1, arrayOf(properties), arrayOf(coordinates),
                0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
            try {
                view.dispatchTouchEvent(event)
            } finally {
                event.recycle()
            }
        }

        private fun event(event: JSONObject) {
            effect = event.optJSONObject("effect")
            val target = event.string("target")
            when (val type = event.getString("type")) {
                "arrow" -> key(directionKey(event.getString("direction")), repeat = event.optBoolean("repeat"))
                "keyUp" -> key(directionKey(event.getString("key")), up = true)
                "okDown" -> key(KeyEvent.KEYCODE_DPAD_CENTER, repeat = event.optBoolean("repeat"))
                "okUp" -> key(KeyEvent.KEYCODE_DPAD_CENTER, up = true)
                "pointerMove" -> focus.pointerMove(target)
                "pointerDown" -> focus.press(target, FocusModality.Pointer)
                "touchDown" -> touch(target!!, MotionEvent.ACTION_DOWN)
                "touchUp" -> touch(target!!, MotionEvent.ACTION_UP)
                "touchCancel" -> touch(target!!, MotionEvent.ACTION_CANCEL)
                "targetState" -> focus.updateTarget(targets.getValue(target!!).copy(leaving = event.getBoolean("leaving")))
                "navigate" -> {
                    history += Triple(focus.route, focus.focus, focus.modality)
                    focus.switchRoute(event.getString("route"), target)
                }
                "back" -> back(event)
                "placed" -> {
                    mounted[target!!] = true
                    frame()
                    focus.placed(FocusRequest(target, event.getInt("epoch"), event.getInt("revision"), event.getInt("generation")))
                }
                "snapshot" -> {
                    val order = event.getJSONArray("rowOrder").strings()
                    snapshotZones += order
                    val values = event.getJSONObject("rows")
                    rows.submit(order, order.associateWith { values.getJSONArray(it).strings() },
                        zone(focus.focus), event.optBoolean("forced"))
                    publish(event.getInt("revision"), event.optBoolean("loading"))
                }
                "motionFrame" -> {
                    val width = KilnLonghand(
                        { it.layout.width!!.dp },
                        { frame, value -> frame.copy(layout = frame.layout.copy(width = LayoutLength(value))) },
                        { from, to, progress -> from + (to - from) * progress },
                    )
                    fun style(value: Double) = KilnStyleFrame(LayoutStyle(width = LayoutLength(value)))
                    val animation = KilnAnimatedStyle(style(event.getDouble("fromValue")),
                        listOf(width.transition(KilnTiming(event.getDouble("durationMs"), easing = KilnEasing.Linear))), now = 0.0)
                    animation.update(style(event.getDouble("toValue")), 0.0)
                    widths[target!!] = animation.sample(event.getDouble("elapsedMs")).layout.width!!.dp
                }
                else -> error("Unknown event $type")
            }
        }

        private fun publish(revision: Int, loading: Boolean = false) {
            val changes = snapshotZones.associateWith { rows.rows[it].orEmpty() }
            changes.values.flatten().forEach { mounted[it] = true }
            frame()
            focus.publish(changes, revision, loading)
        }

        private fun back(event: JSONObject) {
            focus.back(screen = {
                if (history.isNotEmpty()) false
                else {
                    val route = groups.values.filter { it.route == focus.route }
                    val rail = route.firstOrNull { it.kind == FocusKind.Rail }
                    val start = route.firstOrNull { it.kind == FocusKind.Grid || it.kind == FocusKind.Shelf }
                    if (groups[zone(focus.focus)]?.kind == FocusKind.Rail) {
                        if (focus.route == "home") {
                            exited = true
                            focus.exit()
                        } else {
                            val home = groups.values.first { it.route == "home" && it.kind == FocusKind.Shelf }
                            focus.switchRoute(home.route, home.entry ?: home.targets.first())
                        }
                    } else {
                        val entry = start?.entry ?: start?.targets?.first()
                        focus.request(entry?.takeIf { it != focus.focus } ?: rail?.targets?.first())
                    }
                    true
                }
            }, history = {
                val previous = history.removeLastOrNull()
                if (previous == null) false
                else {
                    event.optJSONArray("unmounted")?.strings()?.forEach { mounted.remove(it) }
                    frame()
                    focus.switchRoute(previous.first, previous.second, previous.third, event.optInt("revision", focus.revision))
                    true
                }
            })
        }

        private fun checkState(expected: JSONObject, step: Int) {
            val actual = mapOf(
                "focus" to focus.focus, "modality" to focus.modality.name.lowercase(), "focusVisible" to focus.focusVisible,
                "scope" to focus.scope, "column" to focus.column, "pending" to focus.pending?.target, "epoch" to focus.epoch,
                "revision" to focus.revision, "generation" to focus.pending?.generation, "visibleRows" to rows.order,
                "deferredRows" to rows.deferred, "visibleItems" to rows.rows, "scrollAnchor" to focus.scrollAnchor,
                "actions" to actions, "hover" to focus.hover, "active" to focus.active, "dpadAnchor" to focus.dpadAnchor,
                "exited" to exited, "rowMemory" to focus.memory.mapValues { it.value.id }, "rects" to rects,
            )
            compare(expected, actual, "${fixture.getString("id")} step $step")
        }

        private fun compare(expected: Any?, actual: Any?, path: String) {
            when (expected) {
                is JSONObject -> {
                    check(actual is Map<*, *>) { "$path missing object" }
                    expected.keys().forEach { compare(expected.get(it), actual[it], "$path/$it") }
                }
                is JSONArray -> {
                    check(actual is List<*>) { "$path missing list" }
                    assertEquals(path, expected.length(), actual.size)
                    actual.forEachIndexed { index, value -> compare(expected.get(index), value, "$path/$index") }
                }
                is Number -> {
                    check(actual is Number) { "$path missing number" }
                    val tolerance = if ("/rects/" in path) 0.5 else 0.0
                    check(abs(expected.toDouble() - actual.toDouble()) <= tolerance) { "$path expected $expected, got $actual" }
                }
                else -> assertEquals(path, expected.takeUnless { it == JSONObject.NULL }, actual)
            }
        }
    }
}

private fun directionKey(direction: String) = when (direction) {
    "left" -> KeyEvent.KEYCODE_DPAD_LEFT
    "right" -> KeyEvent.KEYCODE_DPAD_RIGHT
    "up" -> KeyEvent.KEYCODE_DPAD_UP
    "down" -> KeyEvent.KEYCODE_DPAD_DOWN
    else -> error("Invalid direction: $direction")
}
private fun String.title() = replaceFirstChar(Char::uppercaseChar)
private fun JSONArray.records() = List(length(), ::getJSONObject)
private fun JSONArray.strings() = List(length(), ::getString)
private fun JSONArray.numbers() = List(length(), ::getDouble)
private fun JSONObject.string(key: String) = if (isNull(key)) null else getString(key)
