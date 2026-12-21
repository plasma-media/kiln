package app.kiln.runtime

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MotionParityTest {
    @Test
    fun samplesChromiumAtControlledTimes() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val fixtures = JSONArray(directory.resolve("motion.fixtures.json").readText())
        val golden = JSONObject(directory.resolve("chromium.golden.json").readText()).getJSONObject("motion")
        for (index in 0 until fixtures.length()) {
            val fixture = fixtures.getJSONObject(index)
            val name = fixture.getString("name")
            val property = fixture.getString("property")
            val input = when (property) {
                "opacity", "width" -> compare(fixture, { it.removeSuffix("px").toDouble() }, ::interpolateNumber) {
                    if (property == "width") {
                        val node = LayoutNode("poster", LayoutStyle(width = LayoutLength(it)))
                        listOf(FlexLayout(node, 480.0, 260.0, false).solve().width)
                    } else listOf(it)
                }
                "background-color" -> compare(fixture, { Color(android.graphics.Color.parseColor(it)) }, ::interpolateColor) {
                    val argb = it.toArgb()
                    listOf(16, 8, 0, 24).map { shift -> ((argb ushr shift) and 255).toDouble() }
                }
                "transform" -> compare(fixture, ::parseTransform, ::interpolateTransform) {
                    val matrix = FloatArray(9)
                    val origin = KilnPosition(LayoutLength(), LayoutLength())
                    transformMatrix(it, origin, 112f, 168f, 1f).getValues(matrix)
                    listOf(0, 3, 1, 4, 2, 5).map { index -> matrix[index].toDouble() }
                }
                else -> error("Unknown fixture property $property")
            }
            val expected = golden.getJSONArray(name)
            assertEquals(name, expected.length(), input.size)
            for ((frame, observed) in input.withIndex()) {
                val reference = if (expected.get(frame) is JSONArray) expected.getJSONArray(frame).let {
                    List(it.length(), it::getDouble)
                } else listOf(expected.getDouble(frame))
                val delta = when (property) {
                    "width" -> 0.02
                    "background-color" -> 1.0
                    else -> 0.00005
                }
                for ((i, pair) in reference.zip(observed).withIndex()) {
                    assertEquals("$name frame $frame component $i", pair.first, pair.second, delta)
                }
            }
        }
    }

    @Test
    fun leavingKeepsSlotUntilTracksFinishAndRemountReusesKey() {
        val presence = KilnPresence<Int>()
        val poster = "poster" to 112
        val nav = "nav" to 72
        val track = KilnTransition(1.0, ::interpolateNumber)
        presence.update(listOf(poster, nav)) { _, _ -> false }
        val exit = KilnTiming(200.0, easing = KilnEasing.Linear)
        track.update(0.0, exit, 0.0)
        val leaving = presence.update(listOf(nav)) { _, _ -> track.isRunning(100.0) }
        assertEquals(listOf(KilnPresenceFrame("poster", 112, true), KilnPresenceFrame("nav", 72, false)), leaving)
        track.update(1.0, exit, 100.0)
        val restored = presence.update(listOf(poster, nav)) { _, _ -> track.isRunning(100.0) }
        assertEquals(false, restored.first().leaving)
        assertEquals(0.5, track.sample(100.0), 0.0)
        track.update(0.0, exit, 200.0, reducedMotion = true)
        assertEquals(listOf(KilnPresenceFrame("nav", 72, false)), presence.update(listOf(nav)) { _, _ -> track.isRunning(200.0) })
    }

    @Test
    fun composedStyleFeedsActualLayoutAndPaint() {
        val normal = KilnStyleFrame(layout = LayoutStyle(width = LayoutLength(112.0)))
        val starting = normal.copy(paint = KilnPaint(opacity = 0f))
        val opacity = KilnLonghand(
            { frame: KilnStyleFrame -> frame.paint.opacity.toDouble() },
            { frame, value -> frame.copy(paint = frame.paint.copy(opacity = value.toFloat())) },
            ::interpolateNumber,
        )
        val width = KilnLonghand(
            { frame: KilnStyleFrame -> requireNotNull(frame.layout.width) },
            { frame, value -> frame.copy(layout = frame.layout.copy(width = value)) },
            ::interpolateLength,
        )
        val time = KilnTiming(200.0, easing = KilnEasing.Linear)
        val opacityTrack = opacity.transition(time)
        val timeline = KilnAnimatedStyle(normal, transitions = listOf(opacityTrack, width.transition(time)),
            starting = starting, now = 0.0)
        assertEquals(0.5f, timeline.sample(100.0).paint.opacity)
        timeline.update(normal.copy(layout = normal.layout.copy(width = LayoutLength(299.0))), 100.0)
        val frame = timeline.sample(200.0)
        val node = LayoutNode("poster", style = frame.layout, paint = frame.paint)
        assertEquals(205.5, FlexLayout(node, 480.0, 260.0, false).solve().width, 0.0)
        timeline.update(normal.copy(paint = KilnPaint(opacity = 0f)), 200.0)
        assertEquals(true, timeline.keepLeaving(250.0))
        opacityTrack.timing = null
        timeline.update(normal, 250.0, reducedMotion = true)
        assertEquals(1f, timeline.sample(250.0).paint.opacity)
        assertEquals(false, timeline.keepLeaving(250.0))
    }

    @Test
    fun pauseFreezesKeyframesAndReducedMotionFinishesFiniteAnimation() {
        fun animation(iterations: Double) = KilnAnimation(mapOf(0.0 to 0.0, 1.0 to 1.0), 0.6,
            KilnTiming(200.0, easing = KilnEasing.Linear), iterations = iterations,
            fill = KilnAnimationFill.Both, interpolate = ::interpolateNumber)
        val finite = animation(1.0)
        finite.update(0.0)
        finite.update(50.0, paused = true)
        finite.update(250.0, paused = false)
        assertEquals(0.25, requireNotNull(finite.sample()), 0.0)
        finite.update(300.0)
        assertEquals(0.5, requireNotNull(finite.sample()), 0.0)
        assertEquals(1.0, requireNotNull(finite.sample(reducedMotion = true)), 0.0)
        assertEquals(null, animation(Double.POSITIVE_INFINITY).sample(reducedMotion = true))
    }

    private fun <T> compare(
        f: JSONObject, parse: (String) -> T, interpolate: (T, T, Double) -> T, read: (T) -> List<Double>,
    ): List<List<Double>> {
        val timing = KilnTiming(f.getDouble("duration"), f.optDouble("delay", 0.0), easing(f.optString("easing", "linear")))
        val times = f.getJSONArray("times").let { List(it.length(), it::getDouble) }
        val from = parse(f.getString("from"))
        val reduced = f.optBoolean("reduced")
        if (f.optString("kind") == "keyframes") {
            val raw = f.getJSONObject("frames")
            val frames = raw.keys().asSequence().associate { it.toDouble() to parse(raw.getString(it)) }
            val direction = KilnAnimationDirection.entries.single { it.name.equals(f.optString("direction", "normal"), true) }
            val fill = KilnAnimationFill.entries.single { it.name.equals(f.optString("fill", "none"), true) }
            val animation = KilnAnimation(frames, from, timing, f.optDouble("iterations", 1.0), direction, fill, interpolate)
            animation.update(0.0)
            return times.map { animation.update(it); read(animation.sample(reduced) ?: from) }
        }
        val transition = KilnTransition(from, interpolate)
        transition.update(parse(f.getString("to")), timing, 0.0, reduced)
        val result = times.map { read(transition.sample(it)) }
        if (f.optBoolean("cancel")) {
            transition.update(parse(f.getString("to")), null, times.last())
            return result + listOf(read(transition.sample(times.last())))
        }
        val reverse = f.optJSONArray("reverse") ?: return result
        transition.update(from, timing, times.last())
        return result + List(reverse.length()) { read(transition.sample(times.last() + reverse.getDouble(it))) }
    }

    private fun easing(css: String): KilnEasing = when (css) {
        "linear" -> KilnEasing.Linear
        "ease-in-out" -> KilnEasing.EaseInOut
        else -> css.removePrefix("cubic-bezier(").removeSuffix(")").split(',').map(String::toDouble)
            .let { (a, b, c, d) -> KilnEasing(a, b, c, d) }
    }

    private fun parseTransform(css: String): List<KilnTransform> =
        if (css == "none") emptyList() else Regex("(\\w+)\\(([^)]+)\\)").findAll(css).map { match ->
            val values = match.groupValues[2].split(',').map { it.trim().removeSuffix("px").toDouble() }
            when (match.groupValues[1]) {
                "translate" -> KilnTransform.Translate(LayoutLength(values[0]), LayoutLength(values[1]))
                "scale" -> KilnTransform.Scale(values[0].toFloat())
                else -> error("Unknown fixture transform")
            }
        }.toList()
}
