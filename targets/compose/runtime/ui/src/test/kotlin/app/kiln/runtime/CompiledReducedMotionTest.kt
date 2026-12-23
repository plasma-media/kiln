package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** KILN-24: "remove animations" of Android is what `@media (prefers-reduced-motion)` asks, no more. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledReducedMotionTest {
    /** As Android gives the frame clock of Compose with "animator duration scale" 0. */
    private val removed = object : MotionDurationScale {
        override val scaleFactor = 0f
    }

    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>(effectContext = removed)

    private val state = BehaviourState()
    private var plain = -1f

    private fun width(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().size.width

    private fun frames(count: Int) = repeat(count) {
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()
    }


    /** What `ValueAnimator.areAnimatorsEnabled` reads; the framework keeps the setter hidden. */
    private fun systemScale(value: Float) {
        android.animation.ValueAnimator::class.java.getMethod("setDurationScale", Float::class.javaPrimitiveType)
            .invoke(null, value)
    }

    @Before fun removeAnimations() = systemScale(0f)

    @After fun restoreAnimations() = systemScale(1f)

    @Test fun onlyTheMediaRuleOfTheScreenStopsMotion() {
        state.shown = false
        var go by mutableStateOf(false)
        compose.mainClock.autoAdvance = false
        compose.setContent {
            compiledBehaviourScreens.getValue("Motion")(state)
            // The fact this guards against: Compose itself ends an animation at once.
            val animatable = remember { Animatable(0f) }
            LaunchedEffect(go) { if (go) animatable.animateTo(1f, tween(200, easing = LinearEasing)) }
            plain = animatable.value
        }
        frames(2)
        go = true
        state.shown = true
        frames(8)
        assertEquals("Compose alone", 1f, plain, 0f)
        assertEquals("the rule of the screen", 210, width("stops"))
        assertTrue("a transition: ${width("moves")}", width("moves") in 11..150)
        assertTrue("a keyframe animation: ${width("runs")}", width("runs") in 10..150)
        frames(30)
        assertEquals(listOf(210, 210, 210), listOf(width("moves"), width("stops"), width("runs")))
    }

    @Test fun aSmoothScrollStaysSmooth() {
        state.mode = "smooth"
        compose.setContent { compiledBehaviourScreens.getValue("Row")(state) }
        compose.mainClock.autoAdvance = false
        compose.onNodeWithTag("i4").performSemanticsAction(SemanticsActions.RequestFocus)
        val seen = List(90) {
            frames(1)
            480f - compose.onNodeWithTag("i4").fetchSemanticsNode().positionInRoot.x
        }
        assertTrue("animates: ${seen.take(6)}", seen.first() < 240f)
        assertEquals(480f, seen.last(), 1f)
    }
}
