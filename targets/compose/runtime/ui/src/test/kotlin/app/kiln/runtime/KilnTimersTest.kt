package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import app.kiln.logic.kilnResetTimerDispatcher
import app.kiln.logic.kilnSetTimerDispatcher
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Delay
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Timers run on a manual dispatcher whose `Delay` implementation queues resumes against an
 * explicit virtual clock, so `tick` drives them deterministically and the compose rule's own
 * frame clock cannot interfere. The dispatcher is reset after each test.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class KilnTimersTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    /** Launches queue as tasks; `delay` resumes queue against `now`; `tick` drains both. */
    @OptIn(kotlinx.coroutines.InternalCoroutinesApi::class)
    internal class ManualTimerDispatcher : CoroutineDispatcher(), Delay {
        private val tasks = mutableListOf<Runnable>()
        private val delays = mutableListOf<Pair<Long, Runnable>>()
        var now = 0L

        override fun dispatch(context: CoroutineContext, block: Runnable) {
            tasks.add(block)
        }

        @Suppress("DEPRECATION")
        override fun scheduleResumeAfterDelay(timeMillis: Long, continuation: CancellableContinuation<Unit>) {
            val runnable = Runnable { continuation.resume(Unit, null) }
            delays.add(now + timeMillis to runnable)
            continuation.invokeOnCancellation { delays.removeAll { it.second === runnable } }
        }

        fun tick(ms: Long) {
            drainTasks()
            now += ms
            drainTasksAndDelays()
        }

        private fun drainTasks() {
            while (tasks.isNotEmpty()) tasks.removeAt(0).run()
        }

        private fun drainTasksAndDelays() {
            while (true) {
                if (tasks.isNotEmpty()) { tasks.removeAt(0).run(); continue }
                val due = delays.filter { it.first <= now }.sortedBy { it.first }
                if (due.isEmpty()) return
                for (entry in due) { delays.remove(entry); entry.second.run() }
            }
        }
    }

    private fun withManualTimers(block: (ManualTimerDispatcher) -> Unit) {
        val dispatcher = ManualTimerDispatcher()
        kilnSetTimerDispatcher(dispatcher)
        try {
            block(dispatcher)
        } finally {
            kilnResetTimerDispatcher()
        }
    }

    @Test fun timerFiresAt700NotAt699() {
        withManualTimers { clock ->
            var fired = false
            compose.setContent {
                val timers = rememberKilnTimers()
                timers.setTimeout({ fired = true }, 700.0)
                BasicText("body")
            }
            compose.waitForIdle()
            clock.tick(699)
            assertFalse(fired)
            clock.tick(1)
            assertTrue(fired)
        }
    }

    @Test fun timerAtZeroFiresOnTickNotSynchronously() {
        withManualTimers { clock ->
            var fired = false
            compose.setContent {
                val timers = rememberKilnTimers()
                timers.setTimeout({ fired = true }, 0.0)
                BasicText("body")
            }
            compose.waitForIdle()
            assertFalse("callback must not run synchronously at ms=0", fired)
            clock.tick(0)
            assertTrue(fired)
        }
    }

    @Test fun effectRestartCleanupCancelsPreviousTimer() {
        withManualTimers { clock ->
            val dep = mutableStateOf(0)
            var firstFired = false
            var secondFired = false
            compose.setContent {
                val timers = rememberKilnTimers()
                val d = dep.value
                kilnUi_createEffect({ d }) { v ->
                    val t = if (v == 0) timers.setTimeout({ firstFired = true }, 100.0)
                    else timers.setTimeout({ secondFired = true }, 100.0)
                    val cleanup = { timers.clear(t) }
                    cleanup
                }
                BasicText("body")
            }
            compose.waitForIdle()
            compose.runOnIdle { dep.value = 1 }
            compose.waitForIdle()
            clock.tick(100)
            assertFalse(firstFired)
            assertTrue(secondFired)
        }
    }

    @Test fun unmountClearsInterval() {
        withManualTimers { clock ->
            var count = 0
            val mounted = mutableStateOf(true)
            compose.setContent {
                if (mounted.value) {
                    val timers = rememberKilnTimers()
                    timers.setInterval({ count++ }, 50.0)
                    BasicText("body")
                } else {
                    BasicText("gone")
                }
            }
            compose.waitForIdle()
            clock.tick(50)
            assertEquals(1, count)
            clock.tick(50)
            assertEquals(2, count)
            compose.runOnIdle { mounted.value = false }
            compose.waitForIdle()
            clock.tick(100)
            assertEquals(2, count)
        }
    }

    @Test fun clearIntervalFromOwnCallbackStops() {
        withManualTimers { clock ->
            var count = 0
            lateinit var clear: () -> Unit
            compose.setContent {
                val timers = rememberKilnTimers()
                val id = timers.setInterval({
                    count++
                    if (count >= 1) clear()
                }, 50.0)
                clear = { timers.clear(id) }
                BasicText("body")
            }
            compose.waitForIdle()
            clock.tick(50)
            assertEquals(1, count)
            clock.tick(150)
            assertEquals(1, count)
        }
    }

    /**
     * KILN-15-R1 P2-5: владение таймерами в `For`. Каждый элемент получает свой
     * `rememberKilnTimers`; удаление элемента снимает только его таймер, соседний продолжает
     * работать. Без этого теста размонтирование `For` проверялось лишь регэкспом эмиссии.
     */
    @Test fun forItemRemovalClearsItsTimerOnly() {
        withManualTimers { clock ->
            val items = mutableStateOf(listOf("a", "b"))
            var firedA = false
            var firedB = false
            compose.setContent {
                KilnFor(items.value, { item, _ -> item }) { getItem, _ ->
                    val timers = rememberKilnTimers()
                    val item = getItem()
                    timers.setTimeout({ if (item == "a") firedA = true else firedB = true }, 100.0)
                    BasicText(item)
                }
            }
            compose.waitForIdle()
            compose.runOnIdle { items.value = listOf("b") }
            compose.waitForIdle()
            clock.tick(100)
            assertFalse("таймер удалённого элемента не должен срабатывать", firedA)
            assertTrue("таймер оставшегося элемента должен срабатывать", firedB)
        }
    }

    @Test fun timerCallbackErrorReachesBoundaryAndOtherTimersKeepRunning() {
        withManualTimers { clock ->
            val boundary = KilnErrorBoundaryState()
            var otherFired = false
            compose.setContent {
                CompositionLocalProvider(LocalKilnErrorBoundary provides boundary) {
                    val timers = rememberKilnTimers()
                    timers.setTimeout({ throw IllegalStateException("timer-boom") }, 50.0)
                    timers.setTimeout({ otherFired = true }, 100.0)
                    BasicText("body")
                }
            }
            compose.waitForIdle()
            clock.tick(100)
            compose.waitForIdle()
            assertEquals("timer-boom", boundary.caughtError)
            assertTrue(otherFired)
            compose.onNodeWithText("body").assertExists()
        }
    }
}