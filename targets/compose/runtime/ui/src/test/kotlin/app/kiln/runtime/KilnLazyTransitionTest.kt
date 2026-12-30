package app.kiln.runtime

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.junit4.v2.createComposeRule
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-99: a transition is made at the first change of its target. The values on every frame are the
 * ones recorded with a transition which was made with the element.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "mdpi")
class KilnLazyTransitionTest {
    @get:Rule val compose = createComposeRule()

    private class Case(
        val name: String,
        val duration: Int = 160,
        val delay: Int = 0,
        val starting: Float? = null,
        /** The target from the frame of the key on. */
        val targets: Map<Int, Float> = emptyMap(),
        val frames: Int = 16,
    )

    private val cases = listOf(
        Case("still", frames = 4),
        Case("first-change", targets = mapOf(3 to 100f)),
        Case("reverse", targets = mapOf(3 to 100f, 8 to 10f), frames = 20),
        Case("delay", delay = 48, targets = mapOf(3 to 100f)),
        Case("negative-delay", delay = -64, targets = mapOf(3 to 100f)),
        Case("starting", starting = 40f),
        Case("starting-reverse", starting = 40f, targets = mapOf(5 to 40f)),
        Case("starting-equal", starting = 10f, targets = mapOf(3 to 100f)),
        Case("no-duration", duration = 0, targets = mapOf(3 to 100f, 8 to 10f)),
        Case("at-once", targets = mapOf(1 to 100f)),
        Case("back-before-it-starts", targets = mapOf(3 to 100f, 4 to 10f)),
    )

    /** A measurement holds the same state object before and after: it has to hear of the animation. */
    @Test fun measureWhichReadTheConstantFollowsTheFirstChange() {
        var target by mutableFloatStateOf(10f)
        compose.setContent {
            val width = rememberKilnFloatTransition(target, 160, 0, LinearOfTest)
            Box(Modifier.testTag("moving").layout { measurable, _ ->
                val placeable = measurable.measure(Constraints.fixed(width.value.toInt(), 5))
                layout(placeable.width, placeable.height) { placeable.place(0, 0) }
            })
        }
        compose.onNodeWithTag("moving").assertWidthIsEqualTo(10.dp)
        compose.runOnIdle { target = 100f }
        compose.onNodeWithTag("moving").assertWidthIsEqualTo(100.dp)
    }

    @Test fun framesOfTheFirstAndLaterChanges() {
        var case by mutableStateOf(cases[0])
        var target by mutableFloatStateOf(10f)
        var serial by mutableIntStateOf(0)
        var float: State<Float>? = null
        var color: State<Color>? = null
        var calc: State<Offset>? = null
        compose.mainClock.autoAdvance = false
        compose.setContent {
            key(serial) {
                val on = target
                float = rememberKilnFloatTransition(on, case.duration, case.delay, LinearOfTest, case.starting)
                color = rememberKilnColorTransition(Color(0f, on / 200f, 0f), case.duration, case.delay, LinearOfTest,
                    case.starting?.let { Color(0f, it / 200f, 0f) })
                calc = rememberKilnCalcTransition(Offset(on, on / 2), case.duration, case.delay, LinearOfTest,
                    case.starting?.let { Offset(it, it / 2) })
            }
        }
        val lines = StringBuilder()
        for (next in cases) {
            compose.runOnIdle { case = next; target = 10f; serial++ }
            val values = mutableListOf<String>()
            for (frame in 0 until next.frames) {
                next.targets[frame]?.let { value -> compose.runOnUiThread { target = value } }
                compose.mainClock.advanceTimeByFrame()
                compose.runOnIdle {
                    values += "%.2f/%08x/%.2f,%.2f".format(java.util.Locale.ROOT, float!!.value, color!!.value.toArgb(), calc!!.value.x, calc!!.value.y)
                }
            }
            lines.append(next.name).append(' ').append(values.drop(1).joinToString(" ")).append('\n')
        }
        System.getProperty("kiln99.record")?.let { File(it).writeText(lines.toString()) }
        val expected = javaClass.getResource("/kiln99-transitions.txt")?.readText()
        if (expected == null) println("KILN99-RECORD\n$lines") else assertEquals(expected.trim(), lines.toString().trim())
    }
}

private val LinearOfTest = androidx.compose.animation.core.LinearEasing
