package app.kiln.runtime

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.test.junit4.createComposeRule
import java.util.concurrent.CancellationException
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** KILN-70: who gets the last value of a memo which throws, and who gets the error. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class KilnMemoErrorTest {
    @get:Rule val compose = createComposeRule()

    private var source by mutableStateOf(0)
    private var tick by mutableStateOf(0)
    private val failure = IllegalStateException("boom")

    private fun logged() = ShadowLog.getLogs().count { it.tag == "Kiln" && it.msg.startsWith("Error in createMemo") }

    private fun failed(read: () -> Unit): Throwable? = try {
        read()
        null
    } catch (error: Throwable) {
        error
    }

    @Test fun theMarkupKeepsTheLastValueAndEveryOtherReaderGetsTheError() {
        val memo = kilnModule_createMemo { if (source == 0) "v" else throw failure }
        // A memo of the memo: it gets the error, not the last value.
        val chain = kilnModule_createMemo { memo() + "!" }
        val markup = mutableListOf<String>()
        val drawn = mutableListOf<String>()
        compose.setContent {
            chain()
            markup.add("${memo()} $tick")
            markup.add("${memo()} untracked ${kilnUi_untrack { memo() }}")
            Box(Modifier.layout { measurable, constraints -> drawn.add("${memo()} $tick"); val placed = measurable.measure(constraints); layout(10, 10) { placed.place(0, 0) } })
        }
        compose.waitForIdle()
        source = 1
        compose.waitForIdle()
        repeat(3) { tick++; compose.waitForIdle() }
        assertEquals("v 3", markup[markup.size - 2])
        assertEquals("v untracked v", markup.last())
        assertEquals("v 3", drawn.last())
        // Many readers and recompositions, one report of each memo which failed.
        assertEquals(2, logged())
        // A handler, and a thread of its own, read the memo as the logic of the web does.
        compose.runOnUiThread { assertSame(failure, failed { memo() }) }
        compose.runOnUiThread { assertSame(failure, failed { chain() }) }
        // `untrack` in a handler is not the markup.
        compose.runOnUiThread { assertSame(failure, failed { kilnUi_untrack { memo() } }) }
        var background: Throwable? = null
        thread { background = failed { memo() } }.join()
        assertSame(failure, background)
        source = 0
        compose.waitForIdle()
        compose.runOnUiThread { assertEquals("v", memo()) }
    }

    @Test fun theErrorGoesToTheBoundaryOfTheComponentWhichMadeTheMemo() {
        val outer = KilnErrorBoundaryState()
        val reader = KilnErrorBoundaryState()
        compose.setContent {
            CompositionLocalProvider(LocalKilnErrorBoundary provides outer) {
                val memo = kilnUi_createMemo { if (source == 0) "v" else throw failure }
                val chain = kilnUi_createMemo { memo() + "!" }
                CompositionLocalProvider(LocalKilnErrorBoundary provides reader) { chain() }
            }
        }
        compose.waitForIdle()
        source = 1
        compose.waitForIdle()
        assertEquals("boom", outer.caughtError)
        assertEquals(null, reader.caughtError)
    }

    @Test fun aCancellationIsNotAnErrorOfTheMemo() {
        val cancelled = CancellationException("stop")
        val memo = kilnModule_createMemo<String> { throw cancelled }
        compose.setContent {}
        compose.runOnUiThread { assertSame(cancelled, failed { memo() }) }
        // Not kept as a failure either: nothing takes it for «no value yet».
        compose.runOnUiThread { assertSame(cancelled, failed { kilnUiMemosReady(memo) }) }
        assertEquals(0, logged())
    }
}
