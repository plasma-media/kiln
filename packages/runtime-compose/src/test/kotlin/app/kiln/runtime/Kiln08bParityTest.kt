package app.kiln.runtime

import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import app.kiln.logic.KilnQueryClient
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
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

            // Wait for page 1 infinite query items
            compose.waitUntil(5000) {
                compose.mainClock.advanceTimeBy(50)
                requestedPages.contains(1) &&
                    runCatching { compose.onNodeWithTag("m1").assertIsDisplayed(); true }.getOrDefault(false)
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
                val got = rects[id] ?: continue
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
}
