package app.kiln.logic

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Test

/** KILN-98: without `retry` a query is loaded once, as on the web (query-retry.test.ts). */
class KilnQueryRetryTest {
    @Test
    fun aQueryWithoutRetryIsLoadedOnceObservedOrInvalidated() = runBlocking {
        KilnQueryClient().use { client ->
            var loads = 0
            val options = KilnQueryOptions<String>(listOf("retry"), retryDelay = 0.0, queryFn = { loads++; error("no") })
            val failed = CompletableDeferred<Unit>()
            // Stays observed, so that the invalidation loads it again.
            val observer = launch {
                client.observe(options).collect { if (it.status == "error") failed.complete(Unit) }
            }
            withTimeout(5_000) { failed.await() }
            assertEquals(1, loads)
            client.invalidateQueries(KilnQueryFilter(listOf("retry")))
            assertEquals(2, loads)
            observer.cancel()
        }
    }
}
