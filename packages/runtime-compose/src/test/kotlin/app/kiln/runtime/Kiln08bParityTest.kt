package app.kiln.runtime

import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.unit.dp
import app.kiln.logic.KilnQueryClient
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentLinkedQueue
import kotlinx.coroutines.awaitCancellation
import kiln.generated.m_screens.m_Catalog_2e_tsx.Screen_Catalog
import kiln.generated.m_screens.m_Details_2e_tsx.Screen_Details
import kiln.generated.scenario.Routes as ScenarioRoutes
import kiln.generated.scenario.routes as scenarioRoutes
import kiln.generated.scenario.setLocale as setScenarioLocale
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class Kiln08bParityTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test fun f1_createEffectRerunsWhenComputeReturnsEqualValue() {
        val log = mutableListOf<Pair<String, Int>>()
        var setDep: ((Any?) -> Unit)? = null
        val mounted = mutableStateOf(true)
        compose.setContent {
            if (mounted.value) {
                val (dep, set) = kilnUi_createSignal(0)
                setDep = set
                kilnUi_createEffect(
                    compute = {
                        dep()
                        42
                    },
                    apply = { v ->
                        log.add("apply" to v)
                        val cleanup: () -> Unit = { log.add("cleanup" to v) }
                        cleanup
                    },
                )
            }
        }
        compose.waitForIdle()
        compose.runOnIdle {
            setDep!!(1)
            kilnUi_flush()
        }
        compose.runOnIdle { mounted.value = false }
        compose.waitForIdle()
        assertEquals(
            listOf("apply" to 42, "cleanup" to 42, "apply" to 42, "cleanup" to 42),
            log,
        )
    }

    @Test fun f2_onCleanupLifoConditionalAndIgnoredInApply() {
        val ownerOrder = mutableListOf<String>()
        val applyOrder = mutableListOf<String>()
        val mounted = mutableStateOf(true)
        compose.setContent {
            if (mounted.value) {
                val owner = kilnUiOwner()
                val prev = owner.enter()
                kilnUi_onCleanup { ownerOrder.add("first") }
                if (true) {
                    kilnUi_onCleanup { ownerOrder.add("second") }
                }
                owner.leave(prev)

                val (x, _) = kilnUi_createSignal(0)
                kilnUi_createEffect(
                    compute = { x() },
                    apply = {
                        kilnUi_onCleanup { applyOrder.add("from-onCleanup") }
                        val cleanup: () -> Unit = { applyOrder.add("from-return") }
                        cleanup
                    },
                )
            }
        }
        compose.waitForIdle()
        compose.runOnIdle { mounted.value = false }
        compose.waitForIdle()
        assertEquals(listOf("second", "first"), ownerOrder)
        assertEquals(listOf("from-return"), applyOrder)
    }

    @Test fun f3_flushRunsCreateEffectSynchronouslyBeforeFollowingCode() {
        val log = mutableListOf<Pair<String, Int>>()
        var setX: ((Any?) -> Unit)? = null
        val mounted = mutableStateOf(true)
        compose.setContent {
            if (mounted.value) {
                val (x, set) = kilnUi_createSignal(0)
                setX = set
                kilnUi_createEffect(
                    compute = { x() },
                    apply = { v ->
                        log.add("apply" to v)
                        val cleanup: () -> Unit = { log.add("cleanup" to v) }
                        cleanup
                    },
                )
            }
        }
        compose.waitForIdle()
        compose.runOnIdle {
            setX!!(1)
            kilnUi_flush()
            log.add("afterFlush" to 1)
        }
        compose.runOnIdle { mounted.value = false }
        compose.waitForIdle()
        assertEquals(
            listOf("apply" to 0, "cleanup" to 0, "apply" to 1, "afterFlush" to 1, "cleanup" to 1),
            log,
        )
    }

    @Test fun f6_duplicateKeysInForAndVirtualListRenderFallback() {
        compose.setContent {
            KilnScreenHost {
                Column {
                    KilnFor(
                        items = listOf("a", "a"),
                        selector = { item, _ -> item },
                        fallback = { BasicText("dup-for", Modifier.testTag("dup-for")) },
                    ) { item, _ ->
                        BasicText(item(), Modifier.testTag("item"))
                    }
                    KilnVirtualList(
                        items = listOf("x", "x"),
                        keyed = { it },
                        fallback = { BasicText("dup-vlist", Modifier.testTag("dup-vlist")) },
                    ) { item, _ ->
                        BasicText(item(), Modifier.testTag("vitem"))
                    }
                }
            }
        }
        compose.onNodeWithTag("dup-for").assertIsDisplayed()
        compose.onNodeWithTag("dup-vlist").assertIsDisplayed()
    }

    @Test fun loadingHoldsPreviousContentAndErroredResetsBoundary() {
        val loading = mutableStateOf(true)
        val keepPrev = mutableStateOf(true)
        val errState = mutableStateOf<String?>(null)
        var resetCount = 0

        compose.setContent {
            KilnScreenHost {
                KilnErrored(
                    error = errState.value,
                    onReset = {
                        resetCount++
                        errState.value = null
                    },
                    fallback = { msg, reset ->
                        Box(Modifier.kilnButton(id = "err-reset", title = "ERR:$msg", onClick = reset)) {
                            BasicText("ERR:$msg")
                        }
                    },
                ) {
                    KilnLoading(
                        whenLoading = loading.value,
                        keepPrevious = keepPrev.value,
                        fallback = { BasicText("loading-fallback", Modifier.testTag("loading-fb")) },
                    ) {
                        BasicText("loaded-body", Modifier.testTag("loaded-body"))
                    }
                }
            }
        }

        // Initial load shows fallback
        compose.onNodeWithTag("loading-fb").assertIsDisplayed()

        // Loaded shows body
        compose.runOnIdle { loading.value = false }
        compose.onNodeWithTag("loaded-body").assertIsDisplayed()

        // Reload with keepPrevious=true retains previous content
        compose.runOnIdle { loading.value = true }
        compose.onNodeWithTag("loaded-body").assertIsDisplayed()

        // Reload with keepPrevious=false shows fallback
        compose.runOnIdle { keepPrev.value = false }
        compose.onNodeWithTag("loading-fb").assertIsDisplayed()

        // Errored shows fallback and reset restores content
        compose.runOnIdle {
            loading.value = false
            errState.value = "boom"
        }
        compose.onNodeWithTag("err-reset").assertIsDisplayed().performClick()
        compose.waitForIdle()
        assertEquals(1, resetCount)
        compose.onNodeWithTag("loaded-body").assertIsDisplayed()
    }

    @Test fun virtualAnchorTrackerHandlesInsertAtTopAndDeleteTarget() {
        val tracker = KilnVirtualAnchorTracker()
        val initial = (10..25).map { "k-$it" }
        tracker.recordPosition(initial, firstVisibleIndex = 5, firstVisibleOffset = 24)
        assertEquals("k-15", tracker.anchorKey)

        // Insert 3 items at top -> anchor k-15 relocates from index 5 to index 8 keeping offset 24
        val prepended = listOf("k-7", "k-8", "k-9") + initial
        assertEquals(8 to 24, tracker.relocate(prepended))
        assertEquals("k-15", tracker.anchorKey)

        // Delete anchor k-15 -> falls back to surviving neighbor at index 8 ("k-16")
        val deleted = prepended.filter { it != "k-15" }
        assertEquals(8 to 0, tracker.relocate(deleted))
        assertEquals("k-16", tracker.anchorKey)
    }

    @Test fun modalIsolationOpensAndRestoresScope() {
        val groups = mapOf("page" to FocusGroup("r1", "page", FocusKind.Shelf, listOf("bg-btn")))
        val focus = KilnUiFocus(groups, listOf(FocusTarget("bg-btn", "page")), "r1") {}
        val modalOpen = mutableStateOf(false)
        compose.setContent {
            CompositionLocalProvider(LocalKilnUiFocus provides focus) {
                KilnScreenHost {
                    Column {
                        Box(Modifier.size(100.dp, 40.dp).kilnButton(id = "bg-btn", title = "BG"))
                        if (modalOpen.value) {
                            KilnModalOverlayEffect(id = "dlg", modal = true)
                            Box(Modifier.size(100.dp, 40.dp).testTag("dlg"))
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        assertEquals("page", focus.controller.scope)
        compose.runOnIdle { modalOpen.value = true }
        compose.waitForIdle()
        assertEquals("dlg", focus.controller.scope)
        compose.runOnIdle { modalOpen.value = false }
        compose.waitForIdle()
        assertEquals("page", focus.controller.scope)
    }

    @Test fun scenarioScreenInfiniteQueryTranslationsNavigateAndBackRestore() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val requestedPages = mutableListOf<Int>()
        server.createContext("/catalog") { exchange ->
            val page = exchange.requestURI.rawQuery?.substringAfter("page=")?.toIntOrNull() ?: 1
            requestedPages.add(page)
            val body = when (page) {
                1 -> """{"page":1,"nextPage":2,"items":[{"id":"m1","title":"Alpha","kind":"card"},{"id":"m2","title":"Beta","kind":"card"},{"id":"m3","title":"Gamma","kind":"card"}]}"""
                else -> """{"page":2,"nextPage":null,"items":[{"id":"m4","title":"Delta","kind":"card"},{"id":"m5","title":"Epsilon","kind":"card"}]}"""
            }.toByteArray()
            exchange.responseHeaders.add("Content-Type", "application/json")
            exchange.sendResponseHeaders(200, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        server.start()
        val client = KilnQueryClient()
        try {
            val baseUrl = "http://127.0.0.1:${server.address.port}"
            setScenarioLocale("ru")
            val router = KilnRouter(scenarioRoutes, ScenarioRoutes.root())
            // Wait for page 1 + page 2 infinite query items
            compose.mainClock.autoAdvance = false
            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    KilnNavDisplay(router) { entry ->
                        when (entry.destination.to) {
                            "/" -> Screen_Catalog(apiBase = baseUrl)
                            "/details/\$id" -> Screen_Details()
                        }
                    }
                }
            }
            compose.mainClock.advanceTimeBy(100)
            // Russian title rendered
            compose.onNodeWithText("Каталог").assertIsDisplayed()
            // Switch locale to English
            compose.runOnUiThread {
                setScenarioLocale("en")
                androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(100)
            compose.waitUntil(3000) {
                compose.mainClock.advanceTimeBy(50)
                runCatching { compose.onNodeWithText("Catalog").assertIsDisplayed(); true }.getOrDefault(false)
            }

            // Wait for page 1 + page 2 infinite query items (C2)
            compose.waitUntil(5000) {
                compose.mainClock.advanceTimeBy(50)
                requestedPages.contains(1) && requestedPages.contains(2) &&
                    runCatching { compose.onNodeWithTag("m1").assertIsDisplayed(); compose.onNodeWithTag("m4").assertIsDisplayed(); true }.getOrDefault(false)
            }
            // Navigate to details
            compose.onNodeWithTag("m1").performClick()
            compose.mainClock.advanceTimeBy(700)
            assertEquals("/details/\$id", router.current.destination.to)
            compose.onNodeWithText("Title m1").assertIsDisplayed()

            // Back restores catalog and saved route context
            compose.onNodeWithTag("details-back").performClick()
            compose.mainClock.advanceTimeBy(700)
            assertEquals("/", router.current.destination.to)
            assertEquals("m1", router.context(router.current).focusKey)
            assertEquals("m1", router.context(router.current).scrollAnchor)
        } finally {
            client.close()
            server.stop(0)
        }
    }

    // --- Migrated KILN-08b-R1 reviewer probes & fixes ---

    @Test fun r3_refreshingKeepsRememberedContentWithoutDisposing() {
        val loading = mutableStateOf(false)
        val mounted = mutableStateOf(true)
        var disposed = 0
        compose.setContent {
            if (mounted.value) {
                KilnScreenHost {
                    KilnLoading(loading.value, keepPrevious = true, fallback = {}) {
                        DisposableEffect(Unit) { onDispose { disposed++ } }
                        BasicText("loaded")
                    }
                }
            }
        }
        compose.runOnIdle { loading.value = true }
        compose.runOnIdle { assertEquals(0, disposed) }
        compose.runOnIdle { mounted.value = false }
        compose.runOnIdle { assertEquals(1, disposed) }
    }

    @Test fun c1_flushDrainsWritesFromEffectsBeforeReturning() {
        lateinit var start: (Any?) -> Unit
        val events = mutableListOf<String>()
        compose.setContent {
            val (a, setA) = kilnUi_createSignal(0)
            val (b, setB) = kilnUi_createSignal(0)
            start = setA
            kilnUi_createEffect(a) { value ->
                if (value == 1) {
                    setB(2)
                    kilnUi_flush()
                    events.add("nested:${b()}")
                }
            }
            kilnUi_createEffect(b) { events.add("b:$it") }
        }
        compose.runOnIdle {
            start(1)
            kilnUi_flush()
            events.add("returned")
            assertEquals(listOf("b:0", "nested:0", "b:2", "returned"), events)
        }
    }

    @Test fun f2_r4_conditionalOwnerCleanupPreservedAcrossRecomposition() {
        val mounted = mutableStateOf(true)
        val register = mutableStateOf(true)
        var cleanups = 0
        compose.setContent {
            if (mounted.value) {
                val owner = kilnUiOwner()
                val previousOwner = owner.enter()
                if (register.value) kilnUi_onCleanup { cleanups++ }
                owner.leave(previousOwner)
            }
        }
        compose.runOnIdle { register.value = false }
        compose.runOnIdle { mounted.value = false }
        compose.runOnIdle { assertEquals(1, cleanups) }
    }

    @Test fun n1_f2_lateOwnerCleanupRegistrationRunsOnceOnUnmount() {
        val mounted = mutableStateOf(true)
        val register = mutableStateOf(false)
        val bump = mutableStateOf(0)
        var registrations = 0
        var cleanups = 0
        compose.setContent {
            if (mounted.value) {
                bump.value
                val owner = kilnUiOwner()
                val previousOwner = owner.enter()
                if (register.value) {
                    registrations++
                    kilnUi_onCleanup { cleanups++ }
                }
                owner.leave(previousOwner)
            }
        }
        compose.runOnIdle { assertEquals(0, registrations) }
        compose.runOnIdle { register.value = true }
        compose.runOnIdle { assertEquals(1, registrations) }
        compose.runOnIdle { bump.value = 1 }
        compose.runOnIdle { assertEquals(2, registrations) }
        compose.runOnIdle { mounted.value = false }
        compose.runOnIdle { assertEquals(1, cleanups) }
    }

    @Test fun r4_effectTracksNewSignalAfterPropSwitchWithSameValue() {
        val useSecond = mutableStateOf(false)
        lateinit var writeSecond: (Any?) -> Unit
        val log = mutableListOf<Int>()
        compose.setContent {
            val (first, _) = kilnUi_createSignal(0)
            val (second, setSecond) = kilnUi_createSignal(0)
            writeSecond = setSecond
            val pickSecond = useSecond.value
            kilnUi_createEffect({ if (pickSecond) second() else first() }) { value ->
                log.add(value)
            }
        }
        compose.runOnIdle { assertEquals(listOf(0), log) }
        compose.runOnIdle { useSecond.value = true }
        compose.runOnIdle {
            writeSecond(1)
            kilnUi_flush()
            assertEquals(listOf(0, 1), log)
        }
    }

    @Test fun r6_changingQueryKeyAndUnmountingCancelRequests() {
        val client = KilnQueryClient()
        val mounted = mutableStateOf(true)
        val locale = mutableStateOf("ru")
        val events = ConcurrentLinkedQueue<String>()
        try {
            compose.setContent {
                CompositionLocalProvider(LocalKilnQueryClient provides client) {
                    if (mounted.value) {
                        val lang = locale.value
                        kilnUi_useQuery<String>(listOf("review", lang), queryFn = {
                            events.add("start:$lang")
                            try {
                                awaitCancellation()
                            } finally {
                                events.add("cancel:$lang")
                            }
                        })
                    }
                }
            }
            compose.waitUntil(3000) { "start:ru" in events }
            compose.runOnUiThread {
                locale.value = "en"
                Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(100)
            compose.waitUntil(3000) { "cancel:ru" in events && "start:en" in events }
            compose.runOnUiThread {
                mounted.value = false
                Snapshot.sendApplyNotifications()
            }
            compose.mainClock.advanceTimeBy(100)
            compose.waitUntil(3000) { "cancel:en" in events }
        } finally {
            client.close()
        }
    }

    @Test fun r4_effectRerunsOnPropChangeAtRecomposition() {
        val prop = mutableStateOf("ru")
        val calls = mutableListOf<String>()
        compose.setContent {
            val captured = prop.value
            kilnUi_createEffect({ captured }) { calls.add(it) }
        }
        compose.runOnIdle { prop.value = "en" }
        compose.runOnIdle { assertEquals(listOf("ru", "en"), calls) }
    }

    @Test fun r5a_childEffectErrorCaughtByNearestErroredBoundary() {
        val trigger = mutableStateOf(false)
        compose.setContent {
            KilnScreenHost {
                KilnErrored(
                    fallback = { msg, _ ->
                        BasicText("caught:$msg", Modifier.testTag("caught-err"))
                    },
                ) {
                    val shouldFail = trigger.value
                    kilnUi_createEffect({ shouldFail }) { fail ->
                        if (fail) throw IllegalStateException("child-boom")
                    }
                    BasicText("ok", Modifier.testTag("ok-body"))
                }
            }
        }
        compose.onNodeWithTag("ok-body").assertIsDisplayed()
        compose.runOnIdle { trigger.value = true }
        compose.onNodeWithTag("caught-err").assertIsDisplayed()
        compose.onNodeWithText("caught:child-boom").assertIsDisplayed()
    }

    @Test fun r8_showLeavingAppliesLeavingStyleAndDisablesSubtreeInput() {
        val visible = mutableStateOf(true)
        var leavingSeen = false
        compose.mainClock.autoAdvance = false
        compose.setContent {
            KilnScreenHost {
                KilnShowPresence(visible = visible.value, exitDurationMs = 200L) {
                    leavingSeen = kilnIsLeaving()
                    Box(Modifier.testTag("leaving-box")) {
                        KilnInput(value = "hi", id = "leaving-input")
                    }
                }
            }
        }
        compose.mainClock.advanceTimeBy(50)
        assertFalse(leavingSeen)

        compose.runOnUiThread {
            visible.value = false
            Snapshot.sendApplyNotifications()
        }
        compose.mainClock.advanceTimeBy(50)
        assertTrue("LocalKilnLeaving must be true during exit", leavingSeen)
        compose.onNodeWithTag("leaving-input").assertIsNotEnabled()
    }

    @Test fun r2_nestedVirtualRowBackRestoresPhysicalFocusViaNavDisplay() {
        val routes = listOf(
            RouteSpec("/", null, emptyList(), emptyMap(), history = true),
            RouteSpec("/details", null, emptyList(), emptyMap(), history = true),
        )
        val router = KilnRouter(routes, Destination("/"))
        val registry = KilnVirtualListRegistry()
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnNavDisplay(router) { entry ->
                    when (entry.destination.to) {
                        "/details" -> BasicText("Details", Modifier.testTag("nested-details"))
                        else -> KilnScreenHost {
                            KilnVirtualList(
                                items = listOf("r0", "r1", "r2"),
                                keyed = { it },
                                direction = "vertical",
                                overscan = 0.0,
                                prefetch = 0.0,
                                id = "outer-rows",
                                modifier = Modifier.size(200.dp, 100.dp),
                            ) { rowKey, _ ->
                                KilnVirtualList(
                                    items = listOf("c0", "c1", "c2", "c3", "c4", "c5"),
                                    keyed = { it },
                                    direction = "horizontal",
                                    overscan = 0.0,
                                    prefetch = 0.0,
                                    id = "inner-${rowKey()}",
                                    modifier = Modifier.size(200.dp, 100.dp),
                                ) { cardKey, _ ->
                                    Box(
                                        Modifier
                                            .size(100.dp, 80.dp)
                                            .kilnButton(id = "${rowKey()}-${cardKey()}", title = "${rowKey()}:${cardKey()}"),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        compose.runOnUiThread {
            compose.activity.window.decorView.dispatchKeyEvent(
                android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_TAB),
            )
        }
        kotlinx.coroutines.runBlocking {
            assertTrue(registry.scrollToKey("outer-rows", "r2"))
        }
        compose.waitUntil(3000) { "inner-r2" in registry.lists }
        kotlinx.coroutines.runBlocking {
            assertTrue(registry.scrollToKey("inner-r2", "c4"))
        }
        compose.waitUntil(3000) {
            runCatching { compose.onNodeWithTag("r2-c4").fetchSemanticsNode(); true }.getOrDefault(false)
        }
        compose.onNodeWithTag("r2-c4").requestFocus()
        compose.waitForIdle()
        compose.onNodeWithTag("r2-c4").assertIsFocused()

        compose.runOnUiThread {
            router.navigate(Destination("/details"))
            Snapshot.sendApplyNotifications()
        }
        compose.onNodeWithTag("nested-details").assertIsDisplayed()
        compose.runOnUiThread {
            assertTrue(router.back())
            Snapshot.sendApplyNotifications()
        }
        compose.waitUntil(3000) {
            runCatching { compose.onNodeWithTag("r2-c4").assertIsFocused(); true }.getOrDefault(false)
        }
        compose.onNodeWithTag("r2-c4").assertIsFocused()
    }

    @Test fun r7_composeVirtualListPreservesAnchorOnPrepend() {
        val items = mutableStateOf((0 until 20).map { "i$it" })
        val registry = KilnVirtualListRegistry()
        var lastAnchor: String? = null
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    KilnVirtualList(
                        items = items.value,
                        keyed = { it },
                        direction = "horizontal",
                        overscan = 0.0,
                        prefetch = 0.0,
                        onAnchorChange = { key, _ -> lastAnchor = key },
                        id = "r7-compose-row",
                        modifier = Modifier.size(200.dp, 100.dp),
                    ) { item, _ ->
                        Box(Modifier.size(100.dp, 80.dp).kilnButton(id = item(), title = item()))
                    }
                }
            }
        }
        compose.waitForIdle()
        kotlinx.coroutines.runBlocking {
            assertTrue(registry.scrollToKey("r7-compose-row", "i18"))
        }
        compose.waitUntil(3000) { lastAnchor == "i18" }
        compose.runOnUiThread {
            items.value = listOf("pre") + items.value
            Snapshot.sendApplyNotifications()
        }
        compose.waitForIdle()
        compose.waitUntil(3000) { registry.lists["r7-compose-row"]?.state?.firstVisibleItemIndex == 19 }
        assertEquals("i18", lastAnchor)
    }
}
