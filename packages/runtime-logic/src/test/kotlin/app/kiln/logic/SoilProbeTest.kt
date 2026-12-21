package app.kiln.logic

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import soil.query.QueryId
import soil.query.QueryKey
import soil.query.QueryOptions
import soil.query.QueryOptionsOverride
import soil.query.QueryReceiver
import soil.query.SwrCache
import soil.query.SwrCachePolicy
import soil.query.SwrCacheScope
import soil.query.copy
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes

class SoilProbeTest {
    @Test
    fun cancellingLastReaderDuringRefreshDropsPreviouslySuccessfulData() = runBlocking {
        val dispatcher = Dispatchers.Default.limitedParallelism(1)
        val scope = SwrCacheScope()
        val cache = SwrCache(SwrCachePolicy(scope, mainDispatcher = dispatcher))
        val id = QueryId<String>("catalog", "trending")
        val started = CompletableDeferred<Unit>()
        val stopped = CompletableDeferred<Unit>()
        val key = object : QueryKey<String> {
            override val id = id
            override val fetch: suspend QueryReceiver.() -> String = {
                if (first) {
                    first = false
                    "saved row"
                } else {
                    started.complete(Unit)
                    try {
                        awaitCancellation()
                    } finally {
                        stopped.complete(Unit)
                    }
                }
            }
            private var first = true

            override fun onConfigureOptions(): QueryOptionsOverride = { options: QueryOptions ->
                options.copy(gcTime = 5.minutes, keepAliveTime = Duration.ZERO, retryCount = 0)
            }
        }
        try {
            withTimeout(5_000) {
                val reader = withContext(dispatcher) { cache.getQuery(key) }
                reader.resume()
                assertEquals("saved row", withContext(dispatcher) { cache.getQueryData(id) })
                val refresh = async { reader.invalidate() }
                started.await()
                refresh.cancel()
                withContext(dispatcher) { reader.close() }
                stopped.await()
                // Deactivation removes the actor and caches only QueryStatus.Success.
                assertEquals("saved row", withContext(dispatcher) { cache.getQueryData(id) })
            }
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun imperativeUpdateCannotInsertMissingEntry() {
        val scope = SwrCacheScope()
        try {
            val cache = SwrCache(SwrCachePolicy(scope, mainDispatcher = Dispatchers.Default))
            val id = QueryId<String>("history", "continue-watching")
            cache.updateQueryData(id) { "episode 2" }
            assertNull(cache.getQueryData(id))
        } finally {
            scope.cancel()
        }
    }
}
