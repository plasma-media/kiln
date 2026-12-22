package app.kiln.runtime

import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.requestFocus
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
            val forNodes = kilnUiFor(
                items = listOf("a", "a"),
                selector = { item, _ -> item },
                fallback = { listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("dup-for"), id = "dup-for")) },
            ) { item, _ ->
                listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes(item()), id = "item"))
            }
            val listNodes = kilnUiVirtualList(
                items = listOf("x", "x"),
                keyed = { it },
                fallback = { listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("dup-vlist"), id = "dup-vlist")) },
            ) { item, _ ->
                listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes(item()), id = "vitem"))
            }
            kilnUiMount(forNodes + listNodes)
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
            val nodes = kilnUiErrored(
                error = errState.value,
                onReset = {
                    resetCount++
                    errState.value = null
                },
                fallback = { msg, reset ->
                    listOf(
                        kilnUiNode("Button", emptyList(), emptyList(), emptyList(), id = "err-reset", title = "ERR:$msg", onClick = reset),
                    )
                },
            ) {
                kilnUiLoading(
                    whenLoading = loading.value,
                    keepPrevious = keepPrev.value,
                    fallback = { listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("loading-fallback"), id = "loading-fb")) },
                ) {
                    listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("loaded-body"), id = "loaded-body"))
                }
            }
            kilnUiMount(nodes)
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

    @Test fun fullComposeCssPaintKeyframesLeavingAndModalIsolation() {
        val paint = paintStyle(
            mapOf(
                "background-color" to "#222232",
                "background-image" to "linear-gradient(180deg, #2a2a3d, #181824)",
                "box-shadow" to "0 4px 12px rgba(0, 0, 0, 0.45), inset 0 0 0 2px #f4f3f8",
                "transform" to "translate(4px, -2px) scale(1.04)",
                "transform-origin" to "50% 50%",
                "filter" to "brightness(1.1) saturate(120%)",
                "clip-path" to "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)",
            ),
        )
        assertEquals(1, paint.backgrounds.size)
        assertEquals(2, paint.shadows.size)
        assertFalse(paint.shadows[0].inset)
        assertTrue(paint.shadows[1].inset)
        assertEquals(2, paint.transform.size)
        assertEquals(2, paint.filters.size)
        assertEquals(4, paint.clipPolygon.size)

        // Modal isolation opens modal scope on KilnFocus and restores on close
        val groups = mapOf("page" to FocusGroup("r1", "page", FocusKind.Shelf, listOf("bg-btn")))
        val focus = KilnUiFocus(groups, listOf(FocusTarget("bg-btn", "page")), "r1") {}
        val modalOpen = mutableStateOf(false)
        compose.setContent {
            CompositionLocalProvider(LocalKilnUiFocus provides focus) {
                val nodes = buildList {
                    add(kilnUiNode("Button", emptyList(), emptyList(), emptyList(), id = "bg-btn", title = "BG"))
                    if (modalOpen.value) {
                        add(kilnUiNode("Overlay", emptyList(), emptyList(), emptyList(), id = "dlg", modal = true))
                    }
                }
                kilnUiMount(nodes)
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

    @Test fun compiledUiNodeMatchesAllCssHarnessGeometryFixtures() {
        val dir = File(System.getProperty("kiln.layout.fixtures"))
        val cases = JSONArray(File(dir, "fixtures.json").readText())
        val goldenCases = JSONObject(File(dir, "chromium.golden.json").readText()).getJSONObject("cases")
        val tolerance = 4.0
        var checkedCases = 0
        var checkedBoxes = 0
        val failures = mutableListOf<String>()

        for (i in 0 until cases.length()) {
            val fixture = cases.getJSONObject(i)
            val name = fixture.getString("name")
            if (!goldenCases.has(name)) continue
            val golden = goldenCases.getJSONObject(name)
            val expectedRects = golden.getJSONObject("rects")
            val hidden = golden.optJSONArray("hidden")?.let { ids -> List(ids.length(), ids::getString).toSet() }.orEmpty()
            val viewport = fixture.getJSONArray("viewport")
            val rects = linkedMapOf<String, List<Double>>()

            fun toCssMap(spec: JSONObject): Map<String, String> = buildMap {
                val s = spec.optJSONObject("style") ?: return@buildMap
                val keys = s.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = s.opt(k)
                    if (v != null && v != JSONObject.NULL) put(k, v.toString())
                }
            }

            fun buildNode(spec: JSONObject): LayoutNode {
                val id = spec.getString("id")
                val cssMap = toCssMap(spec)
                val childrenArr = spec.optJSONArray("children")
                val children = if (childrenArr != null) {
                    List(childrenArr.length()) { idx -> buildNode(childrenArr.getJSONObject(idx)) }
                } else emptyList()
                val textSpec = spec.optJSONObject("text")
                val text = textSpec?.let {
                    textStyle(
                        KilnText(
                            value = it.getString("value"),
                            size = it.optDouble("size", 16.0).toFloat(),
                            weight = it.optInt("weight", 400),
                            lineHeight = it.optDouble("lineHeight", Double.NaN).takeIf(Double::isFinite)?.toFloat(),
                            maxLines = if (it.has("maxLines")) it.getInt("maxLines") else null,
                            ellipsis = it.optBoolean("ellipsis", false),
                            whiteSpace = when (it.optString("whiteSpace")) {
                                "nowrap" -> KilnWhiteSpace.Nowrap
                                "pre-line" -> KilnWhiteSpace.PreLine
                                else -> KilnWhiteSpace.Normal
                            },
                        ),
                        cssMap,
                    )
                }
                val intrinsic = spec.optJSONArray("intrinsic")?.let { LayoutIntrinsic(it.getDouble(0), it.getDouble(1)) }
                val mod = Modifier.onGloballyPositioned { coords ->
                    val pos = coords.positionInRoot()
                    rects[id] = listOf(pos.x.toDouble(), pos.y.toDouble(), coords.size.width.toDouble(), coords.size.height.toDouble())
                }
                return LayoutNode(
                    key = id,
                    style = layoutStyle(cssMap, "Box"),
                    children = children,
                    intrinsic = intrinsic,
                    modifier = mod,
                    text = text,
                    paint = paintStyle(cssMap),
                )
            }

            // Skip paint-only / text-scale-only cases that use non-CSS fixture overrides not representable as flat style map
            if (fixture.has("fontScale") || fixture.has("paint")) continue
            val root = buildNode(fixture.getJSONObject("root"))
            Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
                val activity = controller.setup().get()
                val view = ComposeView(activity).apply { setContent { KilnLayout(root) } }
                activity.setContentView(view)
                val w = viewport.getInt(0)
                val h = viewport.getInt(1)
                repeat(2) {
                    view.measure(
                        View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY),
                    )
                    view.layout(0, 0, w, h)
                    shadowOf(Looper.getMainLooper()).idle()
                }
            }

            val visible = expectedRects.keys().asSequence().toSet() - hidden
            for (id in visible) {
                val target = expectedRects.getJSONArray(id).let { r -> List(4, r::getDouble) }
                val got = rects[id]
                if (got == null) {
                    failures += "$name/$id missing in Compose rects"
                    continue
                }
                val error = got.zip(target).maxOf { (a, b) -> abs(a - b) }
                if (error > tolerance) failures += "$name/$id expected $target; got $got (Δ $error)"
                checkedBoxes++
            }
            checkedCases++
        }
        assertTrue("Expected at least 70 CSS geometry cases via UI style adapter, got $checkedCases", checkedCases >= 70)
        assertTrue("Geometry failures:\n" + failures.joinToString("\n"), failures.isEmpty())
        println("UI style adapter geometry parity: $checkedCases cases, $checkedBoxes boxes within ±$tolerance dp")
    }

    // --- Migrated KILN-08b-R1 reviewer probes & fixes ---

    @Test fun r3_refreshingKeepsRememberedContentWithoutDisposing() {
        val loading = mutableStateOf(false)
        val mounted = mutableStateOf(true)
        var disposed = 0
        compose.setContent {
            if (mounted.value) {
                kilnUiMount(kilnUiLoading(loading.value, keepPrevious = true, fallback = { emptyList() }) {
                    DisposableEffect(Unit) { onDispose { disposed++ } }
                    kilnUiTextNodes("loaded")
                })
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
            val nodes = kilnUiErrored(
                fallback = { msg, _ ->
                    listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("caught:$msg"), id = "caught-err"))
                },
            ) {
                val shouldFail = trigger.value
                kilnUi_createEffect({ shouldFail }) { fail ->
                    if (fail) throw IllegalStateException("child-boom")
                }
                listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("ok"), id = "ok-body"))
            }
            kilnUiMount(nodes)
        }
        compose.onNodeWithTag("ok-body").assertIsDisplayed()
        compose.runOnIdle { trigger.value = true }
        compose.onNodeWithTag("caught-err").assertIsDisplayed()
        compose.onNodeWithText("caught:child-boom").assertIsDisplayed()
    }

    @Test fun r8_showLeavingAppliesLeavingStyleAndDisablesSubtreeInput() {
        val visible = mutableStateOf(true)
        var leavingSeen = false
        val rules = listOf(
            KilnUiRule("box", "base", emptyMap(), mapOf("opacity" to "1", "transition-property" to "opacity", "transition-duration" to "200ms")),
            KilnUiRule("box", "leaving", emptyMap(), mapOf("opacity" to "0")),
        )
        compose.mainClock.autoAdvance = false
        compose.setContent {
            val nodes = kilnUiShowPresence(visible.value, rules, fallback = { emptyList() }) {
                leavingSeen = kilnIsLeaving()
                val input = kilnUiNode("Input", rules, listOf("box"), emptyList(), id = "leaving-input", value = "hi")
                listOf(kilnUiNode("Box", rules, listOf("box"), listOf(input), id = "leaving-box"))
            }
            kilnUiMount(nodes)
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

    @Test fun textDoesNotBreakSingleWordMidWordUnderNormalWrap() {
        var normalHeight = 0.0
        var breakAllHeight = 0.0
        val normalBox = LayoutNode(
            key = "normal",
            style = LayoutStyle(width = LayoutLength(dp = 42.0)),
            text = KilnText("Gamma", size = 16f, wordBreak = KilnWordBreak.Normal, wrapAnywhere = false),
            modifier = Modifier.onGloballyPositioned { normalHeight = it.size.height.toDouble() },
        )
        val breakAllBox = LayoutNode(
            key = "breakAll",
            style = LayoutStyle(width = LayoutLength(dp = 42.0)),
            text = KilnText("Gamma", size = 16f, wordBreak = KilnWordBreak.BreakAll, wrapAnywhere = false),
            modifier = Modifier.onGloballyPositioned { breakAllHeight = it.size.height.toDouble() },
        )
        compose.setContent {
            KilnLayout(LayoutNode("root", style = LayoutStyle(direction = FlexDirection.Column), children = listOf(normalBox, breakAllBox)))
        }
        compose.waitForIdle()
        assertTrue("Normal word-break must stay 1 line (got $normalHeight vs breakAll $breakAllHeight)",
            normalHeight > 0.0 && breakAllHeight > normalHeight * 1.5)
    }

    @Test fun r2_nestedVirtualRowBackRestoresPhysicalFocusViaNavDisplay() {
        val routes = listOf(
            RouteSpec("/", null, emptyList(), emptyMap(), history = true),
            RouteSpec("/details", null, emptyList(), emptyMap(), history = true),
        )
        val router = KilnRouter(routes, Destination("/"))
        val registry = KilnVirtualListRegistry()
        val outerRules = listOf(
            KilnUiRule("outer", "base", emptyMap(), mapOf("width" to "200px", "height" to "100px")),
            KilnUiRule("inner", "base", emptyMap(), mapOf("width" to "200px", "height" to "100px")),
            KilnUiRule("card", "base", emptyMap(), mapOf("width" to "100px", "height" to "80px")),
        )
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnNavDisplay(router) { entry ->
                    when (entry.destination.to) {
                        "/details" -> kilnUiMount(
                            listOf(kilnUiNode("Text", emptyList(), emptyList(), kilnUiTextNodes("Details"), id = "nested-details")),
                        )
                        else -> kilnUiMount(
                            kilnUiVirtualList(
                                items = listOf("r0", "r1", "r2"),
                                keyed = { it },
                                direction = "vertical",
                                overscan = 0.0,
                                prefetch = 0.0,
                                rules = outerRules,
                                classes = listOf("outer"),
                                id = "outer-rows",
                            ) { rowKey, _ ->
                                kilnUiVirtualList(
                                    items = listOf("c0", "c1", "c2", "c3", "c4", "c5"),
                                    keyed = { it },
                                    direction = "horizontal",
                                    overscan = 0.0,
                                    prefetch = 0.0,
                                    rules = outerRules,
                                    classes = listOf("inner"),
                                    id = "inner-${rowKey()}",
                                ) { cardKey, _ ->
                                    listOf(
                                        kilnUiNode(
                                            tag = "Button",
                                            rules = outerRules,
                                            classes = listOf("card"),
                                            children = emptyList(),
                                            id = "${rowKey()}-${cardKey()}",
                                            title = "${rowKey()}:${cardKey()}",
                                        ),
                                    )
                                }
                            },
                        )
                    }
                }
            }
        }
        compose.waitForIdle()
        // Switch InputModeManager to Keyboard mode so focus is allowed on Button
        compose.runOnUiThread {
            compose.activity.window.decorView.dispatchKeyEvent(
                android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_TAB),
            )
        }
        // Scroll to r2 and c4, then physically focus r2-c4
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

        // Navigate forward to /details, then perform REAL router.back() (no direct restoreRowBack call)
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
        val rules = listOf(
            KilnUiRule("row", "base", emptyMap(), mapOf("width" to "200px", "height" to "100px")),
            KilnUiRule("card", "base", emptyMap(), mapOf("width" to "100px", "height" to "80px")),
        )
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                kilnUiMount(
                    kilnUiVirtualList(
                        items = items.value,
                        keyed = { it },
                        direction = "horizontal",
                        overscan = 0.0,
                        prefetch = 0.0,
                        onAnchorChange = { key, _ -> lastAnchor = key },
                        rules = rules,
                        classes = listOf("row"),
                        id = "r7-compose-row",
                    ) { item, _ ->
                        listOf(
                            kilnUiNode("Button", rules, listOf("card"), emptyList(), id = item(), title = item()),
                        )
                    },
                )
            }
        }
        compose.waitForIdle()
        kotlinx.coroutines.runBlocking {
            assertTrue(registry.scrollToKey("r7-compose-row", "i18"))
        }
        compose.waitUntil(3000) { lastAnchor == "i18" }
        // Prepend a new item at index 0: anchor must stay on i18 (now at index 19)
        compose.runOnUiThread {
            items.value = listOf("pre") + items.value
            Snapshot.sendApplyNotifications()
        }
        compose.waitForIdle()
        compose.waitUntil(3000) { registry.lists["r7-compose-row"]?.state?.firstVisibleItemIndex == 19 }
        assertEquals("i18", lastAnchor)
    }
}
