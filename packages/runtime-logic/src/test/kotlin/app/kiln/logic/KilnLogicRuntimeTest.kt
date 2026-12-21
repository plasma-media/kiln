package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class KilnLogicRuntimeTest {
    @Test
    fun numberFormattingMatchesEcmaScript() {
        assertEquals("0", kilnFormatNumber(0.0))
        assertEquals("0", kilnFormatNumber(-0.0))
        assertEquals("1", kilnFormatNumber(1.0))
        assertEquals("-42", kilnFormatNumber(-42.0))
        assertEquals("0.30000000000000004", kilnFormatNumber(0.1 + 0.2))
        assertEquals("NaN", kilnFormatNumber(Double.NaN))
        assertEquals("Infinity", kilnFormatNumber(Double.POSITIVE_INFINITY))
        assertEquals("-Infinity", kilnFormatNumber(Double.NEGATIVE_INFINITY))
        assertEquals("100000000000000000000", kilnFormatNumber(1e20))
        assertEquals("1e+21", kilnFormatNumber(1e21))
        assertEquals("0.000001", kilnFormatNumber(1e-6))
        assertEquals("1e-7", kilnFormatNumber(1e-7))
    }

    @Test
    fun intOverflowChecksMatchJs() {
        assertEquals(30, kilnIntAdd(kilnInt(10.0), kilnInt(20.0)))
        assertEquals(-3, kilnIntDiv(kilnInt(-7.0), kilnInt(2.0)))
        try {
            kilnIntAdd(kilnInt(2147483647.0), kilnInt(1.0))
            fail("Expected overflow")
        } catch (e: KilnThrownException) {
            assertTrue(kilnErrorMessage(e.value).startsWith("IntOverflow"))
        }
        try {
            kilnIntDiv(kilnInt(1.0), kilnInt(0.0))
            fail("Expected divide by zero")
        } catch (e: KilnThrownException) {
            assertEquals("IntDivideByZero", kilnErrorMessage(e.value))
        }
    }

    @Test
    fun bidirectionalAbortCancelsCoroutineAndScopeCancellationAbortsSignal() = runBlocking {
        // Direction 1: AbortController.abort() cancels coroutine
        val ac = KilnAbortController()
        var finallyRan = false
        val job1 = launch {
            try {
                kilnDelay(10_000.0, ac.signal)
                fail("Should have cancelled")
            } finally {
                finallyRan = true
            }
        }
        kilnDelay(20.0)
        ac.abort("user")
        job1.join()
        assertTrue(job1.isCancelled)
        assertTrue(finallyRan)

        // Direction 2: Cancelling coroutine scope triggers AbortSignal.aborted
        var capturedSignal: KilnAbortSignal? = null
        val job2 = launch {
            kilnWithScopeAbort { signal ->
                capturedSignal = signal
                assertFalse(signal.aborted)
                kilnDelay(10_000.0, signal)
            }
        }
        kilnDelay(20.0)
        job2.cancel(CancellationException("scope-stop"))
        job2.join()
        assertTrue(capturedSignal?.aborted == true)
    }

    @Test
    fun clockCanBeInjected() {
        kilnSetClock(object : KilnClock {
            override fun now(): Double = 1700000000000.0
            override fun monotonicNow(): Double = 42.5
        })
        try {
            assertEquals(1700000000000.0, kilnNow(), 0.0)
            assertEquals(42.5, kilnMonotonicNow(), 0.0)
        } finally {
            kilnResetClock()
        }
    }
}
