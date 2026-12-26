package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.RecomposeScope
import androidx.compose.runtime.currentComposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.tooling.ComposeToolingFlags
import androidx.compose.runtime.tooling.CompositionObserver
import androidx.compose.runtime.tooling.ObservableComposition
import androidx.compose.runtime.tooling.setObserver
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.kiln34.m_ThemesMany_2e_tsx.Screen_ThemesMany
import kiln.generated.kiln34.m_Themes_2e_tsx.Screen_Themes
import org.junit.After
import org.junit.Before
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowTrace

/**
 * KILN-40: what a switch of the theme costs. The screen of 163 elements and more only paints themed
 * backgrounds, borders, gradients and texts: nothing is composed again and nothing is measured again.
 */
@OptIn(androidx.compose.runtime.ExperimentalComposeRuntimeApi::class, androidx.compose.runtime.tooling.ComposeToolingApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledThemesCostTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var shown by mutableStateOf(true)

    /** Compose traces every node it measures and places only when asked to. */
    @Before fun trace() { ComposeToolingFlags.isVerboseTracingEnabled = true }

    /** Restart scopes entered: each is one piece of the screen composed again. */
    private var composed = 0

    private val observer = object : CompositionObserver {
        override fun onBeginComposition(composition: ObservableComposition) = Unit
        override fun onEndComposition(composition: ObservableComposition) = Unit
        override fun onScopeEnter(scope: RecomposeScope) { composed++ }
        override fun onScopeExit(scope: RecomposeScope) = Unit
        override fun onReadInScope(scope: RecomposeScope, value: Any) = Unit
        override fun onScopeInvalidated(scope: RecomposeScope, value: Any?) = Unit
        override fun onScopeDisposed(scope: RecomposeScope) = Unit
    }

    @After fun leave() {
        ComposeToolingFlags.isVerboseTracingEnabled = false
        shown = false
        compose.mainClock.advanceTimeBy(100)
        compose.waitForIdle()
    }

    private fun settle() {
        repeat(10) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    /** The nodes measured and placed since the last reset: Compose traces each, Robolectric keeps the names. */
    private fun layoutPasses(): Int = ShadowTrace.getPreviousSections().count {
        it == "Compose:measure" || it == "Compose:layout" || it == "AndroidOwner:onMeasure" || it == "AndroidOwner:onLayout"
    }

    private fun show(content: @Composable () -> Unit) {
        compose.setContent {
            val composition = currentComposer.composition
            DisposableEffect(composition) {
                val handle = composition.setObserver(observer)
                onDispose { handle?.dispose() }
            }
            if (shown) KilnScreenHost { content() }
        }
        settle()
    }

    private fun toggle(): Pair<Int, Int> {
        composed = 0
        ShadowTrace.reset()
        compose.onNodeWithTag("toggle", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
        return composed to layoutPasses()
    }

    @Test fun aSwitchOnAScreenWhichOnlyPaintsComposesAndMeasuresNothing() {
        show { Screen_ThemesMany() }
        val there = toggle()
        val back = toggle()
        println("KILN-40 ThemesMany (163 elements): to paper $there, back $back (scopes composed to layout passes)")
        assertEquals(0 to 0, there)
        assertEquals(0 to 0, back)
    }

    /** The mixed screen has what reads a colour in composition: a shadow, a field. The numbers are recorded. */
    @Test fun aSwitchOnTheMixedScreenMeasuresNothingItNeedNot() {
        show { Screen_Themes() }
        val there = toggle()
        val back = toggle()
        println("KILN-40 Themes (mixed): to light $there, back $back (scopes composed to layout passes)")
        assertEquals(0, there.second)
        assertEquals(0, back.second)
    }

    /** The counters themselves see a composition, and a layout of one element deep in the tree. */
    @Test fun theCountersCount() {
        var wide by mutableStateOf(false)
        show {
            Box(Modifier.requiredSize(100.dp)) { Box(Modifier.requiredSize(if (wide) 40.dp else 20.dp)) }
        }
        composed = 0
        ShadowTrace.reset()
        compose.runOnIdle { wide = true }
        settle()
        assertNotEquals(0, composed)
        assertNotEquals(0, layoutPasses())
    }
}
