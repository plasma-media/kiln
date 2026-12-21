package app.kiln.runtime

import android.content.ComponentCallbacks2
import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import app.kiln.logic.KilnInfiniteData
import app.kiln.logic.KilnInfiniteOptions
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryOptions
import app.kiln.logic.KilnQueryState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class KilnQueriesTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun rememberQueryRendersCachedDataOnFirstFrameWithoutPendingFlash() {
        KilnQueryClient().use { client ->
            val key = listOf("home", "trending")
            client.setQueryData(key, "cached-row")
            val observedStates = mutableListOf<KilnQueryState<String>>()
            compose.setContent {
                val state = rememberQuery(
                    client,
                    KilnQueryOptions(key, staleTime = 60_000.0, queryFn = { "fresh-row" }),
                )
                observedStates.add(state.value)
                Text("${state.value.status}:${state.value.data}", Modifier.testTag("query"))
            }
            compose.waitForIdle()
            assertTrue("Expected at least one composition", observedStates.isNotEmpty())
            assertEquals("success", observedStates.first().status)
            assertEquals("cached-row", observedStates.first().data)
            assertTrue("Must never flash pending when cached", observedStates.none { it.status == "pending" })
            compose.onNodeWithTag("query").assertTextEquals("success:cached-row")
        }
    }

    @Test
    fun rememberInfiniteQueryRendersCachedPagesOnFirstFrameWithoutPendingFlash() {
        runBlocking {
            KilnQueryClient().use { client ->
                val key = listOf("home", "paged")
                val options = KilnInfiniteOptions<String, Int>(
                    queryKey = key,
                    initialPageParam = 1,
                    staleTime = 60_000.0,
                    getNextPageParam = { _, _, param, _ -> if (param < 2) param + 1 else null },
                    queryFn = { ctx -> "p${ctx.pageParam}" },
                )
                client.fetchInfiniteQuery(options)
                val observedStates = mutableListOf<KilnQueryState<KilnInfiniteData<String, Int>>>()
                compose.setContent {
                    val state = rememberInfiniteQuery(client, options)
                    observedStates.add(state.value)
                    Text("${state.value.status}:${state.value.data?.pages?.joinToString(",")}", Modifier.testTag("infinite"))
                }
                compose.waitForIdle()
                assertTrue("Expected at least one composition", observedStates.isNotEmpty())
                assertEquals("success", observedStates.first().status)
                assertEquals(listOf("p1"), observedStates.first().data?.pages)
                assertTrue("Must never flash pending when cached", observedStates.none { it.status == "pending" })
                compose.onNodeWithTag("infinite").assertTextEquals("success:p1")
            }
        }
    }

    @Test
    fun rememberQueryCancelsInFlightRequestWhenLeavingComposition() {
        runBlocking {
            KilnQueryClient().use { client ->
                val started = CompletableDeferred<Unit>()
                val cancelled = CompletableDeferred<Unit>()
                val mounted = mutableStateOf(true)
                compose.setContent {
                    if (mounted.value) {
                        val state = rememberQuery(
                            client,
                            KilnQueryOptions(listOf("home", "slow"), queryFn = {
                                started.complete(Unit)
                                try {
                                    awaitCancellation()
                                } finally {
                                    cancelled.complete(Unit)
                                }
                            }),
                        )
                        Text(state.value.status, Modifier.testTag("slow"))
                    }
                }
                compose.waitForIdle()
                started.await()
                compose.runOnIdle { mounted.value = false }
                compose.waitForIdle()
                cancelled.await()
                assertTrue(cancelled.isCompleted)
            }
        }
    }

    @Test
    @Suppress("DEPRECATION")
    fun rememberQueryClientHandlesTrimMemoryLevels() {
        runBlocking {
            var captured: KilnQueryClient? = null
            val activeKey = listOf("home", "active")
            compose.setContent {
                val client = rememberQueryClient()
                captured = client
                val state = rememberQuery(
                    client,
                    KilnQueryOptions(activeKey, staleTime = 60_000.0, queryFn = { "active-val" }),
                )
                Text(state.value.data.orEmpty(), Modifier.testTag("active"))
            }
            compose.waitForIdle()
            val client = requireNotNull(captured)
            val validKey = listOf("home", "valid-inactive")
            val expiredKey = listOf("home", "expired-inactive")
            client.fetchQuery(KilnQueryOptions(validKey, gcTime = 300_000.0, queryFn = { "keep-me" }))
            client.fetchQuery(KilnQueryOptions(expiredKey, gcTime = 30.0, queryFn = { "expire-me" }))
            delay(60)

            // UI_HIDDEN must NOT wipe valid inactive cache; only expired entries are evicted.
            compose.activityRule.scenario.onActivity { activity ->
                activity.application.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN)
            }
            compose.waitForIdle()
            assertEquals("keep-me", client.getQueryData<String>(validKey))
            assertNull(client.getQueryData<String>(expiredKey))
            assertNotNull(client.getQueryData<String>(activeKey))

            // Critical memory pressure clears inactive cache but keeps active observed entries.
            compose.activityRule.scenario.onActivity { activity ->
                activity.application.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL)
            }
            compose.waitForIdle()
            assertNull(client.getQueryData<String>(validKey))
            assertEquals("active-val", client.getQueryData<String>(activeKey))

            // Re-populate and verify TRIM_MEMORY_COMPLETE also clears inactive cache.
            client.fetchQuery(KilnQueryOptions(validKey, gcTime = 300_000.0, queryFn = { "keep-again" }))
            assertEquals("keep-again", client.getQueryData<String>(validKey))
            compose.activityRule.scenario.onActivity { activity ->
                activity.application.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_COMPLETE)
            }
            compose.waitForIdle()
            assertNull(client.getQueryData<String>(validKey))
            assertEquals("active-val", client.getQueryData<String>(activeKey))
        }
    }
}
