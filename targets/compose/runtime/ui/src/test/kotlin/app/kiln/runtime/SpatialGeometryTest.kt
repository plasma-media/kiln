package app.kiln.runtime

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** The moves of spatial-geometry-scenarios.json, which focus of the web runtime runs as well. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SpatialGeometryTest {
    private fun JSONArray?.items() = if (this == null) emptyList() else List(length()) { get(it) }
    private fun JSONArray?.strings() = items().map { it as String }

    private fun JSONArray?.placed() = items().map { entry ->
        entry as JSONArray
        val rect = entry.getJSONArray(1)
        entry.getString(0) to FocusRect(rect.getDouble(0), rect.getDouble(1), rect.getDouble(2), rect.getDouble(3))
    }

    @Test fun spatialGroupsChooseTheSharedTargets() {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/focus/spatial-geometry-scenarios.json").readText())
        assertEquals(1, contract.getInt("version"))
        val failures = mutableListOf<String>()
        for (scenario in contract.getJSONArray("scenarios").items().map { it as JSONObject }) {
            val id = scenario.getString("id")
            val zones = listOf("zone", "other").associateWith { scenario.optJSONArray(it).placed() }
            val edges = scenario.optJSONObject("edges")?.keys()?.asSequence()
                ?.associate { edge -> FocusDirection.valueOf(edge.replaceFirstChar { it.uppercase() }) to "other" }.orEmpty()
            val groups = zones.mapValues { (zone, placed) ->
                FocusGroup(
                    "r", "page", FocusKind.Spatial, placed.map { it.first },
                    if (zone == "zone") edges else emptyMap(), rtl = scenario.optBoolean("rtl"),
                )
            }
            val disabled = scenario.optJSONArray("disabled").strings()
            val hidden = scenario.optJSONArray("hidden").strings()
            val leaving = scenario.optJSONArray("leaving").strings()
            val targets = zones.flatMap { (zone, placed) ->
                placed.map { (target, rect) ->
                    FocusTarget(target, zone, rect, target in disabled, target in leaving, target in hidden)
                }
            }
            for (move in scenario.getJSONArray("moves").items().map { (it as JSONArray).strings() }) {
                val (from, direction, to) = move
                lateinit var focus: KilnFocus
                focus = KilnFocus(groups, targets, "r", clearFocus = { focus.confirm(null) })
                for (target in targets) focus.mount(target.id) { focus.confirm(target.id) }
                focus.request(from)
                assertEquals("$id: no start at $from", from, focus.focus)
                focus.arrow(FocusDirection.valueOf(direction.replaceFirstChar { it.uppercase() }))
                if (focus.focus != to) failures += "$id: $from $direction gave ${focus.focus}, not $to"
            }
        }
        assertEquals(emptyList<String>(), failures)
    }
}
