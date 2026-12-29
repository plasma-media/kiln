package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import app.kiln.logic.KilnInfiniteData
import app.kiln.logic.KilnInfiniteOptions
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryFilter
import app.kiln.logic.KilnQueryOptions
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger
import kiln.generated.contracts.Key_catalog
import kiln.generated.contracts.Namespace_catalog
import kiln.generated.contracts.setLocale as setContractsLocale
import kiln.generated.contracts.useTranslation as useContractsTranslation
import kiln.generated.granularity.contracts.setLocale as setAuditLocale
import kiln.generated.logic.m_state.m_hookAudit.resetHookAuditState
import kiln.generated.m_screens.m_HookAudit_2e_tsx.Screen_HookBehaviorAudit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-87: constant hook objects and edge cases for useTranslation, useQuery, useInfiniteQuery,
 * useRouteContext, useRouteParams, useSearch, useNavigate, useGoBack, useTvMode, and useWindowClass.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class Kiln87HooksTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    @Before
    fun reset() {
        kilnResetApplicationQueryClient()
        resetHookAuditState()
        setAuditLocale("ru")
        setContractsLocale("ru")
        kilnUi_setTvMode(null)
    }

    private fun settle() = repeat(4) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)
    private fun click(tag: String) {
        node(tag).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }
    private fun text(tag: String) =
        node(tag).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }
    private fun mergedText(tag: String) =
        compose.onNodeWithTag(tag, useUnmergedTree = false).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }
    private fun contentDescription(tag: String) =
        node(tag).fetchSemanticsNode().config[SemanticsProperties.ContentDescription].joinToString("")
    private fun awaitText(tag: String, expected: String) {
        compose.waitUntil(5_000) { settle(); runCatching { text(tag) == expected }.getOrDefault(false) }
    }

    // --- Same-source compiled TSX parity (mirrors HookBehaviorAudit in conformance/granularity.mjs) ---

    @Test
    fun compiledHookBehaviorMatchesWeb() {
        compose.setContent { Screen_HookBehaviorAudit() }
        settle()
        awaitText("beh-err-msg", "boom87")
        awaitText("beh-peer-1", "shared-1")
        assertEquals("shared-1", text("beh-peer-2"))
        assertEquals("Ряд m/0 элементов", text("beh-memo"))
        assertEquals("Ряд e", text("beh-effect"))
        assertEquals("Ряд c", text("beh-custom"))
        assertEquals("Ряд p", text("beh-prop-tr"))
        assertEquals("Ряд a", contentDescription("beh-aria"))
        assertEquals("Поиск по name", mergedText("beh-input"))
        click("beh-aria")
        assertEquals("Ряд h", text("beh-handler"))

        compose.runOnIdle { setAuditLocale("en") }
        settle()
        assertEquals("Row m/no items", text("beh-memo"))
        assertEquals("Row e", text("beh-effect"))
        assertEquals("Row c", text("beh-custom"))
        assertEquals("Row p", text("beh-prop-tr"))
        assertEquals("Row a", contentDescription("beh-aria"))
        assertEquals("Search name", mergedText("beh-input"))
        click("beh-aria")
        assertEquals("Row h", text("beh-handler"))
        click("beh-plural-1")
        assertEquals("Row m/1 item", text("beh-memo"))
        click("beh-plural-2")
        assertEquals("Row m/2 items", text("beh-memo"))
        compose.runOnIdle { setAuditLocale("ru") }
        settle()
        assertEquals("Ряд m/2 элемента", text("beh-memo"))
        click("beh-plural-5")
        assertEquals("Ряд m/5 элементов", text("beh-memo"))

        // Errored reset -> refetch -> recovered; Loading keepPrevious + invalidateQueries + untrack
        click("beh-err-reset")
        awaitText("beh-err-ok", "recovered")
        assertEquals("keep-1", text("beh-keep-data"))
        click("beh-untrack-read")
        assertEquals("keep-1", text("beh-untracked"))
        click("beh-invalidate")
        awaitText("beh-keep-data", "keep-2")
        assertEquals("keep-1", text("beh-untracked"))
    }

    @Test
    fun translationBeforeMountAndNumberFormattingAndUnknownLocale() {
        setContractsLocale("en")
        val seenTranslators = mutableListOf<Namespace_catalog>()
        var recompose by mutableIntStateOf(0)
        var rendered = ""
        compose.setContent {
            val tick = recompose
            val tr = useContractsTranslation(Key_catalog)
            seenTranslators += tr
            rendered = "${tr.t_home()}|${tr.t_results_2e_count(0, "X")}|${tr.t_results_2e_count(1.0, "X")}|${tr.t_results_2e_count(1.5, "X")}|${tr.t_results_2e_count(-0.0, "X")}|${tr.t_results_2e_count(1e-7, "X")}|${tr.t_results_2e_count(1e21, "X")}|${tr.t_results_2e_count(Double.NaN, "X")}|$tick"
            BasicText(rendered)
        }
        settle()
        assertEquals("Home|X: no results|X: 1 result|X: 1.5 results|X: no results|X: 1e-7 results|X: 1e+21 results|X: NaN results|0", rendered)
        compose.runOnIdle { recompose++ }
        settle()
        compose.runOnIdle { setContractsLocale("ru") }
        settle()
        assertTrue(seenTranslators.size >= 2)
        seenTranslators.forEach { assertSame(seenTranslators.first(), it) }
        assertTrue(rendered.startsWith("Главная|X: 0 результатов|X: 1 результат|X: 1.5 результата|X: 0 результатов|"))
        assertThrows(IllegalArgumentException::class.java) { setContractsLocale("fr") }
    }

    // --- useQuery edge cases: constant accessor/refetch, switching key/enabled/options/client/queryFn ---

    @Test
    fun useQuerySwitchesKeyBackAndForthCancelsStaleAndRefetchesCurrentKey() = runBlocking {
        KilnQueryClient().use { client ->
            val gates = ConcurrentHashMap<String, CompletableDeferred<String>>()
            val started = ConcurrentLinkedQueue<String>()
            val cancelled = ConcurrentLinkedQueue<String>()
            val callsByKey = ConcurrentHashMap<String, AtomicInteger>()

            var key by mutableStateOf("a")
            var tick by mutableIntStateOf(0)
            val accessors = mutableListOf<() -> KilnUiQueryResult<String>>()
            val effectValues = mutableListOf<String?>()
            var latestAccessor: (() -> KilnUiQueryResult<String>)? = null

            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    val currentKey = key
                    val bump = tick
                    val q = kilnUi_useQuery<String>(
                        queryKey = listOf("item", currentKey),
                        staleTime = 60_000.0,
                        queryFn = {
                            val seq = callsByKey.computeIfAbsent(currentKey) { AtomicInteger() }.incrementAndGet()
                            val tag = "$currentKey#$seq"
                            started += tag
                            val gate = gates.computeIfAbsent(tag) { CompletableDeferred() }
                            try {
                                gate.await()
                            } finally {
                                if (!gate.isCompleted) cancelled += tag
                            }
                        },
                    )
                    accessors += q
                    latestAccessor = q
                    kilnUi_createEffect({ q().data }) { effectValues += it }
                    BasicText("${q().status}:${q().data ?: "null"}:$bump", Modifier.testTag("out"))
                }
            }
            settle()
            compose.waitUntil(3_000) { "a#1" in started }
            val firstAccessor = requireNotNull(latestAccessor)
            val res1 = firstAccessor()
            val res2 = firstAccessor()
            assertSame("Same result instance while state unchanged", res1, res2)
            assertSame("Same refetch instance", res1.refetch, res2.refetch)

            // Switch key from "a" to "b" while "a#1" is still in flight.
            compose.runOnIdle { key = "b" }
            settle()
            compose.waitUntil(3_000) { "b#1" in started && "a#1" in cancelled }
            assertSame("Accessor stays identical after key switch", firstAccessor, latestAccessor)
            assertSame("refetch stays identical after key switch", res1.refetch, firstAccessor().refetch)

            // Complete stale "a#1" (if somehow not cancelled) and complete "b#1": only "b" data enters.
            gates["a#1"]?.complete("stale-a")
            gates["b#1"]?.complete("val-b-1")
            awaitText("out", "success:val-b-1:0")

            // Call refetch immediately on the constant refetch function: must refetch "b", NOT "a".
            gates["b#2"] = CompletableDeferred()
            compose.runOnIdle { res1.refetch() }
            settle()
            compose.waitUntil(3_000) { "b#2" in started }
            gates["b#2"]!!.complete("val-b-2")
            awaitText("out", "success:val-b-2:0")
            assertEquals("a was not refetched", 1, callsByKey["a"]?.get())
            assertEquals("b was refetched", 2, callsByKey["b"]?.get())

            // Switch back to "a" (was cancelled so needs a#2), then back to cached "b".
            gates["a#2"] = CompletableDeferred()
            compose.runOnIdle { key = "a" }
            settle()
            compose.waitUntil(3_000) { "a#2" in started }
            gates["a#2"]!!.complete("val-a-2")
            awaitText("out", "success:val-a-2:0")

            compose.runOnIdle { key = "b" }
            settle()
            awaitText("out", "success:val-b-2:0")

            // Recompose with unchanged key: accessor and result stay identical.
            val beforeRecompose = firstAccessor()
            compose.runOnIdle { tick++ }
            settle()
            assertSame(beforeRecompose, firstAccessor())
            accessors.forEach { assertSame(firstAccessor, it) }
            assertTrue("Effect observed val-b-1, val-b-2, val-a-2", effectValues.containsAll(listOf("val-b-1", "val-b-2", "val-a-2")))
        }
    }

    @Test
    fun useQuerySwitchesEnabledClientAndQueryFnWithoutNewAccessor() = runBlocking {
        val client1 = KilnQueryClient()
        val client2 = KilnQueryClient()
        try {
            var activeClient by mutableStateOf(client1)
            var enabled by mutableStateOf(false)
            var fnVersion by mutableIntStateOf(1)
            var staleTime by mutableStateOf<Double?>(60_000.0)
            var capturedAccessor: (() -> KilnUiQueryResult<String>)? = null
            var capturedRefetch: (() -> Unit)? = null
            val childCompositions = AtomicInteger(0)
            val memoReads = mutableListOf<String?>()

            @Composable
            fun ChildReader(q: () -> KilnUiQueryResult<String>) {
                childCompositions.incrementAndGet()
                val derived = kilnUi_createMemo { q().data }
                kilnUi_createEffect({ derived() }) { memoReads += it }
                BasicText(derived() ?: "empty", Modifier.testTag("child"))
            }

            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides activeClient) {
                    val v = fnVersion
                    val q = kilnUi_useQuery<String>(
                        queryKey = listOf("dyn"),
                        enabled = enabled,
                        staleTime = staleTime,
                        queryFn = { "c${if (activeClient === client1) 1 else 2}-v$v" },
                    )
                    if (capturedAccessor == null) {
                        capturedAccessor = q
                        capturedRefetch = q().refetch
                    } else {
                        assertSame(capturedAccessor, q)
                        assertSame(capturedRefetch, q().refetch)
                    }
                    ChildReader(q)
                }
            }
            settle()
            assertEquals("empty", text("child"))
            assertEquals(1, childCompositions.get())

            // enabled: false -> true starts fetch without creating a new accessor.
            compose.runOnIdle { enabled = true }
            settle()
            awaitText("child", "c1-v1")

            // Update queryFn without changing queryKey; refetch must run the NEW queryFn!
            compose.runOnIdle { fnVersion = 2; staleTime = 0.0 }
            settle()
            compose.runOnIdle { capturedRefetch!!() }
            settle()
            awaitText("child", "c1-v2")

            // Switch client from client1 to client2: switches source without new accessor.
            client2.setQueryData(listOf("dyn"), "preloaded-c2")
            compose.runOnIdle { staleTime = 60_000.0; activeClient = client2 }
            settle()
            awaitText("child", "preloaded-c2")
            assertEquals("client1 kept its data", "c1-v2", client1.getQueryData<String>(listOf("dyn")))
            assertTrue("child effect saw transitions without new accessor", memoReads.containsAll(listOf(null, "c1-v1", "c1-v2", "preloaded-c2")))
        } finally {
            client1.close()
            client2.close()
        }
    }

    @Test
    fun useQueryUnmountCancelsAndTwoComponentsShareKeyAndUntrackDoesNotSubscribe() = runBlocking {
        KilnQueryClient().use { client ->
            val started = CompletableDeferred<Unit>()
            val cancelled = CompletableDeferred<Unit>()
            var mountSlow by mutableStateOf(true)
            var mountPeer1 by mutableStateOf(true)
            val peerLoads = AtomicInteger(0)
            val untrackedEffectRuns = AtomicInteger(0)

            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    if (mountSlow) {
                        val slow = kilnUi_useQuery<String>(listOf("slow-unmount"), queryFn = {
                            started.complete(Unit)
                            try { awaitCancellation() } finally { cancelled.complete(Unit) }
                        })
                        BasicText(slow().status, Modifier.testTag("slow"))
                    }
                    if (mountPeer1) {
                        val p1 = kilnUi_useQuery<String>(listOf("shared-key"), staleTime = 60_000.0, queryFn = {
                            "shared-${peerLoads.incrementAndGet()}"
                        })
                        BasicText(p1().data ?: "p1-wait", Modifier.testTag("p1"))
                    }
                    val p2 = kilnUi_useQuery<String>(listOf("shared-key"), staleTime = 60_000.0, queryFn = {
                        "shared-${peerLoads.incrementAndGet()}"
                    })
                    kilnUi_createEffect({ kilnUi_untrack { p2().data } }) { untrackedEffectRuns.incrementAndGet() }
                    BasicText(p2().data ?: "p2-wait", Modifier.testTag("p2"))
                }
            }
            settle()
            started.await()
            awaitText("p1", "shared-1")
            awaitText("p2", "shared-1")
            assertEquals("Single fetch for two components", 1, peerLoads.get())
            assertEquals("Untracked effect ran once only", 1, untrackedEffectRuns.get())

            // Unmount slow component during loading -> cancels fetch.
            compose.runOnIdle { mountSlow = false }
            settle()
            cancelled.await()
            assertTrue(cancelled.isCompleted)

            // Unmount peer1, invalidate shared-key -> peer2 still updates; untracked effect stays at 1.
            compose.runOnIdle { mountPeer1 = false }
            settle()
            client.invalidateQueries(KilnQueryFilter(queryKey = listOf("shared-key"), exact = true))
            awaitText("p2", "shared-2")
            assertEquals("Untracked effect did NOT re-run", 1, untrackedEffectRuns.get())
        }
    }

    @Test
    fun useInfiniteQueryKeepsConstantAccessorAndCommandsAcrossKeyAndOptionSwitches() = runBlocking {
        KilnQueryClient().use { client ->
            var key by mutableStateOf("feed-a")
            var enabled by mutableStateOf(false)
            var capturedAccessor: (() -> KilnUiInfiniteQueryResult<String, Int>)? = null
            var capturedFetchNext: (() -> Unit)? = null
            var capturedRefetch: (() -> Unit)? = null
            val calls = ConcurrentLinkedQueue<String>()

            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    val currentKey = key
                    val q = kilnUi_useInfiniteQuery<String, Int>(
                        queryKey = listOf("inf", currentKey),
                        initialPageParam = 1,
                        enabled = enabled,
                        staleTime = 60_000.0,
                        queryFn = { page ->
                            calls += "$currentKey:$page"
                            "$currentKey-p$page"
                        },
                        getNextPageParam = { _, pages, page, _ -> if (pages.size < 2) page + 1 else null },
                    )
                    if (capturedAccessor == null) {
                        capturedAccessor = q
                        capturedFetchNext = q().fetchNextPage
                        capturedRefetch = q().refetch
                    } else {
                        assertSame(capturedAccessor, q)
                        assertSame(capturedFetchNext, q().fetchNextPage)
                        assertSame(capturedRefetch, q().refetch)
                    }
                    BasicText(q().pages.joinToString(","), Modifier.testTag("inf"))
                }
            }
            settle()
            val q = requireNotNull(capturedAccessor)
            assertSame("Same infinite result instance while unchanged", q(), q())
            assertEquals("", text("inf"))

            // Enable -> loads page 1 of feed-a.
            compose.runOnIdle { enabled = true }
            settle()
            awaitText("inf", "feed-a-p1")
            assertTrue(q().hasNextPage)

            // fetchNextPage via the original constant lambda -> loads page 2 of feed-a.
            compose.runOnIdle { capturedFetchNext!!() }
            settle()
            awaitText("inf", "feed-a-p1,feed-a-p2")
            assertFalse(q().hasNextPage)

            // Switch key to feed-b -> loads page 1 of feed-b, constant fetchNextPage loads page 2 of feed-b!
            compose.runOnIdle { key = "feed-b" }
            settle()
            awaitText("inf", "feed-b-p1")
            assertSame(capturedFetchNext, q().fetchNextPage)
            assertSame(capturedRefetch, q().refetch)
            compose.runOnIdle { capturedFetchNext!!() }
            settle()
            awaitText("inf", "feed-b-p1,feed-b-p2")

            // Refetch via original constant lambda -> refetches feed-b, not feed-a!
            val beforeA = calls.count { it.startsWith("feed-a:") }
            val beforeB = calls.count { it.startsWith("feed-b:") }
            compose.runOnIdle { capturedRefetch!!() }
            settle()
            compose.waitUntil(3_000) { calls.count { it.startsWith("feed-b:") } > beforeB }
            assertEquals(beforeA, calls.count { it.startsWith("feed-a:") })
        }
    }

    @Test
    fun rememberQueryAndInfiniteQueryKeepConstantStateInstanceAcrossKeyAndClientSwitch() = runBlocking {
        val c1 = KilnQueryClient()
        val c2 = KilnQueryClient()
        try {
            c1.setQueryData(listOf("k1"), "one")
            c2.setQueryData(listOf("k2"), "two")
            c1.setQueryData(listOf("ik1"), KilnInfiniteData(mutableListOf("a"), mutableListOf(1)))
            c2.setQueryData(listOf("ik2"), KilnInfiniteData(mutableListOf("b"), mutableListOf(1)))
            var useSecond by mutableStateOf(false)
            val queryStates = mutableListOf<androidx.compose.runtime.State<*>>()
            val infStates = mutableListOf<androidx.compose.runtime.State<*>>()
            compose.setContent {
                val client = if (useSecond) c2 else c1
                val qs = rememberQuery(client, KilnQueryOptions(listOf(if (useSecond) "k2" else "k1"), staleTime = 60_000.0, queryFn = { "fresh" }))
                val isState = rememberInfiniteQuery(client, KilnInfiniteOptions<String, Int>(
                    queryKey = listOf(if (useSecond) "ik2" else "ik1"),
                    initialPageParam = 1,
                    staleTime = 60_000.0,
                    queryFn = { "fresh" },
                    getNextPageParam = { _, _, _, _ -> null },
                ))
                queryStates += qs
                infStates += isState
                BasicText("${qs.value.data}|${isState.value.data?.pages?.joinToString(",")}", Modifier.testTag("raw"))
            }
            settle()
            assertEquals("one|a", text("raw"))
            compose.runOnIdle { useSecond = true }
            settle()
            assertEquals("two|b", text("raw"))
            assertTrue(queryStates.size >= 2)
            queryStates.forEach { assertSame(queryStates.first(), it) }
            infStates.forEach { assertSame(infStates.first(), it) }
        } finally {
            c1.close()
            c2.close()
        }
    }

    @Test
    fun rememberQueryAndInfiniteQueryPreserveOriginalQueryKeyTypesInContext() = runBlocking {
        KilnQueryClient().use { client ->
            val queryCalls = AtomicInteger(0)
            val infCalls = AtomicInteger(0)
            var useDouble by mutableStateOf(false)
            compose.setContent {
                val key: List<Any?> = if (useDouble) listOf("a", 7.0) else listOf("a", 7)
                val infKey: List<Any?> = if (useDouble) listOf("b", 7.0) else listOf("b", 7)
                val qs = rememberQuery(
                    client,
                    KilnQueryOptions(
                        queryKey = key,
                        staleTime = 60_000.0,
                        retry = 0.0,
                        queryFn = { ctx ->
                            queryCalls.incrementAndGet()
                            val n: Int = ctx.queryKey[1] as Int
                            "q:$n"
                        },
                    ),
                )
                val infState = rememberInfiniteQuery(
                    client,
                    KilnInfiniteOptions<String, Int>(
                        queryKey = infKey,
                        initialPageParam = 1,
                        staleTime = 60_000.0,
                        retry = 0.0,
                        queryFn = { ctx ->
                            infCalls.incrementAndGet()
                            val n: Int = ctx.queryKey[1] as Int
                            "inf:$n:${ctx.pageParam}"
                        },
                        getNextPageParam = { _, _, _, _ -> null },
                    ),
                )
                BasicText("${qs.value.data ?: "wait"}|${infState.value.data?.pages?.joinToString(",") ?: "wait"}", Modifier.testTag("orig-key"))
            }
            settle()
            awaitText("orig-key", "q:7|inf:7:1")
            assertEquals(1, queryCalls.get())
            assertEquals(1, infCalls.get())

            // Key equal after normalization (Int 7 -> Double 7.0) keeps the same subscription without refetch.
            compose.runOnIdle { useDouble = true }
            settle()
            assertEquals("q:7|inf:7:1", text("orig-key"))
            assertEquals(1, queryCalls.get())
            assertEquals(1, infCalls.get())
        }
    }

    // --- useRouteContext, useRouteParams, useSearch, useNavigate, useGoBack, useTvMode, useWindowClass ---

    @Test
    fun useRouteContextAndRouteHooksAreConstantOnPageInHistoryOutsidePageAndWithoutRouter() {
        val specs = listOf(
            RouteSpec("/", null, emptyList(), mapOf("q" to SearchField(SearchKind.String, true)), true),
            RouteSpec("/detail/\$id", "/", listOf("id"), mapOf("q" to SearchField(SearchKind.String, true)), true),
        )
        val router = KilnRouter(specs, Destination("/", emptyMap(), mapOf("q" to "home")))
        val shellContexts = mutableListOf<KilnUiRouteContext>()
        val shellParams = mutableListOf<() -> LinkedHashMap<String, String>>()
        val shellSearches = mutableListOf<() -> String>()
        val shellNavs = mutableListOf<KilnUiNavigator>()
        val shellBacks = mutableListOf<() -> Unit>()
        val shellEffectSearch = mutableListOf<String>()
        var pageAContext: KilnUiRouteContext? = null
        var shellRecompCount = 0
        var tick by mutableIntStateOf(0)

        compose.setContent {
            val bump = tick
            CompositionLocalProvider(LocalKilnRouter provides router) {
                shellRecompCount++
                val ctx = kilnUi_useRouteContext()
                val params = kilnUi_useRouteParams()
                val search = kilnUi_useSearch { map -> kilnSearchString(map, "q") ?: "" }
                val nav = kilnUi_useNavigate()
                val back = kilnUi_useGoBack()
                shellContexts += ctx
                shellParams += params
                shellSearches += search
                shellNavs += nav
                shellBacks += back
                kilnUi_createEffect({ search() }) { shellEffectSearch += it }
                BasicText("shell:${params()["id"] ?: "-"}:${search()}:${ctx.focusKey() ?: "-"}:$bump", Modifier.testTag("shell"))
            }
            KilnNavDisplay(router) { entry ->
                val pageCtx = kilnUi_useRouteContext()
                val pageParams = kilnUi_useRouteParams()
                val pageSearch = kilnUi_useSearch { map -> kilnSearchString(map, "q") ?: "" }
                assertSame("Page params() returns same cached instance", pageParams(), pageParams())
                assertSame("Page search() returns same cached instance", pageSearch(), pageSearch())
                if (entry.destination.to == "/") pageAContext = pageCtx
                BasicText("${entry.destination.to}:${pageCtx.focusKey() ?: "-"}", Modifier.testTag("page"))
            }
        }
        settle()
        assertEquals("shell:-:home:-:0", text("shell"))
        assertEquals(listOf("home"), shellEffectSearch)
        assertSame("Shell params() returns same cached instance", shellParams.first()(), shellParams.first()())
        assertSame("Shell search() returns same cached instance", shellSearches.first()(), shellSearches.first()())

        // Save context on page A ("/"), then navigate to page B ("/detail/$id?q=det").
        val ctxA = requireNotNull(pageAContext)
        compose.runOnIdle { ctxA.save("scroll-a", "focus-a") }
        compose.runOnIdle { router.navigate(Destination("/detail/\$id", mapOf("id" to "42"), mapOf("q" to "det"))) }
        settle()
        assertEquals("shell:42:det:-:0", text("shell"))
        assertEquals(listOf("home", "det"), shellEffectSearch)

        // Save context on page B; page A (now back in history) still reads its OWN saved context!
        compose.runOnIdle { router.saveContext(PageContext("scroll-b", "focus-b")) }
        assertEquals("scroll-a", ctxA.scrollAnchor())
        assertEquals("focus-a", ctxA.focusKey())
        assertEquals("scroll-b", shellContexts.first().scrollAnchor())
        assertEquals("focus-b", shellContexts.first().focusKey())

        // Navigate back to page A -> context of A is still intact; force shell recomposition -> same hook objects!
        compose.runOnIdle { shellBacks.first()() }
        settle()
        assertEquals("/:focus-a", text("page"))
        assertEquals(listOf("home", "det", "home"), shellEffectSearch)
        compose.runOnIdle { tick++ }
        settle()
        shellContexts.forEach { assertSame(shellContexts.first(), it) }
        shellParams.forEach { assertSame(shellParams.first(), it) }
        shellSearches.forEach { assertSame(shellSearches.first(), it) }
        shellNavs.forEach { assertSame(shellNavs.first(), it) }
        shellBacks.forEach { assertSame(shellBacks.first(), it) }
    }

    @Test
    fun useRouteContextWithoutRouterIsConstantAndSafe() {
        var noRouterCtx1: KilnUiRouteContext? = null
        var noRouterCtx2: KilnUiRouteContext? = null
        var noRouterTick by mutableIntStateOf(0)
        compose.setContent {
            val t = noRouterTick
            val c = kilnUi_useRouteContext()
            if (t == 0) noRouterCtx1 = c else noRouterCtx2 = c
            BasicText("${c.scrollAnchor()}:${c.focusKey()}:$t", Modifier.testTag("norouter"))
        }
        settle()
        assertEquals("null:null:0", text("norouter"))
        val first = requireNotNull(noRouterCtx1)
        first.save("ignored", "ignored")
        assertNull(first.scrollAnchor())
        assertNull(first.focusKey())
        compose.runOnIdle { noRouterTick = 1 }
        settle()
        assertSame(first, noRouterCtx2)
    }

    @Test
    fun useTvModeAndUseWindowClassKeepConstantAccessorsWhenWindowInfoChanges() {
        var width by mutableIntStateOf(960)
        var winVersion by mutableIntStateOf(0)
        val tvAccessors = mutableListOf<() -> Boolean>()
        val winAccessors = mutableListOf<() -> String>()
        compose.setContent {
            val v = winVersion
            val info = object : WindowInfo {
                override val isWindowFocused = true
                override val containerSize: IntSize get() = IntSize(width, 540)
                override val containerDpSize: DpSize get() = DpSize(width.dp, 540.dp)
            }
            CompositionLocalProvider(LocalWindowInfo provides info) {
                val tv = kilnUi_useTvMode()
                val wc = kilnUi_useWindowClass()
                tvAccessors += tv
                winAccessors += wc
                BasicText("${tv()}|${wc()}|$v", Modifier.testTag("plat"))
            }
        }
        settle()
        assertTrue(text("plat").contains("|expanded|0"))
        compose.runOnIdle { width = 500; winVersion = 1 }
        settle()
        assertTrue(text("plat").contains("|compact|1"))
        compose.runOnIdle { kilnUi_setTvMode(true) }
        settle()
        assertEquals("true|compact|1", text("plat"))
        assertTrue(tvAccessors.size >= 2)
        assertTrue(winAccessors.size >= 2)
        tvAccessors.forEach { assertSame(tvAccessors.first(), it) }
        winAccessors.forEach { assertSame(winAccessors.first(), it) }
    }
}
