package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.AbstractApplier
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Composition
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.ExperimentalComposeRuntimeApi
import androidx.compose.runtime.RecomposeScope
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.currentComposer
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.tooling.CompositionObserver
import androidx.compose.runtime.tooling.ObservableComposition
import androidx.compose.runtime.tooling.setObserver
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import kotlin.coroutines.EmptyCoroutineContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalComposeRuntimeApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class KilnBoundariesTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private class NoNodes : AbstractApplier<Unit>(Unit) {
        override fun insertTopDown(index: Int, instance: Unit) = Unit
        override fun insertBottomUp(index: Int, instance: Unit) = Unit
        override fun remove(index: Int, count: Int) = Unit
        override fun move(from: Int, to: Int, count: Int) = Unit
        override fun onClear() = Unit
    }

    private fun composeOnce(content: @Composable () -> Unit) {
        val composition = Composition(NoNodes(), Recomposer(EmptyCoroutineContext))
        try {
            composition.setContent(content)
        } finally {
            runCatching { composition.dispose() }
        }
    }

    @Test fun failedCompositionLeavesNoBoundaryForTheNextOne() {
        compose.runOnUiThread {
            assertThrows(IllegalStateException::class.java) {
                composeOnce {
                    KilnErrored(fallback = { _, _ -> }) { error("composition-boom") }
                }
            }
            val thrown = assertThrows(IllegalStateException::class.java) {
                composeOnce {
                    kilnUi_createEffect({ 1 }) { throw IllegalStateException("outside-boom") }
                }
            }
            assertEquals("outside-boom", thrown.message)
        }
    }

    @Test fun effectErrorReachesTheNearestBoundary() {
        val inner = mutableStateOf(false)
        val outer = mutableStateOf(false)
        compose.setContent {
            KilnScreenHost {
                KilnErrored(fallback = { message, _ -> BasicText("outer:$message") }) {
                    KilnErrored(fallback = { message, _ -> BasicText("inner:$message") }) {
                        val fail = inner.value
                        kilnUi_createEffect({ fail }) { if (it) throw IllegalStateException("deep") }
                        BasicText("inner-body")
                    }
                    val fail = outer.value
                    kilnUi_createEffect({ fail }) { if (it) throw IllegalStateException("shallow") }
                    BasicText("outer-body")
                }
            }
        }
        compose.runOnIdle { inner.value = true }
        compose.onNodeWithText("inner:deep").assertExists()
        compose.onNodeWithText("outer-body").assertExists()
        compose.runOnIdle { outer.value = true }
        compose.onNodeWithText("outer:shallow").assertExists()
    }

    @Test fun errorPropShowsAgainAfterItWasClearedAndRaisedOnceMore() {
        val error = mutableStateOf<String?>("boom")
        lateinit var reset: () -> Unit
        compose.setContent {
            KilnErrored(error = error.value, fallback = { message, again -> reset = again; BasicText("caught:$message") }) {
                BasicText("body")
            }
        }
        compose.runOnIdle { reset() }
        compose.onNodeWithText("body").assertExists()
        compose.runOnIdle { error.value = null }
        compose.waitForIdle()
        compose.runOnIdle { error.value = "boom" }
        compose.onNodeWithText("caught:boom").assertExists()
    }

    /** A write to state read by the same composition shows up as a second composition pass. */
    private fun passes(change: () -> Unit, content: @Composable () -> Unit): Int {
        var count = 0
        val observer = object : CompositionObserver {
            override fun onBeginComposition(composition: ObservableComposition) { count++ }
            override fun onEndComposition(composition: ObservableComposition) = Unit
            override fun onScopeEnter(scope: RecomposeScope) = Unit
            override fun onScopeExit(scope: RecomposeScope) = Unit
            override fun onReadInScope(scope: RecomposeScope, value: Any) = Unit
            override fun onScopeInvalidated(scope: RecomposeScope, value: Any?) = Unit
            override fun onScopeDisposed(scope: RecomposeScope) = Unit
        }
        compose.setContent {
            val composition = currentComposer.composition
            DisposableEffect(composition) {
                val handle = composition.setObserver(observer)
                onDispose { handle?.dispose() }
            }
            content()
        }
        compose.waitForIdle()
        count = 0
        compose.runOnIdle(change)
        compose.waitForIdle()
        return count
    }

    @Test fun loadingFinishesInOneCompositionPass() {
        val loading = mutableStateOf(true)
        assertEquals(1, passes({ loading.value = false }) {
            KilnLoading(loading.value, fallback = { BasicText("wait") }) { BasicText("done") }
        })
        compose.onNodeWithText("done").assertExists()
    }

    @Test fun hidingWithAnExitTakesOneCompositionPassBeforeTheDelay() {
        val visible = mutableStateOf(true)
        compose.mainClock.autoAdvance = false
        var count = 0
        val observer = object : CompositionObserver {
            override fun onBeginComposition(composition: ObservableComposition) { count++ }
            override fun onEndComposition(composition: ObservableComposition) = Unit
            override fun onScopeEnter(scope: RecomposeScope) = Unit
            override fun onScopeExit(scope: RecomposeScope) = Unit
            override fun onReadInScope(scope: RecomposeScope, value: Any) = Unit
            override fun onScopeInvalidated(scope: RecomposeScope, value: Any?) = Unit
            override fun onScopeDisposed(scope: RecomposeScope) = Unit
        }
        compose.setContent {
            val composition = currentComposer.composition
            DisposableEffect(composition) {
                val handle = composition.setObserver(observer)
                onDispose { handle?.dispose() }
            }
            KilnShowPresence(visible.value, exitDurationMs = 200L, fallback = { BasicText("gone") }) { BasicText("here") }
        }
        compose.mainClock.advanceTimeBy(64)
        count = 0
        compose.runOnUiThread {
            visible.value = false
            Snapshot.sendApplyNotifications()
        }
        compose.mainClock.advanceTimeBy(64)
        compose.onNodeWithText("here").assertExists()
        assertEquals(1, count)
        compose.mainClock.advanceTimeBy(400)
        compose.onNodeWithText("gone").assertExists()
        compose.onNodeWithText("here").assertDoesNotExist()
    }
}
