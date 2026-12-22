package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.VectorConverter
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Verifies [KilnMotionV2] (built on stock Compose Animation: Animatable, TargetBasedAnimation,
 * tween, CubicBezierEasing) against all 14 Chromium motion fixtures in `motion.fixtures.json`,
 * explicitly covering CSS reversing shortening (`rail-reverse`), negative delay
 * (`poster-negative-delay`), and `animation-fill-mode: backwards` with delay
 * (`rail-keyframes-backwards`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MotionV2ParityTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun all14ChromiumMotionFixturesMatchWithStockComposeAnimation() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val fixtures = JSONArray(directory.resolve("motion.fixtures.json").readText())
        val golden = JSONObject(directory.resolve("chromium.golden.json").readText()).getJSONObject("motion")
        assertEquals("Expected all 14 Chromium motion fixtures", 14, fixtures.length())

        for (index in 0 until fixtures.length()) {
            val f = fixtures.getJSONObject(index)
            val name = f.getString("name")
            val property = f.getString("property")
            val observed: List<List<Double>> = when (property) {
                "opacity", "width" -> runFloatFixture(f) { listOf(it.toDouble()) }
                "background-color" -> runColorFixture(f)
                "transform" -> runTransformFixture(f)
                else -> error("Unknown fixture property $property")
            }
            val expected = golden.getJSONArray(name)
            assertEquals(name, expected.length(), observed.size)
            val delta = when (property) {
                "width" -> 0.05
                "background-color" -> 1.0
                else -> 0.001
            }
            for ((frame, got) in observed.withIndex()) {
                val ref = if (expected.get(frame) is JSONArray) {
                    expected.getJSONArray(frame).let { List(it.length(), it::getDouble) }
                } else listOf(expected.getDouble(frame))
                for ((i, pair) in ref.zip(got).withIndex()) {
                    assertEquals("$name frame $frame component $i", pair.first, pair.second, delta)
                }
            }
        }
    }

    @Test
    fun reversingShorteningHalvesDurationWhenReversedAtHalfway() {
        val track = KilnReversingTrack(0f, Float.VectorConverter)
        val timing = track.update(100f, durationMs = 200.0, easing = LinearEasing, nowMs = 0.0)
        assertEquals(200.0 to 0.0, timing)
        assertEquals(50f, track.sample(100.0), 0.01f)

        // Reverse at halfway -> CSS reversing shortening factor = 0.5 -> duration = 100ms
        val revTiming = track.update(0f, durationMs = 200.0, easing = LinearEasing, nowMs = 100.0)
        assertEquals(100.0, revTiming!!.first, 0.001)
        assertEquals(25f, track.sample(150.0), 0.01f)
        assertEquals(0f, track.sample(200.0), 0.01f)
    }

    @Test
    fun keyframesBackwardsFillHoldsStartFrameDuringDelayAndSnapsBackAfter() {
        val track = KilnKeyframesTrack(
            keyframes = mapOf(0.0 to 200f, 1.0 to 240f),
            underlying = 72f,
            durationMs = 200.0,
            delayMs = 40.0,
            easing = LinearEasing,
            iterations = 1.0,
            direction = KilnAnimDirection.Normal,
            fill = KilnAnimFill.Backwards,
            converter = Float.VectorConverter,
        )
        track.update(0.0)
        assertEquals(200f, track.sample()!!, 0.01f) // During delay -> holds 0% frame (200)
        track.update(20.0)
        assertEquals(200f, track.sample()!!, 0.01f)
        track.update(140.0)
        assertEquals(220f, track.sample()!!, 0.01f) // Active midpoint
        track.update(240.0)
        assertNull(track.sample()) // After end with fill:backwards -> falls back to underlying (72)
    }

    @Test
    fun keyframesPauseFreezesAndReducedMotionFinishesFiniteAndSkipsInfinite() {
        fun make(iterations: Double) = KilnKeyframesTrack(
            keyframes = mapOf(0.0 to 0f, 1.0 to 1f),
            underlying = 0.6f,
            durationMs = 200.0,
            easing = LinearEasing,
            iterations = iterations,
            fill = KilnAnimFill.Both,
            converter = Float.VectorConverter,
        )
        val finite = make(1.0)
        finite.update(0.0)
        finite.update(50.0, paused = true)
        finite.update(250.0, paused = false)
        assertEquals(0.25f, finite.sample()!!, 0.001f)
        finite.update(300.0)
        assertEquals(0.5f, finite.sample()!!, 0.001f)
        assertEquals(1.0f, finite.sample(reducedMotion = true)!!, 0.001f)
        assertNull(make(Double.POSITIVE_INFINITY).sample(reducedMotion = true))
    }

    @Test
    fun kilnShowPresenceKeepsLeavingAndRemountsCleanly() {
        var visible by mutableStateOf(true)
        var observedLeaving = false
        compose.setContent {
            KilnShowPresence(visible = visible, exitDurationMs = 150L) {
                observedLeaving = LocalKilnLeaving.current
                Box(Modifier.size(40.dp).testTag("panel"))
            }
        }
        compose.onNodeWithTag("panel").assertIsDisplayed()
        assertEquals(false, observedLeaving)

        compose.runOnUiThread { visible = false }
        compose.mainClock.advanceTimeBy(50L)
        compose.waitForIdle()
        compose.onNodeWithTag("panel").assertIsDisplayed()
        assertEquals(true, observedLeaving)

        compose.mainClock.advanceTimeBy(200L)
        compose.waitForIdle()
        compose.onNodeWithTag("panel").assertDoesNotExist()
    }

    private fun runFloatFixture(f: JSONObject, read: (Float) -> List<Double>): List<List<Double>> {
        val duration = f.getDouble("duration")
        val delay = f.optDouble("delay", 0.0)
        val easing = parseEasing(f.optString("easing", "linear"))
        val times = f.getJSONArray("times").let { List(it.length(), it::getDouble) }
        val from = f.getString("from").removeSuffix("px").toFloat()
        val reduced = f.optBoolean("reduced")

        if (f.optString("kind") == "keyframes") {
            val raw = f.getJSONObject("frames")
            val frames = raw.keys().asSequence().associate { it.toDouble() to raw.getString(it).removeSuffix("px").toFloat() }
            val dir = KilnAnimDirection.entries.single { it.name.equals(f.optString("direction", "normal"), true) }
            val fill = KilnAnimFill.entries.single { it.name.equals(f.optString("fill", "none"), true) }
            val track = KilnKeyframesTrack(
                keyframes = frames,
                underlying = from,
                durationMs = duration,
                delayMs = delay,
                easing = easing,
                iterations = f.optDouble("iterations", 1.0),
                direction = dir,
                fill = fill,
                converter = Float.VectorConverter,
            )
            track.update(0.0)
            return times.map { track.update(it); read(track.sample(reduced) ?: from) }
        }

        val to = f.getString("to").removeSuffix("px").toFloat()
        val track = KilnReversingTrack(from, Float.VectorConverter)
        track.update(to, durationMs = duration, delayMs = delay, easing = easing, nowMs = 0.0, reducedMotion = reduced)
        val out = times.map { read(track.sample(it)) }.toMutableList()
        if (f.optBoolean("cancel")) {
            track.cancel(times.last())
            out += read(track.sample(times.last()))
            return out
        }
        val reverse = f.optJSONArray("reverse") ?: return out
        track.update(from, durationMs = duration, delayMs = delay, easing = easing, nowMs = times.last())
        for (i in 0 until reverse.length()) {
            out += read(track.sample(times.last() + reverse.getDouble(i)))
        }
        return out
    }

    private fun runColorFixture(f: JSONObject): List<List<Double>> {
        val duration = f.getDouble("duration")
        val delay = f.optDouble("delay", 0.0)
        val easing = parseEasing(f.optString("easing", "linear"))
        val times = f.getJSONArray("times").let { List(it.length(), it::getDouble) }
        val from = Color(android.graphics.Color.parseColor(f.getString("from")))
        val to = Color(android.graphics.Color.parseColor(f.getString("to")))
        val track = KilnReversingTrack(from, KilnPremultipliedColorConverter)
        track.update(to, durationMs = duration, delayMs = delay, easing = easing, nowMs = 0.0, reducedMotion = f.optBoolean("reduced"))
        return times.map { t ->
            val argb = track.sample(t).toArgb()
            listOf(16, 8, 0, 24).map { shift -> ((argb ushr shift) and 255).toDouble() }
        }
    }

    private fun runTransformFixture(f: JSONObject): List<List<Double>> {
        val duration = f.getDouble("duration")
        val delay = f.optDouble("delay", 0.0)
        val easing = parseEasing(f.optString("easing", "linear"))
        val times = f.getJSONArray("times").let { List(it.length(), it::getDouble) }
        val (fromTx, fromTy, fromScale) = parseSimpleTransform(f.getString("from"))
        val (toTx, toTy, toScale) = parseSimpleTransform(f.getString("to"))

        val txTrack = KilnReversingTrack(fromTx, Float.VectorConverter)
        val tyTrack = KilnReversingTrack(fromTy, Float.VectorConverter)
        val scaleTrack = KilnReversingTrack(fromScale, Float.VectorConverter)
        txTrack.update(toTx, duration, delay, easing, 0.0)
        tyTrack.update(toTy, duration, delay, easing, 0.0)
        scaleTrack.update(toScale, duration, delay, easing, 0.0)

        return times.map { t ->
            val tx = txTrack.sample(t)
            val ty = tyTrack.sample(t)
            val sc = scaleTrack.sample(t)
            val ops = listOf(
                KilnTransform.Translate(LayoutLength(tx.toDouble()), LayoutLength(ty.toDouble())),
                KilnTransform.Scale(sc),
            )
            val m = FloatArray(9)
            transformMatrix(ops, KilnPosition(LayoutLength(), LayoutLength()), 112f, 168f, 1f).getValues(m)
            listOf(0, 3, 1, 4, 2, 5).map { idx -> m[idx].toDouble() }
        }
    }

    private fun parseSimpleTransform(css: String): Triple<Float, Float, Float> {
        if (css == "none") return Triple(0f, 0f, 1f)
        var tx = 0f; var ty = 0f; var sc = 1f
        for (m in Regex("(\\w+)\\(([^)]+)\\)").findAll(css)) {
            val vals = m.groupValues[2].split(',').map { it.trim().removeSuffix("px").toFloat() }
            when (m.groupValues[1]) {
                "translate" -> { tx = vals[0]; ty = vals[1] }
                "scale" -> sc = vals[0]
            }
        }
        return Triple(tx, ty, sc)
    }

    private fun parseEasing(css: String): Easing = when (css) {
        "linear" -> LinearEasing
        "ease" -> KilnEase
        "ease-in" -> KilnEaseIn
        "ease-out" -> KilnEaseOut
        "ease-in-out" -> KilnEaseInOut
        else -> css.removePrefix("cubic-bezier(").removeSuffix(")").split(',').map { it.trim().toFloat() }
            .let { (a, b, c, d) -> CubicBezierEasing(a, b, c, d) }
    }
}
