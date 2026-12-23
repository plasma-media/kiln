package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import kiln.generated.m_screens.m_Cards_2e_tsx.Screen_Cards
import kiln.generated.m_screens.m_Cards_2e_tsx.Screen_Propagation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-17 item 1: component properties travel as read functions `() -> T`, so a signal is read
 * only inside the components that use it. A focus change on the 20-card screen must recompose
 * just the focused card — with eager property evaluation every card scope subscribes to the
 * signal and all 20 recompose (the mutation check in docs/reviews/KILN-17.md proves the test
 * catches that: on the old emitter the count assertion fails with 20 recompositions).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class LazyPropsTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun textOf(tag: String): String =
        compose.onNodeWithTag(tag).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("")

    @Test
    fun focusChangeRecomposesOnlyTheFocusedCard() {
        val recompositions = mutableListOf<String>()
        compose.setContent {
            CompositionLocalProvider(
                LocalKilnRecompositionObserver provides { tag -> recompositions.add(tag) },
            ) {
                Screen_Cards()
            }
        }
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()

        // Nobody in the screen scope subscribes to the focus signal; clear and click.
        recompositions.clear()
        compose.onNodeWithTag("set-c7").performClick()
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()

        val cards = recompositions.filter { it.startsWith("btn:") }.map { it.removePrefix("btn:") }.toSet()
        println("LAZY-PROPS focus-change recompositions: $recompositions")
        assertTrue("Expected <= 2 cards recomposed on focus change, got ${cards.size}: $cards", cards.size <= 2)
        assertTrue("Only the focused card c7 may recompose, got $cards", cards.all { it == "c7" })
    }

    @Test
    fun focusedIdPropagatesThroughLazyPropsToEffectAndHandler() {
        compose.setContent { Screen_Propagation(id = "c3") }
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()

        // The card's createEffect reads the lazy prop getter and sees the fresh value.
        compose.onNodeWithTag("set-c7").performClick()
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()
        assertEquals("c7", textOf("effect-out"))

        // The card's onClick handler reads the lazy prop getter at click time. Focus may arrive
        // before the click, so the fresh value is "c7" (set-c7) or "c3" (this card) — never the
        // stale initial "" that an eagerly captured value would carry.
        compose.onNodeWithTag("c3").performClick()
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()
        val note = textOf("note-out")
        assertTrue("Card handler must read the fresh focusedId, got '$note'", note == "c7" || note == "c3")
    }
}