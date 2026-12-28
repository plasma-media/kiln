package app.kiln.runtime

import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.platform.ComposeView
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.semantics.SemanticsPropertyKey
import androidx.activity.ComponentActivity
import app.kiln.logic.kilnSetTimerDispatcher
import app.kiln.logic.kilnResetTimerDispatcher
import androidx.compose.ui.test.rightClick
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.geometry.Offset
import android.view.KeyEvent
import android.os.SystemClock
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import org.junit.rules.ExternalResource
import org.robolectric.Shadows.shadowOf
import android.os.Looper
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextLayoutResult
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

internal class BehaviourState {
    var src by mutableStateOf("a")
    var shown by mutableStateOf(true)
    /** A new one composes the screen again, from nothing. */
    var run by mutableStateOf(0)
    var mode by mutableStateOf("auto")
    var label by mutableStateOf<String?>("one")
    val seen = mutableStateListOf<String>()
    val items = MutableList(20) { "i$it" }
    val rows = MutableList(8) { "r$it" }
    val far = MutableList(40) { "i$it" }
    var start by mutableStateOf("go")
    var entry by mutableStateOf("i30")
    val three = MutableList(3) { "$it" }
    val four = MutableList(4) { "$it" }
    val six = MutableList(6) { "$it" }
}

/**
 * KILN-24: the screen describes how it moves, the runtime adds nothing. The screens of
 * `conformance/scripts/behaviour-screens.mjs`, which Chromium runs in `conformance/behaviour.mjs`.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@OptIn(ExperimentalTestApi::class)
class CompiledBehaviourTest {
    /**
     * Outside the compose rule: what a touch left on the main looper runs out after the activity is gone.
     * Left there, the later tests of this JVM which drive a `ComposeView` by hand get no frames.
     */
    @get:Rule(order = 0) val drained = object : ExternalResource() {
        override fun after() = shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1))
    }
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val goals = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "scroll.cases.json").readText())
        .getJSONObject("behavior").getJSONObject("goals")
    private val state = BehaviourState()
    private var screen by mutableStateOf("")
    private val registry = KilnVirtualListRegistry()

    private fun show(name: String, mode: String = "auto") {
        state.mode = mode
        val first = screen.isEmpty()
        screen = name
        if (first) {
            compose.setContent {
                CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                    key(screen, state.run) { if (screen != "") compiledBehaviourScreens.getValue(screen)(state) }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun x(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().positionInRoot.x
    private fun exists(tag: String) = compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty()
    private fun focus(tag: String) = compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.RequestFocus)

    /** How far the row is scrolled, by the place of a card which keeps its width. */
    private fun scrolled(anchor: Int = 4) = anchor * 120f - x("i$anchor")

    private fun frames(count: Int, read: () -> Float): List<Float> = List(count) {
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()
        read()
    }

    private fun autoIsInstant(name: String, mode: String) {
        show(name, mode)
        compose.mainClock.autoAdvance = false
        focus("i4")
        val seen = frames(20) { scrolled() }
        assertEquals("$name: the place of the first frame: $seen", goals.getDouble("i4").toFloat(), seen.first(), 1f)
        assertTrue("$name stays: $seen", seen.all { abs(it - seen.first()) <= 1f })
    }

    private fun smoothAnimates(name: String, mode: String) {
        show(name, mode)
        compose.mainClock.autoAdvance = false
        val goal = goals.getDouble("i4").toFloat()
        focus("i4")
        val seen = frames(90) { scrolled() }
        assertTrue("$name animates: $seen", seen.first() < goal / 2)
        assertEquals(goal, seen.last(), 1f)
        assertTrue("$name is monotonic: $seen", seen.zipWithNext().all { (a, b) -> b >= a - 1f })
    }

    @Test fun autoRowIsInstant() = autoIsInstant("Row", "auto")
    @Test fun autoScrollIsInstant() = autoIsInstant("Strip", "auto")
    @Test fun smoothRowAnimates() = smoothAnimates("Row", "smooth")
    @Test fun smoothScrollAnimates() = smoothAnimates("Strip", "smooth")
    @Test fun smoothByMediaQuery() = smoothAnimates("Row", "media")

    @Config(qualifiers = "w600dp-h540dp-mdpi")
    @Test fun autoByMediaQuery() = autoIsInstant("Row", "media")

    @Test fun quickPressesEndAtTheLastGoal() {
        show("Row", "smooth")
        compose.mainClock.autoAdvance = false
        focus("i2")
        frames(5) { 0f }
        focus("i4")
        val seen = frames(90) { x("i4") }
        assertEquals(0f, seen.last(), 1f)
        assertTrue("one way: $seen", seen.zipWithNext().all { (a, b) -> b <= a + 1f })
    }

    /** Back restoration under `smooth`: every frame shows the old or the restored place. */
    @Test fun backRestorationIsInstant() {
        show("Rows")
        compose.mainClock.autoAdvance = false
        val scope = MainScope()
        var restored = false
        compose.runOnUiThread { scope.launch { restored = registry.restoreRowBack("outer", "r4", "r4", "i6", targetId = "r4i6") } }
        val places = mutableListOf<Float>()
        repeat(60) {
            compose.mainClock.advanceTimeByFrame()
            compose.waitForIdle()
            if (exists("r4i6")) places += x("r4i6")
        }
        scope.cancel()
        assertTrue("restored", restored)
        assertTrue("moved by frames: ${places.distinct()}", places.isNotEmpty() && places.distinct().size == 1)
        assertEquals(0f, places.last(), 1f)
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode()
    private fun width(tag: String) = node(tag).size.width
    private fun focused(tag: String) = node(tag).config.getOrNull(SemanticsProperties.Focused) == true
    private fun change(write: () -> Unit) = compose.runOnUiThread { write(); Snapshot.sendApplyNotifications() }
    private fun pass(ms: Long) {
        compose.mainClock.advanceTimeBy(ms)
        compose.waitForIdle()
    }

    /** `:leaving`: the element stays for the time of its transition, with its state, out of reach. */
    @Test fun leavingStaysForItsTransition() {
        show("Leaving")
        compose.mainClock.autoAdvance = false
        focus("leaver")
        pass(50)
        val id = node("leaver").id
        change { state.shown = false; state.label = null }
        pass(96)
        assertTrue("on its way: ${width("leaver")}", width("leaver") in 1..199)
        assertTrue("no fallback yet", !exists("fallback"))
        assertTrue("without :leaving it goes at once", !exists("plain"))
        compose.onNodeWithText("one").assertExists()
        assertTrue("no focus", !focused("leaver"))
        if (node("leaver").config.getOrNull(SemanticsActions.OnClick) != null) {
            compose.onNodeWithTag("leaver").performSemanticsAction(SemanticsActions.OnClick)
        }
        compose.onNodeWithTag("leaver").performTouchInput { click() }
        assertEquals("no clicks", emptyList<String>(), state.seen.toList())
        change { state.shown = true; state.label = "two" }
        pass(32)
        assertEquals("the same element", id, node("leaver").id)
        assertTrue("from where it was: ${width("leaver")}", width("leaver") < 200)
        compose.onNodeWithText("two").assertExists()
        pass(400)
        assertEquals(200, width("leaver"))
        change { state.shown = false }
        pass(120)
        assertTrue("gone before its time", exists("leaver"))
        pass(200)
        assertTrue("gone", !exists("leaver") && exists("fallback"))
    }

    /** KILN-25: a frame of a colour transition does not compose the component which declares it. */
    @Test fun inheritedColorTransitionLeavesTheComponent() {
        var on by mutableStateOf(false)
        // The body of the component calls its accessor once each time it is composed.
        var compositions = 0
        compose.setContent {
            KilnScreenHost {
                kiln.generated.behaviour.m_screens.m_Tint_2e_tsx.Ui_Tint(u_on = { compositions++; on }, u_label = { "Tinted" })
            }
        }
        fun color(): Color {
            val layouts = mutableListOf<TextLayoutResult>()
            compose.onNodeWithText("Tinted").performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
            return layouts.single().layoutInput.style.color
        }
        compose.waitForIdle()
        assertEquals(Color(0xFFFF0000), color())
        compose.mainClock.autoAdvance = false
        val before = compositions
        compose.runOnUiThread { on = true }
        val colors = mutableSetOf<Color>()
        repeat(24) {
            compose.mainClock.advanceTimeByFrame()
            compose.waitForIdle()
            colors += color()
        }
        assertEquals(Color(0xFF00FF00), color())
        assertTrue("the text takes the colour of each frame: $colors", colors.size > 5)
        assertEquals("the component is composed for the change only", 1, compositions - before)
    }

    /** `createEffect` runs again for a new value of what it reads: a signal or a memo. */
    @Test fun effectAppliesNewValuesOnly() {
        show("Effects")
        assertEquals(listOf("small", "few"), state.seen.toList())
        for (expected in listOf("recompute,cleanup,small", "recompute,cleanup,big", "recompute,cleanup,big,many", "recompute,cleanup,big")) {
            compose.runOnUiThread { state.seen.clear() }
            compose.onNodeWithTag("more").performSemanticsAction(SemanticsActions.OnClick)
            compose.waitForIdle()
            assertEquals(expected, state.seen.joinToString(","))
        }
    }

    // KILN-56: `onContextMenu` on the screen `Menu` of behaviour-screens.mjs, as behaviour.mjs does on the web.
    private var downTime = 0L
    private val groups = listOf("group", "own")

    private fun menu(mode: String) {
        compose.mainClock.autoAdvance = true
        change { state.label = "on"; state.shown = true; state.run++; state.mode = mode }
        if (screen.isEmpty()) show("Menu", mode)
        compose.waitForIdle()
        focus("a")
        compose.waitForIdle()
        compose.runOnUiThread { state.seen.clear() }
        compose.mainClock.autoAdvance = false
    }

    private fun key(code: Int, action: Int, repeat: Int = 0, held: Long = 0, meta: Int = 0) {
        compose.runOnUiThread {
            val now = SystemClock.uptimeMillis()
            if (action == KeyEvent.ACTION_DOWN && repeat == 0) downTime = now
            compose.activity.window.decorView.dispatchKeyEvent(
                KeyEvent(downTime, downTime + held, action, code, repeat, meta))
        }
        pass(32)
    }

    private fun down(code: Int = KeyEvent.KEYCODE_DPAD_CENTER, repeat: Int = 0, held: Long = 0, meta: Int = 0) =
        key(code, KeyEvent.ACTION_DOWN, repeat, held, meta)
    private fun up(code: Int = KeyEvent.KEYCODE_DPAD_CENTER, held: Long = 0, meta: Int = 0) =
        key(code, KeyEvent.ACTION_UP, held = held, meta = meta)
    private fun seen() = state.seen.toList().joinToString()

    /** KILN-58: what the focus reaches, in the steps which Chromium runs. */
    @Test fun focusReachesAsTheSharedContractSays() {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/focus/reach-scenarios.json").readText())
        assertEquals(1, contract.getInt("version"))
        val codes = mapOf(
            "Enter" to KeyEvent.KEYCODE_DPAD_CENTER,
            "Space" to KeyEvent.KEYCODE_SPACE,
            "ArrowDown" to KeyEvent.KEYCODE_DPAD_DOWN,
        )
        val scenarios = contract.getJSONArray("scenarios")
        for (i in 0 until scenarios.length()) {
            val scenario = scenarios.getJSONObject(i)
            compose.mainClock.autoAdvance = true
            change {
                state.start = scenario.optString("start", "go")
                state.mode = scenario.optString("mode", "auto")
                state.run++
                state.seen.clear()
            }
            screen = scenario.getString("screen").also { name -> if (screen.isEmpty()) show(name, state.mode) else screen = name }
            compose.waitForIdle()
            compose.mainClock.autoAdvance = false
            pass(300)
            var start = 0
            val steps = scenario.getJSONArray("steps")
            for (j in 0 until steps.length()) {
                val step = steps.getJSONObject(j)
                val label = "${scenario.getString("id")} step ${j + 1}"
                if (step.has("focusTo")) { focus(step.getString("focusTo")); pass(32) }
                if (step.has("listTo")) {
                    compose.runOnUiThread { registry.lists.getValue("list").state.requestScrollToItem(step.getInt("listTo")) }
                    pass(96)
                }
                if (step.has("down")) down(codes.getValue(step.getString("down")))
                if (step.has("up")) up(codes.getValue(step.getString("up")))
                pass(step.optLong("wait", 50))
                step.optJSONArray("seen")?.let { expected ->
                    assertEquals(label, List(expected.length(), expected::getString), state.seen.drop(start))
                    start = state.seen.size
                }
                if (step.has("focus")) assertTrue("$label: focus", focused(step.getString("focus")))
                step.optJSONObject("left")?.let { expected ->
                    expected.keys().forEach { assertEquals("$label: left of $it", expected.getDouble(it).toFloat(), x(it), 1f) }
                }
                step.optJSONObject("height")?.let { expected ->
                    expected.keys().forEach { assertEquals("$label: height of $it", expected.getInt(it), node(it).size.height) }
                }
            }
        }
    }

    /** KILN-63: a spatial group reaches what scrolling containers hide, in the steps which Chromium runs. */
    @Test fun spatialFocusInScrollingContainers() {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/focus/spatial-scenarios.json").readText())
        assertEquals(1, contract.getInt("version"))
        val codes = mapOf(
            "ArrowUp" to KeyEvent.KEYCODE_DPAD_UP,
            "ArrowDown" to KeyEvent.KEYCODE_DPAD_DOWN,
            "ArrowLeft" to KeyEvent.KEYCODE_DPAD_LEFT,
            "ArrowRight" to KeyEvent.KEYCODE_DPAD_RIGHT,
        )
        val scenarios = contract.getJSONArray("scenarios")
        val failures = mutableListOf<String>()
        fun focusedTag() = compose.onAllNodes(androidx.compose.ui.test.isFocused(), useUnmergedTree = true).fetchSemanticsNodes()
            .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag) }.singleOrNull()
        /** Whether no ancestor cuts anything off the node: its clipped bounds keep its size. */
        fun whole(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().let { it.boundsInRoot.width >= it.size.width - 1 && it.boundsInRoot.height >= it.size.height - 1 }
        for (i in 0 until scenarios.length()) {
            val scenario = scenarios.getJSONObject(i)
            val id = scenario.getString("id")
            val quick = scenario.optBoolean("quick")
            val hidden = scenario.optBoolean("hidden")
            compose.mainClock.autoAdvance = true
            change { state.mode = scenario.optString("mode", "auto"); state.run++ }
            screen = scenario.getString("screen").also { name -> if (screen.isEmpty()) show(name, state.mode) else screen = name }
            compose.waitForIdle()
            compose.mainClock.autoAdvance = false
            pass(300)
            var repeat = 0
            val steps = scenario.getJSONArray("steps")
            for (j in 0 until steps.length()) {
                val step = steps.getJSONObject(j)
                if (step.has("press")) codes.getValue(step.getString("press")).let { down(it); up(it) }
                if (step.has("hold")) down(codes.getValue(step.getString("hold")), repeat = repeat++)
                if (step.has("release")) { up(codes.getValue(step.getString("release"))); repeat = 0 }
                if (!quick) pass(100)
                if (!step.has("focus")) continue
                val expected = step.getString("focus")
                val actual = focusedTag()
                if (actual != expected) { failures += "$id step ${j + 1}: focus $actual, not $expected"; break }
                if (!quick && !hidden && !whole(expected)) failures += "$id step ${j + 1}: $expected is cut off"
            }
            pass(800)
            if (!hidden) focusedTag()?.let { if (!whole(it)) failures += "$id: $it is cut off at the end" }
        }
        assertEquals(emptyList<String>(), failures)
    }

    /** KILN-67: what a controlled field shows. Chromium runs the same steps. */
    @Test fun controlledFieldsFollowTheSharedContract() {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/input/controlled-scenarios.json").readText())
        assertEquals(1, contract.getInt("version"))
        val scenarios = contract.getJSONArray("scenarios")
        fun value(tag: String, key: SemanticsPropertyKey<AnnotatedString>) = node(tag).config[key].text
        for (i in 0 until scenarios.length()) {
            val scenario = scenarios.getJSONObject(i)
            change { state.label = null; state.run++; state.seen.clear() }
            if (i == 0) show(contract.getString("screen")) else compose.waitForIdle()
            val steps = scenario.getJSONArray("steps")
            var start = 0
            for (j in 0 until steps.length()) {
                val step = steps.getJSONObject(j)
                val label = "${scenario.getString("id")} step ${j + 1}"
                val tag = step.getString("field")
                val field = compose.onNodeWithTag(tag, useUnmergedTree = true)
                focus(tag)
                step.optJSONArray("select")?.let { field.performTextInputSelection(TextRange(it.getInt(0), it.getInt(1))) }
                if (step.optBoolean("clear")) field.performTextClearance()
                if (step.has("type")) field.performTextInput(step.getString("type"))
                if (step.optBoolean("submit")) field.performImeAction()
                if (step.has("outside")) change { state.label = step.getString("outside") }
                compose.waitForIdle()
                pass(100)
                step.optJSONObject("text")?.let { texts ->
                    for (name in texts.keys()) assertEquals("$label: $name", texts.getString(name), value(name, SemanticsProperties.EditableText))
                }
                if (step.has("caret")) {
                    assertEquals("$label: caret", TextRange(step.getInt("caret")), node(tag).config[SemanticsProperties.TextSelectionRange])
                }
                step.optJSONArray("seen")?.let { expected ->
                    assertEquals(label, List(expected.length(), expected::getString), state.seen.drop(start))
                    start = state.seen.size
                }
            }
        }
    }

    /** KILN-68: effects of props. Chromium runs the same steps. */
    @Test fun effectsOfPropsFollowTheSharedContract() {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/effects/prop-scenarios.json").readText())
        assertEquals(1, contract.getInt("version"))
        val unordered = contract.getJSONArray("unordered").let { all -> List(all.length(), all::getString) }
        val scenarios = contract.getJSONArray("scenarios")
        for (i in 0 until scenarios.length()) {
            val scenario = scenarios.getJSONObject(i)
            // The screen of the last scenario leaves first: what it tells then is not of this one.
            if (i > 0) { change { screen = "" }; pass(400) }
            change { state.label = "one"; state.shown = true; state.seen.clear(); state.run++ }
            if (i == 0) show(contract.getString("screen")) else change { screen = contract.getString("screen") }
            pass(500)
            val steps = scenario.getJSONArray("steps")
            val text = sortedMapOf<String, String>()
            var start = 0
            for (j in 0 until steps.length()) {
                val step = steps.getJSONObject(j)
                val label = "${scenario.getString("id")} step ${j + 1}"
                fun field(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)
                if (step.has("click")) field(step.getString("click")).performSemanticsAction(SemanticsActions.OnClick)
                if (step.has("field")) {
                    focus(step.getString("field"))
                    field(step.getString("field")).performTextReplacement(step.getString("type"))
                }
                if (step.has("outside")) change { state.label = if (step.isNull("outside")) null else step.getString("outside") }
                if (step.has("shown")) change { state.shown = step.getBoolean("shown") }
                compose.waitForIdle()
                // Longer than the content of `Show` takes to leave.
                pass(500)
                val told = state.seen.drop(start).groupBy { it.substringBefore(' ') }.filterKeys { it !in unordered }
                start = state.seen.size
                val expected = step.getJSONObject("seen")
                assertEquals(label, expected.keys().asSequence().associateWith { tag ->
                    expected.getJSONArray(tag).let { lines -> List(lines.length(), lines::getString) }
                }, told)
                step.getJSONObject("text").let { changed ->
                    for (name in changed.keys()) if (changed.isNull(name)) text.remove(name) else text[name] = changed.getString(name)
                }
                val actual = compose.onAllNodes(hasSetTextAction(), useUnmergedTree = true).fetchSemanticsNodes().associate {
                    it.config[SemanticsProperties.TestTag] to it.config[SemanticsProperties.EditableText].text
                }.toSortedMap()
                assertEquals(label, text, actual)
            }
        }
    }

    /** KILN-69: a component which an `apply` removes between the phases is not applied, and is cleaned once. */
    @Test fun effectRemovedBetweenItsPhasesIsNotApplied() {
        val seen = mutableListOf<String>()
        val (read, write) = kilnModule_createSignal(0)
        lateinit var removed: ComposeView
        var gone = false

        @Composable fun effect(name: String, apply: (Int) -> Unit) = kilnUi_createEffect({
            kilnUi_onCleanup { seen.add("onCleanup $name") }
            seen.add("compute $name")
            read()
        }) { value ->
            seen.add("apply $name $value")
            apply(value)
            val off: () -> Unit = { seen.add("off $name $value") }
            off
        }

        compose.setContent {
            Column {
                effect("one") { if (it == 1) { gone = true; removed.disposeComposition() } }
                AndroidView({ context -> ComposeView(context).also { removed = it; it.setContent { if (!gone) effect("two") {} } } })
            }
        }
        compose.waitForIdle()
        compose.runOnUiThread { seen.clear(); write(1) }
        compose.waitForIdle()
        assertEquals(
            listOf("compute one", "compute two", "onCleanup one", "onCleanup two", "off one 0", "apply one 1", "onCleanup two", "off two 0"),
            seen,
        )
    }

    /** KILN-69: a cycle of writes which never ends stops with an error, as in Solid, and does not hang. */
    @Test fun effectCycleOfWritesIsStopped() {
        val (read, write) = kilnModule_createSignal(0)
        compose.setContent {
            kilnUi_createEffect({ read() }) { value -> if (value > 0) write(value + 1) }
        }
        compose.waitForIdle()
        compose.runOnUiThread {
            write(1)
            val error = runCatching { kilnUi_flush() }.exceptionOrNull()
            assertEquals("Potential infinite loop detected.", error?.message)
        }
    }

    /** KILN-69: a memo which throws when an effect is checked again after composition is an error of `compute`. */
    @Test fun effectRecheckOfAThrowingMemoDoesNotCrash() {
        var source by mutableStateOf(0)
        val memo = kilnModule_createMemo { if (source == 1) error("boom") else source }
        val seen = mutableListOf<Int>()
        compose.setContent {
            val composed = source
            kilnUi_createEffect({ composed + memo() }) { value -> seen.add(value) }
        }
        compose.waitForIdle()
        compose.runOnUiThread { source = 1 }
        compose.waitForIdle()
        compose.runOnUiThread { source = 2 }
        compose.waitForIdle()
        assertEquals(listOf(0, 4), seen.toList())
    }

    /** KILN-70: no value yet — the component is not composed, and appears when the memo gives one. */
    @Test fun aMemoWithoutAValueHidesItsComponentAloneUntilItHasOne() {
        show("MemoLate")
        pass(300)
        assertTrue(!exists("second"))
        assertEquals("1", node("x").config[SemanticsProperties.EditableText].text)
        compose.onNodeWithTag("two", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        pass(300)
        assertEquals("v2", node("second").config[SemanticsProperties.EditableText].text)
        // Its effects ran while it had nothing to show.
        assertEquals(listOf("effect"), state.seen.toList())
    }

    /** KILN-70: «retry» while the memo still throws keeps the fallback; the focus is not lost. */
    @Test fun retryOfABrokenMemoKeepsTheFallbackAndTheFocus() {
        show("MemoRetry")
        pass(300)
        focus("reset")
        pass(100)
        repeat(3) {
            key(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.ACTION_DOWN)
            key(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.ACTION_UP)
            pass(300)
            assertTrue("fallback after press ${it + 1}", exists("caught"))
            assertTrue("focus after press ${it + 1}", focused("reset"))
        }
        assertEquals(4, state.seen.count { it == "memo first" })
        compose.onNodeWithTag("two", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        pass(300)
        key(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.ACTION_DOWN)
        key(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.ACTION_UP)
        pass(300)
        assertEquals("v2!", node("second").config[SemanticsProperties.EditableText].text)
        assertTrue(!exists("caught"))
    }

    /** KILN-68/69: the order of effects. Chromium runs the same steps. */
    @Test fun effectOrderFollowsTheSharedContract() = effectScenarios("order-scenarios.json", 2, "steps")

    /** Where the targets still differ: this is what Compose does. */
    @Test fun effectOrderKeepsTheRecordedDifferences() = effectScenarios("order-differences.json", 1, "compose")

    private fun effectScenarios(file: String, version: Int, expectation: String) {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/effects/$file").readText())
        assertEquals(version, contract.getInt("version"))
        val scenarios = contract.getJSONArray("scenarios")
        for (i in 0 until scenarios.length()) {
            val scenario = scenarios.getJSONObject(i)
            val name = scenario.getString("screen")
            // The screen before leaves first: what it tells then is not of this one.
            if (i > 0) { change { screen = "" }; pass(300) }
            change { state.seen.clear(); state.run++ }
            if (i == 0) show(name) else change { screen = name }
            pass(300)
            checkSteps(name, scenario.getJSONArray(expectation))
        }
    }

    private fun checkSteps(name: String, steps: org.json.JSONArray) {
        var start = 0
        for (i in 0 until steps.length()) {
            val step = steps.getJSONObject(i)
            val label = "$name step ${i + 1}"
            if (step.has("click")) {
                compose.onNodeWithTag(step.getString("click"), useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
                pass(300)
            }
            val lines = step.getJSONArray("seen")
            assertEquals(label, List(lines.length(), lines::getString), state.seen.drop(start))
            start = state.seen.size
            val text = step.optJSONObject("text") ?: continue
            for (field in text.keys()) {
                assertEquals("$label: $field", text.getString(field), node(field).config[SemanticsProperties.EditableText].text)
            }
        }
    }

    @Test fun keysFollowTheSharedContract() {
        val contract = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "../spec/focus/key-scenarios.json").readText())
        assertEquals(1, contract.getInt("version"))
        val codes = mapOf(
            "Enter" to KeyEvent.KEYCODE_DPAD_CENTER,
            "ArrowRight" to KeyEvent.KEYCODE_DPAD_RIGHT,
            "ArrowLeft" to KeyEvent.KEYCODE_DPAD_LEFT,
            "ArrowDown" to KeyEvent.KEYCODE_DPAD_DOWN,
            "Delete" to KeyEvent.KEYCODE_FORWARD_DEL,
            "Escape" to KeyEvent.KEYCODE_BACK,
            "MediaPlayPause" to KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            "1" to KeyEvent.KEYCODE_1,
            "3" to KeyEvent.KEYCODE_3,
        )
        val modifiers = mapOf(
            "Control" to (KeyEvent.META_CTRL_ON or KeyEvent.META_CTRL_LEFT_ON),
            "Alt" to (KeyEvent.META_ALT_ON or KeyEvent.META_ALT_LEFT_ON),
            "Meta" to (KeyEvent.META_META_ON or KeyEvent.META_META_LEFT_ON),
            "Shift" to (KeyEvent.META_SHIFT_ON or KeyEvent.META_SHIFT_LEFT_ON),
        )
        val clock = KilnTimersTest.ManualTimerDispatcher()
        kilnSetTimerDispatcher(clock)
        try {
            val scenarios = contract.getJSONArray("scenarios")
            for (i in 0 until scenarios.length()) {
                val scenario = scenarios.getJSONObject(i)
                compose.mainClock.autoAdvance = true
                change { state.shown = true; state.run++; state.seen.clear() }
                show(contract.getString("screen"))
                compose.mainClock.autoAdvance = false
                val steps = scenario.getJSONArray("steps")
                var start = 0
                for (j in 0 until steps.length()) {
                    val step = steps.getJSONObject(j)
                    if (step.has("focusTo")) { focus(step.getString("focusTo")); pass(32) }
                    if (step.has("wait")) {
                        pass(step.getLong("wait"))
                        compose.runOnUiThread { clock.tick(step.getLong("wait")) }
                    }
                    if (step.optBoolean("leave")) { change { state.shown = false }; pass(32) }
                    val meta = step.optJSONArray("mods")?.let { mods ->
                        (0 until mods.length()).fold(0) { all, k -> all or modifiers.getValue(mods.getString(k)) }
                    } ?: 0
                    if (step.has("down")) down(codes.getValue(step.getString("down")), repeat = step.optInt("repeat"), meta = meta)
                    if (step.has("up")) up(codes.getValue(step.getString("up")), meta = meta)
                    compose.runOnUiThread { clock.tick(0); Snapshot.sendApplyNotifications() }
                    val label = "${scenario.getString("id")} step ${j + 1}"
                    step.optJSONArray("seen")?.let { expected ->
                        assertEquals(label, List(expected.length(), expected::getString), state.seen.drop(start))
                        start = state.seen.size
                    }
                    if (step.has("focus")) {
                        pass(96)
                        val node = compose.onNodeWithTag(step.getString("focus"), useUnmergedTree = true).fetchSemanticsNode()
                        assertEquals(label, true, node.config.getOrNull(SemanticsProperties.Focused))
                    }
                }
            }
        } finally {
            kilnResetTimerDispatcher()
        }
    }

    @Test fun menuByHeldOkOnceAndTheReleasePressesNothing() {
        for (mode in groups) for (code in listOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER)) {
            menu(mode)
            down(code)
            pass(200)
            assertEquals("$mode $code: before the time", "", seen())
            pass(400)
            assertEquals("$mode $code: held", "menu", seen())
            pass(100)
            assertTrue("$mode $code: the dialog has no focus", compose.onNodeWithTag("d", useUnmergedTree = true)
                .fetchSemanticsNode().config.getOrNull(SemanticsProperties.Focused) == true)
            // The key is still down and repeats into the button of the dialog.
            down(code, repeat = 1, held = 700)
            down(code, repeat = 2, held = 750)
            up(code, held = 800)
            assertEquals("$mode $code: the release pressed something", "menu", seen())
            // A button outside the focus groups takes no OK under the screen's host, with a menu or without.
            if (mode != "group") continue
            down(code)
            up(code)
            assertEquals("$mode $code: the next press", "menu, click d", seen())
        }
    }

    @Test fun menuHoldShowsActiveUntilTheRelease() {
        // The handler opens a dialog which takes the focus, so this looks before the hold time.
        for (mode in groups) {
            menu(mode)
            val rest = node("a").size.height
            down()
            pass(200)
            assertEquals("$mode held", 90, node("a").size.height)
            up(held = 200)
            pass(100)
            assertEquals("$mode released", rest, node("a").size.height)
        }
    }

    @Test fun menuShortPressClicksAtTheRelease() {
        for (mode in groups) {
            menu(mode)
            down()
            pass(100)
            assertEquals(mode, "", seen())
            up(held = 100)
            pass(800)
            assertEquals(mode, "click a", seen())
        }
    }

    /** A device whose timers wait: the repeat, or the release alone, says how long the key was down. */
    @Test fun menuByTheRepeatOrTheRelease() {
        for (mode in groups) {
            menu(mode)
            down()
            down(repeat = 1, held = 900)
            assertEquals("$mode repeat", "menu", seen())
            up(held = 950)
            assertEquals("$mode repeat", "menu", seen())
            menu(mode)
            down()
            up(held = 900)
            assertEquals("$mode release", "menu", seen())
        }
    }

    @Test fun menuHoldIsCancelled() {
        val cancels: Map<String, () -> Unit> = mapOf(
            "arrow" to { down(KeyEvent.KEYCODE_DPAD_RIGHT); up(KeyEvent.KEYCODE_DPAD_RIGHT) },
            "back" to { down(KeyEvent.KEYCODE_BACK) },
            "focus" to { focus("b"); pass(32) },
            "disabled" to { change { state.label = "off" }; pass(64) },
            "unmounted" to { change { state.shown = false }; pass(64) },
        )
        for (mode in groups) for ((name, cancel) in cancels) {
            menu(mode)
            down()
            pass(100)
            cancel()
            pass(700)
            up(held = 100)
            assertEquals("$mode $name", "", seen())
        }
    }

    @Test fun menuByTheMenuKeyShiftF10AndAccessibility() {
        for (mode in groups) {
            menu(mode)
            down(KeyEvent.KEYCODE_MENU)
            down(KeyEvent.KEYCODE_MENU, repeat = 1)
            up(KeyEvent.KEYCODE_MENU)
            assertEquals("$mode menu key", "menu", seen())
            menu(mode)
            down(KeyEvent.KEYCODE_F10, meta = KeyEvent.META_SHIFT_ON)
            up(KeyEvent.KEYCODE_F10)
            assertEquals("$mode Shift+F10", "menu", seen())
            menu(mode)
            compose.onNodeWithTag("a").performSemanticsAction(SemanticsActions.OnLongClick)
            assertEquals("$mode accessibility", "menu", seen())
            menu(mode)
            compose.onNodeWithTag("a").performSemanticsAction(SemanticsActions.OnClick)
            assertEquals("$mode accessibility click", "click a", seen())
        }
    }

    @Test fun menuByLongTouchAndRightButton() {
        for (mode in groups) {
            menu(mode)
            compose.onNodeWithTag("a").performTouchInput { down(center) }
            // Outside a running application nothing tells the composition of the write by itself.
            change {}
            pass(700)
            assertEquals("$mode long touch", "menu", seen())
            compose.onNodeWithTag("a").performTouchInput { up() }
            pass(100)
            assertEquals("$mode lifted", "menu", seen())
            menu(mode)
            compose.onNodeWithTag("a").performTouchInput { click() }
            pass(700)
            assertEquals("$mode tap", "click a", seen())
            menu(mode)
            compose.onNodeWithTag("a").performTouchInput { down(center); moveBy(Offset(viewConfiguration.touchSlop + 8, 0f)) }
            change {}
            pass(700)
            compose.onNodeWithTag("a").performTouchInput { up() }
            pass(100)
            assertTrue("$mode moved finger: ${seen()}", "menu" !in state.seen)
            menu(mode)
            compose.onNodeWithTag("a").performMouseInput { rightClick() }
            pass(700)
            assertEquals("$mode right button", "menu", seen())
            menu(mode)
            compose.onNodeWithTag("a").performMouseInput { moveTo(center); press() }
            pass(700)
            assertEquals("$mode held mouse button", "", seen())
            compose.onNodeWithTag("a").performMouseInput { release() }
            pass(100)
            assertEquals("$mode mouse click", "click a", seen())
        }
    }

}
