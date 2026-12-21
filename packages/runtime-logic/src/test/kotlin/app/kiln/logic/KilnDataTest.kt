package app.kiln.logic

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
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
                assertEquals("episode 2", client.fetchQuery(KilnQueryOptions<String>(
                    key,
                    queryFn = { error("fresh data should survive a failed refresh") },
                    staleTime = 60_000.0,
                )))
                client.trimMemory()
                assertNull(client.getQueryData<String>(key))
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
