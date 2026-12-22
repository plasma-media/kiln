package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.RoborazziTaskType
import com.github.takahirom.roborazzi.captureRoboImage
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Conditional CSS (`@media`, conditional classes, states, motion) through Kotlin emitted by the
 * real compiler, against Chromium (`test-harness/variants.mjs`): rectangles within 4 dp and colours
 * within 3/255 while widths, classes and interaction change in a running screen.
 */
@OptIn(ExperimentalTestApi::class, ExperimentalComposeUiApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w1000dp-h600dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledVariantsParityTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val scale = 2
    private val heightDp = 400

    /** A resizable window: `@media` reads `LocalWindowInfo`, so the Activity stays. */
    private inner class Window : WindowInfo {
        var widthDp by mutableStateOf(960.0)
        override val isWindowFocused = true
        override val containerSize: IntSize
            get() = IntSize((widthDp * scale).roundToInt(), heightDp * scale)
        override val containerDpSize: DpSize
            get() = DpSize(widthDp.dp, heightDp.dp)
    }

    private val window = Window()
    private var active by mutableStateOf<CompiledVariantCase?>(null)
    private var on by mutableStateOf(false)
    /** Takes focus when no element of the case should have it. */
    private val elsewhere = FocusRequester()
    private lateinit var inputMode: InputModeManager

    private class Step(json: JSONObject) {
        val width = json.getDouble("width")
        val on = json.optBoolean("on")
        val time = if (json.has("time")) json.getLong("time") else null
        val hover = if (json.has("hover")) json.getString("hover") else null
        val press = if (json.has("press")) json.getString("press") else null
        val focus = if (json.has("focus")) json.getString("focus") else null
    }

    private fun frames(millis: Long) {
        compose.mainClock.advanceTimeBy(millis)
        compose.waitForIdle()
    }

    /** Writes state as the application would, then lets two frames recompose and lay it out. */
    private fun change(block: () -> Unit) {
        compose.runOnUiThread {
            block()
            Snapshot.sendApplyNotifications()
        }
        frames(64)
    }

    private fun rects(): Map<String, List<Double>> {
        val out = linkedMapOf<String, List<Double>>()
        fun walk(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                val at = node.positionInRoot
                out[tag] = listOf(at.x, at.y, node.size.width.toFloat(), node.size.height.toFloat())
                    .map { it.toDouble() / scale }
            }
            node.children.forEach(::walk)
        }
        walk(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        return out
    }

    /**
     * The hardware rendering path, as on a device: a software `Canvas` clips a translucent layer to
     * its untranslated bounds.
     */
    private fun screenshot(): Bitmap {
        val file = File.createTempFile("kiln-variants", ".png")
        try {
            compose.onRoot().captureRoboImage(file.absolutePath, RoborazziOptions(taskType = RoborazziTaskType.Record))
            return requireNotNull(BitmapFactory.decodeFile(file.absolutePath))
        } finally {
            file.delete()
        }
    }

    private fun contains(bitmap: Bitmap, rect: List<Int>, colour: String): Boolean {
        val wanted = android.graphics.Color.parseColor(colour)
        val (x, y, width, height) = rect.map { it * scale }
        for (px in x until (x + width).coerceAtMost(bitmap.width)) {
            for (py in y until (y + height).coerceAtMost(bitmap.height)) {
                if (distance(bitmap.getPixel(px, py), wanted) <= 3) return true
            }
        }
        return false
    }

    private fun distance(a: Int, b: Int) = maxOf(
        abs(android.graphics.Color.red(a) - android.graphics.Color.red(b)),
        abs(android.graphics.Color.green(a) - android.graphics.Color.green(b)),
        abs(android.graphics.Color.blue(a) - android.graphics.Color.blue(b)),
    )

    @Test
    fun conditionalCssMatchesChromium() {
        val harness = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val golden = JSONObject(harness.resolve("variants.golden.json").readText())
        val inks = golden.getJSONArray("inkColours").let { a -> List(a.length(), a::getString) }
        val cases = golden.getJSONObject("cases")
        val failures = mutableListOf<String>()
        var checked = 0
        var worstRect = 0.0
        var worstColour = 0

        compose.mainClock.autoAdvance = false
        compose.setContent {
            inputMode = LocalInputModeManager.current
            val case = active
            Box(Modifier.requiredSize(1000.dp, 600.dp).background(Color.White), contentAlignment = Alignment.TopStart) {
                Box(Modifier.size(1.dp).focusRequester(elsewhere).focusable())
                if (case != null) {
                    key(case.name) {
                        CompositionLocalProvider(LocalWindowInfo provides window) {
                            Box(Modifier.requiredSize(window.widthDp.dp, heightDp.dp)) { case.render(on) }
                        }
                    }
                }
            }
        }
        frames(64)
        // Keyboard input, as with a TV remote: elements may take focus and show it.
        compose.runOnUiThread { inputMode.requestInputMode(InputMode.Keyboard) }
        val only = System.getProperty("kiln.variants.case")

        for (case in compiledVariantCases) {
            if (only != null && case.name != only) continue
            val steps = cases.getJSONObject(case.name).getJSONArray("steps")
            val definition = List(steps.length()) { Step(steps.getJSONObject(it).getJSONObject("step")) }
            fun ids(name: String) = cases.getJSONObject(case.name).getJSONArray(name)
                .let { a -> List(a.length(), a::getString).toSet() }
            val originsOnly = ids("originsOnly")
            val skipRects = ids("skipRects")
            val onMount = cases.getJSONObject(case.name).getBoolean("onMount")
            change { active = null; on = false }
            change {
                window.widthDp = definition[0].width
                if (!onMount) active = case
            }
            var started: Long? = null
            // A difference which awaits a decision: the case records how far off it is instead of failing.
            val differsBy = cases.getJSONObject(case.name).optDouble("differsBy", 0.0)
            var caseWorst = 0.0

            for (index in 0 until steps.length()) {
                val step = definition[index]
                val expected = steps.getJSONObject(index)
                // A keyboard window focuses its first element by itself; the steps say what has focus.
                change { elsewhere.requestFocus() }
                if (step.time == null) {
                    change {
                        window.widthDp = step.width
                        on = step.on
                    }
                } else {
                    if (started == null) {
                        // Mounting or the class change starts the motion.
                        compose.runOnUiThread {
                            active = case
                            on = step.on
                            Snapshot.sendApplyNotifications()
                        }
                        repeat(MOTION_START_FRAMES) { compose.mainClock.advanceTimeByFrame() }
                        compose.waitForIdle()
                        started = compose.mainClock.currentTime
                    }
                    val wanted = started!! + step.time - compose.mainClock.currentTime
                    if (wanted > 0) frames(wanted)
                }
                step.hover?.let { compose.onNodeWithTag(it).performMouseInput { moveTo(center) } }
                step.press?.let { compose.onNodeWithTag(it).performMouseInput { moveTo(center); press() } }
                step.focus?.let { compose.onNodeWithTag(it).performSemanticsAction(SemanticsActions.RequestFocus) }
                if (step.hover != null || step.press != null || step.focus != null) frames(200)

                val label = "${case.name}#$index"
                val actual = rects()
                val rectsExpected = expected.getJSONObject("rects")
                for (id in rectsExpected.keys()) {
                    if (id in skipRects) continue
                    val want = rectsExpected.getJSONArray(id).let { a -> List(4, a::getDouble) }
                    val got = actual[id]
                    if (got == null) {
                        failures += "$label: $id is missing"
                        continue
                    }
                    val compared = if (id in originsOnly) 2 else 4
                    val error = (0 until compared).maxOf { abs(want[it] - got[it]) }
                    if (differsBy > 0.0) {
                        caseWorst = maxOf(caseWorst, error)
                    } else {
                        worstRect = maxOf(worstRect, error)
                        if (error > 4.0) failures += "$label: $id expected $want got $got"
                    }
                    checked++
                }
                val hidden = expected.getJSONArray("hidden")
                for (i in 0 until hidden.length()) {
                    if (hidden.getString(i) in actual) failures += "$label: ${hidden.getString(i)} must not be shown"
                    checked++
                }
                val points = expected.getJSONArray("points")
                val regions = expected.getJSONArray("regions")
                if (points.length() > 0 || regions.length() > 0) {
                    val bitmap = screenshot()
                    for (i in 0 until points.length()) {
                        val (x, y) = points.getJSONArray(i).let { it.getInt(0) to it.getInt(1) }
                        val want = expected.getJSONArray("pixels").getJSONArray(i)
                        val argb = android.graphics.Color.rgb(want.getInt(0), want.getInt(1), want.getInt(2))
                        val got = bitmap.getPixel(x * scale, y * scale)
                        val error = distance(argb, got)
                        worstColour = maxOf(worstColour, error)
                        if (error > 3) failures += "$label: pixel ($x, $y) expected ${hex(argb)} got ${hex(got)}"
                        checked++
                    }
                    for (i in 0 until regions.length()) {
                        val rect = regions.getJSONArray(i).let { a -> List(4, a::getInt) }
                        val want = expected.getJSONArray("inks").getJSONArray(i).let { a -> List(a.length(), a::getBoolean) }
                        val got = inks.map { contains(bitmap, rect, it) }
                        if (want != got) failures += "$label: colours $inks inside $rect expected $want got $got"
                        checked++
                    }
                    bitmap.recycle()
                }
                if (step.press != null) compose.onNodeWithTag(step.press).performMouseInput { release() }
                if (step.hover != null || step.press != null) {
                    compose.onRoot().performMouseInput { moveTo(Offset(1990f, 1190f)) }
                    frames(64)
                }
            }
            // A recorded difference belongs to `FlexBox`: under the KILN-12 switch it may disappear.
            val closed = System.getProperty("kiln.flex.container", "flexbox") != "flexbox" && caseWorst <= 4.0
            if (differsBy > 0.0) println("VARIANTS PARITY recorded ${case.name}: $differsBy dp, measured $caseWorst dp")
            if (differsBy > 0.0 && !closed && abs(caseWorst - differsBy) > 0.5) {
                failures += "${case.name}: recorded difference is $differsBy dp, measured $caseWorst dp"
            }
        }
        println("VARIANTS PARITY: $checked checks, worst rect ${"%.2f".format(worstRect)} dp, worst colour $worstColour/255")
        assertTrue("Compiled variants differ from Chromium:\n${failures.joinToString("\n")}", failures.isEmpty())
    }

    private fun hex(argb: Int) = "#%06x".format(argb and 0xffffff)

    private companion object {
        /** Frames from a state change to time zero of the motion it starts. */
        const val MOTION_START_FRAMES = 3
    }
}
