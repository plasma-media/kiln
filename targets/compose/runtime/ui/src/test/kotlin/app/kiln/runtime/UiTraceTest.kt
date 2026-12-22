package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home
import kiln.generated.m_screens.m_Trace_2e_tsx.Screen_Trace
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class UiTraceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun generatedScreenMatchesSharedTrace() {
        val expected = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "ui-trace.json").readText())
        val entries = mutableListOf<Pair<String, Double>>()
        val mounted = mutableStateOf(true)
        compose.setContent {
            if (mounted.value) Screen_Trace("Kiln", record = { name, value -> entries.add(name to value) })
        }
        fun trace(name: String) {
            compose.waitForIdle()
            compose.runOnIdle {
                val actual = JSONArray(entries.map { (label, value) -> JSONArray(listOf(label, value)) })
                assertEquals(expected.getJSONArray(name).toString(), actual.toString())
            }
        }
        trace("initial")
        compose.onNodeWithTag("noise").performClick()
        trace("initial")
        compose.onNodeWithTag("advance").performClick()
        trace("queued")
        compose.onNodeWithTag("effect").performClick()
        trace("applied")
        compose.onNodeWithTag("branch").performClick()
        compose.onNodeWithTag("branch").performClick()
        trace("keyChanged")
        compose.onNodeWithTag("close").performClick()
        trace("branchClosed")
        compose.runOnIdle { mounted.value = false }
        trace("disposed")
    }

    @Test fun focusUsesCompiledTargetsAndSharedController() {
        val ids = listOf("advance", "noise")
        val groups = mapOf("controls" to FocusGroup("trace", "page", FocusKind.Shelf, ids))
        val focus = KilnUiFocus(groups, ids.map { FocusTarget(it, "controls") }, "trace") {}
        val entries = mutableListOf<Pair<String, Double>>()
        compose.setContent {
            CompositionLocalProvider(LocalKilnUiFocus provides focus) {
                Screen_Trace("Kiln", record = { name, value -> entries.add(name to value) })
            }
        }
        compose.runOnIdle { focus.controller.request(ids[0]) }
        compose.onNodeWithTag(ids[0]).assertIsFocused().performKeyInput { pressKey(Key.DirectionRight) }
        compose.onNodeWithTag(ids[1]).assertIsFocused()
        val expected = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "ui-trace.json").readText())
        compose.runOnIdle {
            val actual = JSONArray(entries.filter { it.first in setOf("focus", "blur") }
                .map { (label, value) -> JSONArray(listOf(label, value)) })
            assertEquals(expected.getJSONArray("focus").toString(), actual.toString())
        }
    }

    @Test fun keyedRowKeepsLocalSignalWhenMoved() {
        val clicks = mutableListOf<Double>()
        compose.setContent { Screen_Trace("Kiln", record = { name, value -> if (name == "row") clicks.add(value) }) }
        compose.onNodeWithTag("9").performClick()
        compose.onNodeWithTag("advance").performClick()
        compose.onNodeWithTag("9").performClick()
        compose.runOnIdle { assertEquals(listOf(1.0, 2.0), clicks) }
    }

    @Test fun asyncLogicAbortsWhenCompiledOwnerLeaves() {
        val mounted = mutableStateOf(true)
        val events = mutableListOf<String>()
        compose.setContent { if (mounted.value) Screen_Trace("Kiln", record = { name, _ -> events.add(name) }) }
        compose.onNodeWithTag("async").performClick()
        compose.waitUntil { "started" in events }
        compose.runOnIdle { mounted.value = false }
        compose.waitForIdle()
        compose.runOnIdle {
            assertEquals(events.toString(), listOf("started", "finished"),
                events.filter { it in setOf("started", "finished", "completed") })
        }
    }

    @Test fun compiledPosterMatchesExistingGeometryGolden() {
        val golden = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "chromium.golden.json").readText())
        val rect = golden.getJSONObject("cases").getJSONObject("plasma-tv-poster-expanded").getJSONObject("rects")
            .getJSONArray("two")
        compose.setContent { Screen_Home("Kiln") }
        compose.onNodeWithTag("poster").assertWidthIsEqualTo(rect.getDouble(2).dp).assertHeightIsEqualTo(rect.getDouble(3).dp)
    }
}
