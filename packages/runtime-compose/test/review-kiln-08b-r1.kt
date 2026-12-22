// Copy into src/test/kotlin/app/kiln/runtime/ReviewKiln08bR1.kt for a targeted Gradle run.
package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import app.kiln.logic.KilnQueryClient
import java.util.concurrent.ConcurrentLinkedQueue
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ReviewKiln08bR1 {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun refreshingDisposesRememberedContent() {
        val loading = mutableStateOf(false)
        var disposed = 0
        compose.setContent {
            kilnUiMount(kilnUiLoading(loading.value, fallback = { emptyList() }) {
                DisposableEffect(Unit) { onDispose { disposed++ } }
                kilnUiTextNodes("loaded")
            })
        }
        compose.runOnIdle { loading.value = true }
        compose.runOnIdle { assertEquals(1, disposed) }
    }

    @Test fun flushDrainsWritesFromEffectsBeforeReturning() {
        lateinit var start: (Any?) -> Unit
        val events = mutableListOf<String>()
        compose.setContent {
            val (a, setA) = kilnUi_createSignal(0)
            val (b, setB) = kilnUi_createSignal(0)
            start = setA
            kilnUi_createEffect(a) { value ->
                if (value == 1) {
                    setB(2)
                    kilnUi_flush()
                    events.add("nested:${b()}")
                }
            }
            kilnUi_createEffect(b) { events.add("b:$it") }
        }
        compose.runOnIdle {
            start(1)
            kilnUi_flush()
            events.add("returned")
            assertEquals(listOf("b:0", "nested:0", "b:2", "returned"), events)
        }
    }

    @Test fun conditionalOwnerCleanupIsLostAcrossRecomposition() {
        val mounted = mutableStateOf(true)
        val register = mutableStateOf(true)
        var cleanups = 0
        compose.setContent {
            if (mounted.value) {
                val owner = kilnUiOwner()
                val previousOwner = owner.enter()
                if (register.value) kilnUi_onCleanup { cleanups++ }
                owner.leave(previousOwner)
            }
        }
        compose.runOnIdle { register.value = false }
        compose.runOnIdle { mounted.value = false }
        compose.runOnIdle { assertEquals(0, cleanups) }
    }

    @Test fun changingQueryKeyAndUnmountingCancelRequests() {
        val client = KilnQueryClient()
        val mounted = mutableStateOf(true)
        val locale = mutableStateOf("ru")
        val events = ConcurrentLinkedQueue<String>()
        try {
            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    if (mounted.value) {
                        val lang = locale.value
                        kilnUi_useQuery<String>(listOf("review", lang), queryFn = {
                            events.add("start:$lang")
                            try {
                                awaitCancellation()
                            } finally {
                                events.add("cancel:$lang")
                            }
                        })
                    }
                }
            }
            compose.waitUntil(3000) { "start:ru" in events }
            compose.runOnUiThread {
                locale.value = "en"
                Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(100)
            try {
                compose.waitUntil(3000) { "cancel:ru" in events && "start:en" in events }
            } catch (failure: AssertionError) {
                throw AssertionError("Query events after locale change: $events", failure)
            }
            compose.runOnUiThread {
                mounted.value = false
                Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(100)
            compose.waitUntil(3000) { "cancel:en" in events }
        } finally {
            client.close()
        }
    }

    @Test fun effectCanMissPropChangeAtRecomposition() {
        val prop = mutableStateOf("ru")
        val calls = mutableListOf<String>()
        compose.setContent {
            val captured = prop.value
            kilnUi_createEffect({ captured }) { calls.add(it) }
        }
        compose.runOnIdle { prop.value = "en" }
        compose.runOnIdle { assertEquals(listOf("ru"), calls) }
    }
}
