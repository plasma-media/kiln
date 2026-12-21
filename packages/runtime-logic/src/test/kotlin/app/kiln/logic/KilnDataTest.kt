package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.Call
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.TimeUnit

class KilnDataTest {
    @Test
    fun lastQueryReaderCancelsBodyReadAndReleasesConnection() = runBlocking {
        withTimeout(5_000) {
            MockWebServer().use { server ->
                server.enqueue(MockResponse.Builder().body("x".repeat(16_384))
                    .throttleBody(16, 30, TimeUnit.MILLISECONDS).build())
                server.start()
                val started = CompletableDeferred<Unit>()
                val cancelled = CompletableDeferred<Unit>()
                val released = CompletableDeferred<Unit>()
                val client = OkHttpClient.Builder().eventListener(object : EventListener() {
                    override fun responseBodyStart(call: Call) {
                        started.complete(Unit)
                    }

                    override fun canceled(call: Call) {
                        cancelled.complete(Unit)
                    }

                    override fun connectionReleased(call: Call, connection: Connection) {
                        released.complete(Unit)
                    }
                }).build()
                KilnQueryClient().use { queries ->
                    val key = listOf("catalog", "slow")
                    val options = KilnQueryOptions(key, queryFn = { client.fetch(server.url("/slow").toString()).text() })
                    val left = launch { queries.observe(options).collect {} }
                    val rightJoined = CompletableDeferred<Unit>()
                    val right = launch {
                        queries.observe(options).onEach { rightJoined.complete(Unit) }.collect {}
                    }
                    started.await()
                    rightJoined.await()
                    left.cancelAndJoin()
                    assertFalse(cancelled.isCompleted)
                    right.cancelAndJoin()
                    cancelled.await()
                    released.await()
                    assertNull(queries.getQueryData<String>(key))
                    assertEquals(1, server.requestCount)
                }
            }
        }
    }

    @Test
    fun disabledObserverKeepsCachedDataAndErrorStateKeepsItsPreviousValue() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                val key = listOf("history", "continue")
                client.setQueryData(key, "episode 2")
                var calls = 0
                val options = KilnQueryOptions(key, queryFn = {
                    calls++
                    throw IllegalStateException("offline")
                }, enabled = false, retry = 2.0, retryDelay = 0.0)
                assertEquals("episode 2", client.observe(options).first().data)
                assertEquals(0, calls)
                val failed = client.observe(options.copy(enabled = true)).first { it.status == "error" }
                assertEquals("episode 2", failed.data)
                assertEquals("offline", failed.error?.message)
                assertEquals(3, calls)
                // TanStack Query v5 parity (F1): error state is always stale even with staleTime > 0.
                var recoveryCalls = 0
                assertEquals("episode 3", client.fetchQuery(KilnQueryOptions(
                    key,
                    queryFn = {
                        recoveryCalls++
                        "episode 3"
                    },
                    staleTime = 60_000.0,
                )))
                assertEquals(1, recoveryCalls)
                assertEquals("success", client.peekState<String>(key).status)
                assertEquals("episode 3", client.peekState<String>(key).data)
                client.trimMemory()
                assertNull(client.getQueryData<String>(key))
            }
        }
    }

    @Test
    fun invalidateQueriesDuringObserverRefetchResolvesConcurrentFetchQuery() = runBlocking {
        withTimeout(5_000) {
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
                delay(20)
                val inv = launch { client.invalidateQueries(KilnQueryFilter(key)) }
                delay(20)
                release.complete(Unit)
                val value = concurrent.await()
                inv.join()
                sub.cancelAndJoin()
                assertEquals("v2", value)
                assertEquals("v2", client.getQueryData<String>(key))
            }
        }
    }

    @Test
    fun cancellingFetchQueryCallerStillThrowsCancellationException() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                val started = CompletableDeferred<Unit>()
                val key = listOf("catalog", "caller-cancel")
                val opts = KilnQueryOptions(key, queryFn = {
                    started.complete(Unit)
                    awaitCancellation()
                })
                val caller = async { client.fetchQuery(opts) }
                started.await()
                caller.cancel()
                var cancelled = false
                try {
                    caller.await()
                } catch (_: CancellationException) {
                    cancelled = true
                }
                assertTrue(cancelled)
            }
        }
    }

    @Test
    fun subSecondGcTimeRetainsEntryUntilMillisecondExpiry() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                val retainedKey = listOf("catalog", "short-ttl-500")
                client.fetchQuery(KilnQueryOptions(retainedKey, gcTime = 500.0, queryFn = { "cached" }))
                assertEquals("cached", client.getQueryData<String>(retainedKey))

                val expiringKey = listOf("catalog", "short-ttl-40")
                client.fetchQuery(KilnQueryOptions(expiringKey, gcTime = 40.0, queryFn = { "ephemeral" }))
                assertEquals("ephemeral", client.getQueryData<String>(expiringKey))
                delay(80)
                assertNull(client.getQueryData<String>(expiringKey))
            }
        }
    }

    @Test
    fun idleCacheCapacityExceedsFiftyAndIsConfigurable() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                for (i in 0..80) {
                    client.fetchQuery(KilnQueryOptions(
                        listOf("catalog", "row", i),
                        staleTime = 60_000.0,
                        gcTime = 300_000.0,
                        queryFn = { "row-$i" },
                    ))
                }
                for (i in 0..80) {
                    assertEquals("row-$i", client.getQueryData<String>(listOf("catalog", "row", i)))
                }
            }
            KilnQueryClient(idleCapacity = 4).use { small ->
                for (i in 0..5) {
                    small.fetchQuery(KilnQueryOptions(
                        listOf("catalog", "small", i),
                        staleTime = 60_000.0,
                        gcTime = 300_000.0,
                        queryFn = { "s-$i" },
                    ))
                }
                val surviving = (0..5).count { small.getQueryData<String>(listOf("catalog", "small", it)) != null }
                assertEquals(4, surviving)
            }
        }
    }

    @Test
    fun trimMemoryRespectsPressureLevelAndKeepsActiveEntries() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                val validKey = listOf("catalog", "valid")
                val expiredKey = listOf("catalog", "expired")
                val activeKey = listOf("catalog", "active")
                client.fetchQuery(KilnQueryOptions(validKey, gcTime = 300_000.0, queryFn = { "valid" }))
                client.fetchQuery(KilnQueryOptions(expiredKey, gcTime = 30.0, queryFn = { "expired" }))
                client.setQueryData(activeKey, "active")
                val sub = launch {
                    client.observe(KilnQueryOptions(activeKey, staleTime = 60_000.0, queryFn = { "active" })).collect {}
                }
                delay(60)
                // Moderate pressure (e.g. TRIM_MEMORY_UI_HIDDEN): evict expired only, keep valid data.
                client.trimMemory(critical = false)
                assertEquals("valid", client.getQueryData<String>(validKey))
                assertNull(client.getQueryData<String>(expiredKey))
                assertEquals("active", client.getQueryData<String>(activeKey))
                // Critical pressure: clear inactive entries, keep active observed entry.
                client.trimMemory(critical = true)
                assertNull(client.getQueryData<String>(validKey))
                assertEquals("active", client.getQueryData<String>(activeKey))
                sub.cancelAndJoin()
            }
        }
    }

    @Test
    fun fetchHidesSetCookieHeadersAndRejectsSecondBodyRead() = runBlocking {
        withTimeout(5_000) {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse.Builder()
                        .addHeader("X-Row", "trending")
                        .addHeader("Set-Cookie", "session=hidden")
                        .addHeader("Set-Cookie2", "legacy=hidden")
                        .body("payload")
                        .build()
                )
                server.start()
                val response = kilnFetch(server.url("/cookies").toString())
                assertEquals("trending", response.headers.get("x-row"))
                assertNull(response.headers.get("set-cookie"))
                assertFalse(response.headers.has("Set-Cookie"))
                assertNull(response.headers.get("set-cookie2"))
                assertFalse(response.headers.has("Set-Cookie2"))
                assertEquals("payload", response.text())
                var secondReadThrew = false
                try {
                    response.text()
                } catch (_: IllegalStateException) {
                    secondReadThrew = true
                }
                assertTrue("Second response.text() must fail", secondReadThrew)
            }
        }
    }

    @Test
    fun invalidateQueriesExactMatchesOnlyExactKey() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                var parentLoads = 0
                var childLoads = 0
                val parent = KilnQueryOptions(listOf("catalog"), staleTime = 60_000.0, queryFn = { "p${++parentLoads}" })
                val child = KilnQueryOptions(listOf("catalog", "row"), staleTime = 60_000.0, queryFn = { "c${++childLoads}" })
                assertEquals("p1", client.fetchQuery(parent))
                assertEquals("c1", client.fetchQuery(child))
                client.invalidateQueries(KilnQueryFilter(listOf("catalog"), exact = true))
                assertEquals("p2", client.fetchQuery(parent))
                assertEquals("c1", client.fetchQuery(child))
            }
        }
    }

    @Test
    fun executeMutationAwaitsAsyncOnSuccess() = runBlocking {
        withTimeout(5_000) {
            KilnQueryClient().use { client ->
                var completed = false
                val mutation = KilnMutationOptions<String, String>(
                    mutationFn = { it },
                    onSuccess = { _, _ ->
                        delay(25)
                        completed = true
                    },
                )
                assertEquals("saved", client.executeMutation(mutation, "saved"))
                assertTrue("executeMutation must await async onSuccess", completed)
            }
        }
    }

    @Test
    fun invokeCancellationRejectsLateHandlerEffect() = runBlocking {
        withTimeout(5_000) {
            val started = CompletableDeferred<Unit>()
            val ended = CompletableDeferred<Unit>()
            KilnCommands.register("catalog.cancel") {
                started.complete(Unit)
                try {
                    awaitCancellation()
                } finally {
                    ended.complete(Unit)
                }
            }.use {
                val work = async {
                    kilnInvoke("catalog.cancel", { "\"row\"" }, { it }, { it })
                }
                started.await()
                work.cancelAndJoin()
                assertTrue(work.isCancelled)
                assertTrue(ended.isCompleted)
            }
        }
    }
}
