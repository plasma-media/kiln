/**
 * Proving probes for KILN-07-R1 JVM findings (F1, F2, F3, F6).
 * Compile and run against targets/compose/runtime/logic runtime classpath.
 */
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryFilter
import app.kiln.logic.KilnQueryOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

fun main() = runBlocking {
    withTimeout(10_000) {
        // F1: status == "error" with staleTime skips refetch on JVM (diverges from TanStack Query v5)
        KilnQueryClient().use { client ->
            val key = listOf("history", "continue")
            client.setQueryData(key, "ep2")
            runCatching {
                client.fetchQuery(KilnQueryOptions<String>(key, retry = 0.0, queryFn = { error("offline") }))
            }
            var calls = 0
            val value = client.fetchQuery(KilnQueryOptions(key, staleTime = 60_000.0, queryFn = {
                calls++
                "ep3"
            }))
            check(calls == 0 && value == "ep2") { "Expected JVM F1 divergence, got calls=$calls value=$value" }
            println("F1_PROVEN: calls=$calls value=$value (TanStack returns calls=1 value=ep3)")
        }

        // F2: invalidateQueries during observer refetch cancels concurrent fetchQuery with CancellationException
        KilnQueryClient().use { client ->
            val key = listOf("catalog", "race")
            client.setQueryData(key, "v0")
            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            var n = 0
            val opts = KilnQueryOptions(key, staleTime = 0.0, queryFn = {
                val id = ++n
                if (id == 1) {
                    started.complete(Unit)
                    release.await()
                }
                "v$id"
            })
            val sub = launch { client.observe(opts).collect {} }
            started.await()
            val concurrent = async { client.fetchQuery(opts) }
            // Ensure concurrent fetchQuery joined the in-flight task
            kotlinx.coroutines.delay(20)
            val inv = launch { client.invalidateQueries(KilnQueryFilter(key)) }
            kotlinx.coroutines.delay(20)
            release.complete(Unit)
            var cancelled = false
            try {
                concurrent.await()
            } catch (_: CancellationException) {
                cancelled = true
            }
            inv.join()
            sub.cancelAndJoin()
            check(cancelled) { "Expected JVM F2 CancellationException on concurrent fetchQuery" }
            println("F2_PROVEN: concurrent fetchQuery threw CancellationException (TanStack resolves v2)")
        }

        // F3: sub-second gcTime (500ms) immediately expires in Soil TimeBasedCache (inWholeSeconds truncation)
        KilnQueryClient().use { client ->
            val key = listOf("catalog", "short-ttl")
            client.fetchQuery(KilnQueryOptions(key, gcTime = 500.0, queryFn = { "cached" }))
            val data = client.getQueryData<String>(key)
            check(data == null) { "Expected JVM F3 immediate expiry for gcTime=500ms, got $data" }
            println("F3_PROVEN: getQueryData after gcTime=500ms returned null (TanStack returns 'cached')")
        }

        // F6: 51st inactive query silently evicts earliest-expiring valid entry due to hardcoded QueryCache(50)
        KilnQueryClient().use { client ->
            for (i in 0..50) {
                client.fetchQuery(KilnQueryOptions(
                    listOf("catalog", "row", i),
                    staleTime = 60_000.0,
                    gcTime = 300_000.0,
                    queryFn = { "row-$i" },
                ))
            }
            val surviving = (0..50).count { client.getQueryData<String>(listOf("catalog", "row", it)) != null }
            val evictedIdx = (0..50).first { client.getQueryData<String>(listOf("catalog", "row", it)) == null }
            check(surviving == 50) { "Expected F6 eviction leaving 50/51 entries, got $surviving" }
            println("F6_PROVEN: $surviving/51 valid entries survived; row-$evictedIdx was silently evicted")
        }
    }
}
