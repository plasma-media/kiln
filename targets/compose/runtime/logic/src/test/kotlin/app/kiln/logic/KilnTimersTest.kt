package app.kiln.logic

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class KilnTimersTest {
    /**
     * P1-1: `setInterval(cb, 0)` на однопоточном диспетчере не должен голодать поток —
     * каждая итерация обязана приостанавливаться (минимальный период 4 мс), иначе посторонняя
     * задача в тот же поток не выполнится. На текущем коде (нет приостановки при 0) цикл
     * блокирует поток навсегда, `otherRan` не completes → таймаут → провал.
     */
    @Test
    fun zeroIntervalDoesNotStarveDispatcher() {
        runBlocking {
            val executor = Executors.newSingleThreadExecutor()
            val dispatcher = executor.asCoroutineDispatcher()
            kilnSetTimerDispatcher(dispatcher)
            val scope = CoroutineScope(SupervisorJob() + dispatcher)
            val timers = KilnTimers(scope)
            val count = AtomicInteger(0)
            try {
                val id = timers.setInterval({ count.incrementAndGet() }, 0.0)
                val otherRan = CompletableDeferred<Boolean>()
                scope.launch(dispatcher) { otherRan.complete(true) }
                val otherFinished = withTimeoutOrNull<Boolean>(3000) { otherRan.await() }
                assertTrue("нулевой интервал не должен голодать диспетчер", otherFinished == true)
                delay(50)
                assertTrue("интервал хотя бы раз сработал", count.get() >= 1)
                timers.clear(id)
            } finally {
                kilnResetTimerDispatcher()
                scope.cancel()
                executor.shutdownNow()
            }
        }
    }

    /**
     * P1-3: правило задержки общее — не конечное число (NaN, ±Infinity), отрицательное или
     * больше 2147483647 → 0; дробная часть отбрасывается. На текущем коде Infinity и >2^31-1
     * не нормализуются (Infinity → Long.MAX_VALUE) → провал.
     */
    @Test
    fun kilnTimerMillisNormalizesDelays() {
        assertEquals(0L, kilnTimerMillis(Double.NaN))
        assertEquals(0L, kilnTimerMillis(Double.POSITIVE_INFINITY))
        assertEquals(0L, kilnTimerMillis(Double.NEGATIVE_INFINITY))
        assertEquals(0L, kilnTimerMillis(-5.0))
        assertEquals(0L, kilnTimerMillis(2147483648.0))
        assertEquals(5L, kilnTimerMillis(5.7))
        assertEquals(2147483647L, kilnTimerMillis(2147483647.0))
        assertEquals(0L, kilnTimerMillis(0.0))
        assertEquals(700L, kilnTimerMillis(700.0))
    }

    /**
     * P2-1: сработавший `setTimeout` удаляется из реестра до вызова колбэка, поэтому после
     * 1000 отработавших таймеров реестр пуст. На текущем коде записи остаются навсегда → провал.
     */
    @Test
    fun firedTimeoutsLeaveRegistryEmpty() {
        runBlocking {
            val scope = CoroutineScope(SupervisorJob())
            val timers = KilnTimers(scope)
            try {
                repeat(1000) { timers.setTimeout({}, 1.0) }
                delay(500)
                assertEquals("сработавшие таймеры должны удаляться из реестра", 0, timers.pendingTimers)
            } finally {
                scope.cancel()
            }
        }
    }

    /**
     * P2-2: id уникальны на весь процесс (общий счётчик), поэтому `clear(id)` чужого
     * экземпляра ничего не снимает. На текущем коде у каждого экземпляра свой счётчик
     * (оба начинают с 1), и `b.clear(idA)` снимает таймер b с совпадающим id → провал.
     */
    @Test
    fun clearForeignIdDoesNotTouchOtherInstance() {
        runBlocking {
            val scope = CoroutineScope(SupervisorJob())
            try {
                val a = KilnTimers(scope)
                val b = KilnTimers(scope)
                var aFired = false
                var bFired = false
                val idA = a.setTimeout({ aFired = true }, 10.0)
                b.setTimeout({ bFired = true }, 10.0)
                b.clear(idA)
                delay(60)
                assertTrue("таймер первого экземпляра не должен сниматься чужим clear", aFired)
                assertTrue("чужой clear не должен снимать таймер второго экземпляра", bFired)
            } finally {
                scope.cancel()
            }
        }
    }

    /**
     * Интервал, снятый из своего колбэка, больше не вызывается (нулевой период тоже).
     */
    @Test
    fun zeroIntervalSelfClearStops() {
        runBlocking {
            val executor = Executors.newSingleThreadExecutor()
            val dispatcher = executor.asCoroutineDispatcher()
            kilnSetTimerDispatcher(dispatcher)
            val scope = CoroutineScope(SupervisorJob() + dispatcher)
            val timers = KilnTimers(scope)
            val count = AtomicInteger(0)
            val idHolder = AtomicLong(-1)
            try {
                val id = timers.setInterval({
                    val n = count.incrementAndGet()
                    if (n >= 2) timers.clear(idHolder.get().toDouble())
                }, 0.0)
                idHolder.set(id.toLong())
                val reached = withTimeoutOrNull<Boolean>(3000) {
                    while (count.get() < 2) { delay(10) }
                    true
                }
                assertTrue("интервал должен сработать и самоотмениться", reached == true)
                val afterClear = count.get()
                delay(100)
                assertEquals("самоотменённый интервал больше не вызывается", afterClear.toLong(), count.get().toLong())
            } finally {
                kilnResetTimerDispatcher()
                scope.cancel()
                executor.shutdownNow()
            }
        }
    }
}