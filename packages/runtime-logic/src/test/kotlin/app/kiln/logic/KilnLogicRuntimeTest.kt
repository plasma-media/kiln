package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.ByteBuffer
import java.nio.ByteOrder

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
        assertEquals("5e-324", kilnFormatNumber(Double.MIN_VALUE))
        assertEquals("-5e-324", kilnFormatNumber(-Double.MIN_VALUE))
        assertEquals("1e-323", kilnFormatNumber(Double.fromBits(2L)))
        assertEquals("1.5e-323", kilnFormatNumber(Double.fromBits(3L)))
        assertEquals("2.225073858507201e-308", kilnFormatNumber(Double.fromBits(0x000F_FFFF_FFFF_FFFFL)))
        assertEquals("2.2250738585072014e-308", kilnFormatNumber(Double.fromBits(0x0010_0000_0000_0000L)))
        assertEquals("1.7976931348623157e+308", kilnFormatNumber(Double.MAX_VALUE))
        assertEquals("-1.7976931348623157e+308", kilnFormatNumber(-Double.MAX_VALUE))
        assertEquals("1e+23", kilnFormatNumber(1e23))
        assertEquals("9007199254740991", kilnFormatNumber(9007199254740991.0))
        assertEquals("999999999999999900000", kilnFormatNumber(9.999999999999999e20))
        assertEquals("9.999999999999997e-7", kilnFormatNumber(Math.nextDown(1e-6)))
    }

    @Test
    fun multiplyHighMatchesJvmImplementation() {
        val edge = longArrayOf(
            0L, 1L, -1L, 2L, -2L,
            Int.MAX_VALUE.toLong(), Int.MIN_VALUE.toLong(),
            0xFFFF_FFFFL, -0xFFFF_FFFFL,
            Long.MAX_VALUE, Long.MIN_VALUE,
            0x7FFF_FFFF_FFFF_FFFFL, 0x4000_0000_0000_0000L,
        )
        for (x in edge) {
            for (y in edge) {
                assertEquals(
                    "multiplyHigh($x, $y)",
                    Math.multiplyHigh(x, y),
                    DoubleFormatter.multiplyHigh(x, y),
                )
            }
        }
        var state = 0x1234_5678_9ABC_DEF0L
        fun nextLong(): Long {
            state += -0x61c8864680b583ebL
            var z = state
            z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L
            z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L
            return z xor (z ushr 31)
        }
        repeat(10_000) {
            val x = nextLong()
            val y = nextLong()
            assertEquals(Math.multiplyHigh(x, y), DoubleFormatter.multiplyHigh(x, y))
        }
    }

    @Test
    fun numberFormattingParityWithNode() {
        val totalCount = System.getProperty("kiln.number.parity.count")?.toIntOrNull() ?: 2_000
        val bitsList = ArrayList<Long>(totalCount)

        // 1. Special values
        val specials = longArrayOf(
            0x0000_0000_0000_0000L, // +0.0
            Long.MIN_VALUE,         // -0.0
            0x7FF0_0000_0000_0000L, // +Infinity
            -0x0010_0000_0000_0000L, // -Infinity
            0x7FF8_0000_0000_0000L, // canonical NaN
            0x7FF8_0000_0000_0001L, // payload NaN
            -0x0008_0000_0000_0001L, // negative NaN
        )
        for (b in specials) bitsList.add(b)

        // 2. Subnormals (tiny and upper subnormal boundary, +/-)
        val subnormalSpan = if (totalCount >= 50_000) 500 else 32
        for (t in 1L..subnormalSpan.toLong()) {
            bitsList.add(t)
            bitsList.add(t or Long.MIN_VALUE)
        }
        val maxSub = 0x000F_FFFF_FFFF_FFFFL
        for (d in 0L until subnormalSpan.toLong()) {
            val b = maxSub - d
            bitsList.add(b)
            bitsList.add(b or Long.MIN_VALUE)
        }

        // 3. Boundaries around powers of 10 (including e in -6..20 transitions and extremes)
        val expStep = if (totalCount >= 50_000) 1 else 7
        val ulpRadius = if (totalCount >= 50_000) 2L else 1L
        var exp = -323
        while (exp <= 308) {
            val base = "1e$exp".toDouble()
            val baseBits = java.lang.Double.doubleToRawLongBits(base)
            for (delta in -ulpRadius..ulpRadius) {
                val cand = baseBits + delta
                if (cand >= 0L && (cand ushr 52) < 0x7FFL) {
                    bitsList.add(cand)
                    bitsList.add(cand or Long.MIN_VALUE)
                }
            }
            exp += if (exp in -9..23) 1 else expStep
        }

        // 4. Powers of 2 boundaries (normal/subnormal and irregular spacing)
        if (totalCount >= 50_000) {
            for (biased in 1L..0x7FEL) {
                val p2 = biased shl 52
                bitsList.add(p2)
                bitsList.add(p2 - 1L)
                bitsList.add(p2 + 1L)
                bitsList.add(p2 or Long.MIN_VALUE)
            }
        }

        // 5. Deterministic SplitMix64 pseudo-random IEEE-754 bit patterns (fixed seed)
        var state = 0x5EED_06C_2026L
        fun nextLong(): Long {
            state += -0x61c8864680b583ebL
            var z = state
            z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L
            z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L
            return z xor (z ushr 31)
        }
        while (bitsList.size < totalCount) {
            bitsList.add(nextLong())
        }
        val count = bitsList.size

        // Serialize IEEE-754 doubles (little-endian) to Node and compare line-by-line
        val payload = ByteBuffer.allocate(count * 8).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until count) {
            payload.putLong(bitsList[i])
        }
        val nodeScript = """
            const chunks = [];
            process.stdin.on('data', c => chunks.push(c));
            process.stdin.on('end', () => {
              const buf = Buffer.concat(chunks);
              const n = buf.length >> 3;
              const out = new Array(n);
              for (let i = 0; i < n; i++) {
                out[i] = String(buf.readDoubleLE(i * 8));
              }
              process.stdout.write(out.join('\n') + '\n');
            });
        """.trimIndent()
        val proc = ProcessBuilder("node", "-e", nodeScript).start()
        val writerThread = Thread {
            proc.outputStream.use { os ->
                os.write(payload.array())
            }
        }
        writerThread.start()

        val reader = BufferedReader(InputStreamReader(proc.inputStream, Charsets.UTF_8))
        var checked = 0
        var mismatches = 0
        var firstMismatch: String? = null
        for (i in 0 until count) {
            val expected = reader.readLine()
                ?: fail("Node output ended prematurely at index $i / $count")
            val bits = bitsList[i]
            val actual = kilnFormatNumber(Double.fromBits(bits))
            if (actual != expected) {
                mismatches++
                if (firstMismatch == null) {
                    firstMismatch = "index=$i bits=0x${bits.toULong().toString(16)} expected=$expected actual=$actual"
                }
            }
            checked++
        }
        writerThread.join()
        val exitCode = proc.waitFor()
        assertEquals("Node process failed", 0, exitCode)
        assertEquals("Checked count", count, checked)
        println("DoubleFormatter Node parity: checked=$checked mismatches=$mismatches")
        assertEquals("First mismatch: $firstMismatch", 0, mismatches)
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
