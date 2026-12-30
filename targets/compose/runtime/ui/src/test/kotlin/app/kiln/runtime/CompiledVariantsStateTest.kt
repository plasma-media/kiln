package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.movableContentOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What a child's own state does when a variant changes around it, in compiled Kotlin. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class CompiledVariantsStateTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var width by mutableStateOf(360.0)
    private var on by mutableStateOf(false)
    private val window = object : WindowInfo {
        override val isWindowFocused = true
        override val containerSize: IntSize get() = IntSize(width.toInt(), 540)
        override val containerDpSize: DpSize get() = DpSize(width.dp, 540.dp)
    }

    private fun count(tag: String): String = compose.onNodeWithTag(tag).fetchSemanticsNode()
        .config[SemanticsProperties.ContentDescription].single()

    private fun top(tag: String): Float = compose.onNodeWithTag(tag).fetchSemanticsNode().positionInRoot.y

    @Test
    fun positionAndDirectionKeepStateAndDisplayNoneDropsIt() {
        compose.setContent {
            CompositionLocalProvider(LocalWindowInfo provides window) {
                Box(Modifier.requiredSize(width.dp, 540.dp)) { compiledStateCase.render(on) }
            }
        }
        for (tag in listOf("moving", "turned", "hidden", "parent")) compose.onNodeWithTag(tag).performClick()
        compose.waitForIdle()
        assertEquals(listOf("1", "1", "1", "1"), listOf("moving", "turned", "hidden", "parent").map(::count))
        assertEquals(0f, top("moving"))

        // `position` becomes absolute and `flex-direction` becomes a row: nothing is recreated.
        width = 700.0
        compose.waitForIdle()
        assertEquals(160f, top("moving"))
        assertEquals(listOf("1", "1", "1", "1"), listOf("moving", "turned", "hidden", "parent").map(::count))
        width = 360.0
        compose.waitForIdle()
        assertEquals(0f, top("moving"))
        assertEquals("1", count("moving"))

        // `display: none` leaves the composition. Signals of the screen survive, those of children
        // inside the hidden element start over: docs/dev/compose-differences.md.
        on = true
        compose.waitForIdle()
        compose.onNodeWithTag("hidden").assertDoesNotExist()
        on = false
        compose.waitForIdle()
        assertEquals("1", count("parent"))
        assertEquals("0", count("hidden"))
    }

    @Test
    fun movableContentKeepsStateOnlyWhileItIsCalled() {
        var place by mutableStateOf(0)
        var created = 0
        compose.setContent {
            val content = remember { movableContentOf { remember<Int> { ++created } } }
            when (place) {
                0 -> Box { content() }
                1 -> Box { Box { content() } }
                else -> Unit
            }
        }
        for (next in listOf(1, 0)) {
            place = next
            compose.waitForIdle()
        }
        assertEquals("moving between call sites keeps the state", 1, created)
        for (next in listOf(2, 0)) {
            place = next
            compose.waitForIdle()
        }
        assertEquals("content which is not called is disposed", 2, created)
    }
}
