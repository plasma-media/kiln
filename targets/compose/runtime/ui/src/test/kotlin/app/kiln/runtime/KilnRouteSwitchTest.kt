package app.kiln.runtime

import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-54: a change of route replaces the page at once, as the web does. Navigation 3 animates it for
 * 700 ms by default and keeps the leaving page composed, with its effects running.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnRouteSwitchTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val routes = listOf(
        RouteSpec("/", null, emptyList(), emptyMap(), true),
        RouteSpec("/a", "/", emptyList(), emptyMap(), true),
        RouteSpec("/b", "/", emptyList(), emptyMap(), true),
    )
    private val router = KilnRouter(routes, Destination("/"))
    private val shown = mutableListOf<String>()
    private val disposed = mutableListOf<String>()
    private val seen = mutableListOf<String>()
    private var tick by mutableStateOf(0)

    private fun show() {
        compose.setContent {
            KilnNavDisplay(router) { entry ->
                val path = entry.destination.to
                DisposableEffect(path) {
                    shown += path
                    onDispose {
                        shown -= path
                        disposed += path
                    }
                }
                LaunchedEffect(path) { snapshotFlow { tick }.collect { seen += "$path:$it" } }
                BasicText(path)
            }
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
    }

    private fun frame() {
        compose.runOnUiThread { Snapshot.sendApplyNotifications() }
        compose.mainClock.advanceTimeByFrame()
    }

    /** One frame after [change] only the page of [to] is left, and the page of [from] is gone for good. */
    private fun switches(from: String, to: String, change: () -> Unit) {
        disposed.clear()
        compose.runOnUiThread { change() }
        frame()
        assertEquals("pages after $from to $to", listOf(to), shown.toList())
        assertEquals("disposed", listOf(from), disposed.toList())
        compose.runOnUiThread { tick++ }
        repeat(3) { frame() }
        assertEquals("effects after $from to $to", listOf("$to:$tick"), seen.filter { it.endsWith(":$tick") })
        compose.mainClock.advanceTimeBy(1000)
        assertEquals("pages later", listOf(to), shown.toList())
        assertEquals("disposed once", listOf(from), disposed.toList())
    }

    @Test fun navigateReplacesThePageAtOnce() {
        show()
        switches("/", "/a") { router.navigate(Destination("/a")) }
    }

    @Test fun replaceReplacesThePageAtOnce() {
        show()
        switches("/", "/b") { router.navigate(Destination("/b"), replace = true) }
    }

    @Test fun backReplacesThePageAtOnce() {
        show()
        switches("/", "/a") { router.navigate(Destination("/a")) }
        switches("/a", "/") { router.back() }
    }

    @Test fun savedStateAndBackHandlerOfAPageSurviveTheSwitch() {
        var count by mutableStateOf(0)
        var handled = 0
        var asks = true
        var add: () -> Unit = {}
        compose.setContent {
            KilnNavDisplay(router) { entry ->
                if (entry.destination.to == "/") {
                    var saved by rememberSaveable { mutableStateOf(0) }
                    add = { saved++ }
                    SideEffect { count = saved }
                } else {
                    useBackHandler(router, entry) {
                        handled++
                        asks.also { asks = false }
                    }
                }
                BasicText(entry.destination.to)
            }
        }
        compose.waitForIdle()
        compose.runOnUiThread { add() }
        compose.waitForIdle()
        compose.runOnUiThread { router.navigate(Destination("/a")) }
        compose.waitForIdle()
        compose.runOnUiThread { count = -1 }
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertEquals("/a", router.current.destination.to)
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertEquals("/", router.current.destination.to)
        assertEquals(2, handled)
        assertEquals("saved state of the first page", 1, count)
    }

    @Test fun backAtTheRootGoesOnToTheSystem() {
        var system = 0
        compose.activity.onBackPressedDispatcher.addCallback(object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { system++ }
        })
        show()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        assertEquals(1, system)
    }

    @Test fun backGestureDoesNotAnimateThePages() {
        show()
        switches("/", "/a") { router.navigate(Destination("/a")) }
        val dispatcher = compose.activity.onBackPressedDispatcher
        disposed.clear()
        compose.runOnUiThread {
            dispatcher.dispatchOnBackStarted(BackEventCompat(0f, 100f, 0f, BackEventCompat.EDGE_LEFT))
            dispatcher.dispatchOnBackProgressed(BackEventCompat(200f, 100f, 0.5f, BackEventCompat.EDGE_LEFT))
        }
        repeat(3) { frame() }
        assertEquals("pages during the gesture", listOf("/a"), shown.toList())
        switches("/a", "/") { dispatcher.onBackPressed() }
    }
}
