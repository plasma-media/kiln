package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.unit.dp
import androidx.compose.material3.Text
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import kiln.generated.contracts.AppNavigation
import kiln.generated.contracts.Key_catalog
import kiln.generated.contracts.Routes
import kiln.generated.contracts.routes
import kiln.generated.contracts.setLocale
import kiln.generated.contracts.useTranslation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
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
class ContractsTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun generatedTranslationsRecomposeOnLocaleChange() {
        val count = mutableStateOf<Number>(1)
        var rendered = ""
        setLocale("ru")
        run {
            compose.setContent {
                val text = useTranslation(Key_catalog).t_results_2e_count(count.value, "A")
                Text(text)
                SideEffect { rendered = text }
            }
            val results = mapOf(
                "ru" to listOf("A: 1 результат", "A: 2 результата", "A: 5 результатов", "A: 1.5 результата", "A: 0 результатов"),
                "en" to listOf("A: 1 result", "A: 2 results", "A: 5 results", "A: 1.5 results", "A: no results"),
                "uk" to listOf("A: 1 результат", "A: 2 результати", "A: 5 результатів", "A: 1.5 результату", "A: 0 результатів"),
                "kk" to listOf("A: 1 нәтиже", "A: 2 нәтижелер", "A: 5 нәтижелер", "A: 1.5 нәтижелер", "A: 0 нәтижелер"),
            )
            for ((locale, expected) in results) {
                compose.runOnIdle { setLocale(locale) }
                listOf<Number>(1.0, 2, 5, 1.5, 0).forEachIndexed { index, value ->
                    compose.runOnIdle { count.value = value }
                    compose.waitForIdle()
                    assertEquals("$locale $value", expected[index], rendered)
                }
            }
        }
    }

    @Test
    fun navigationDisplayUsesEntryHistoryAndBackPriority() {
        val calls = mutableListOf<String>()
        var ime = false
        val router = KilnRouter(routes, Routes.root(), systemBack = {
            if (ime) {
                ime = false
                calls.add("ime")
                true
            } else false
        }, onExit = { calls.add("exit"); true })
        val root = router.current
        val button = focusId(root.id, "row", "saved", "button")
        val focus = KilnFocus(mapOf("row" to FocusGroup(root.id, "page", FocusKind.Shelf, listOf(button))),
            listOf(FocusTarget(button, "row")), root.id, clearFocus = {})
        router.saveContext(PageContext("123", button, mapOf("query" to "saved")))
        var anchor: String? = null
        var renderedScroll: ScrollState? = null
        val restoredScroll = mutableStateOf<Int?>(null)
        val targetMounted = mutableStateOf(false)
        var paneId = ""
        var rail = false
        var inner = false
        var screenOwnsBack = false
        var homeFromRail = false
        run {
            compose.setContent {
                AppNavigation(router) { entry ->
                    if (entry.id == router.current.id) SideEffect { paneId = entry.id }
                    useBackHandler(router, entry) {
                        if (!screenOwnsBack) false
                        else if (!rail) { rail = true; calls.add("rail"); true }
                        else if (entry.destination.to != "/") {
                            router.navigate(Routes.root(), replace = true)
                            homeFromRail = true
                            calls.add("home")
                            true
                        } else if (homeFromRail) {
                            calls.add("exit from home")
                            true
                        } else false
                    }
                    useBackHandler(router, entry, depth = 1) {
                        if (inner) { inner = false; calls.add("inner"); true } else false
                    }
                    Column {
                        Text(entry.destination.to, Modifier.testTag(entry.id))
                        if (entry.id == root.id) {
                            val scroll = rememberScrollState()
                            SideEffect { renderedScroll = scroll }
                            LaunchedEffect(restoredScroll.value) {
                                restoredScroll.value?.let { scroll.scrollTo(it) }
                            }
                            Column(Modifier.height(90.dp).verticalScroll(scroll)) {
                                Spacer(Modifier.height(400.dp))
                            }
                            if (targetMounted.value) Text("Saved", Modifier.kilnFocusTarget(focus, button).testTag(button))
                        }
                    }
                }
            }
            fun main(action: () -> Unit) {
                compose.runOnIdle(action)
                compose.mainClock.advanceTimeBy(700)
                compose.waitForIdle()
            }
            fun systemBack() = main { compose.activity.onBackPressedDispatcher.onBackPressed() }
            compose.waitForIdle()
            assertEquals(root.id, paneId)
            main { router.navigate(Routes.to_title_2f__24_id("я +/%", search_page = 2, search_preview = true)) }
            val detail = router.current
            compose.waitForIdle()
            assertEquals(detail.id, paneId)
            compose.onNodeWithTag(detail.id).assertExists()
            compose.onNodeWithTag(root.id).assertDoesNotExist()
            assertEquals("я +/%", detail.destination.params["id"])
            assertEquals(PageContext(), router.context(detail))
            router.openLayer({ calls.add("layer") })
            ime = true
            inner = true
            systemBack()
            systemBack()
            systemBack()
            assertEquals(listOf("ime", "layer", "inner"), calls)
            assertEquals(detail, router.current)
            systemBack()
            assertEquals(root, router.current)
            assertEquals(root.id, paneId)
            compose.onNodeWithTag(root.id).assertExists()
            compose.onNodeWithTag(detail.id).assertDoesNotExist()
            assertEquals("saved", router.context(root).input["query"])
            main {
                router.restoreFocus(root, focus) {
                    anchor = it
                    restoredScroll.value = it.toInt()
                }
            }
            assertEquals("123", anchor)
            assertEquals(123, renderedScroll?.value)
            val pending = focus.pending
            assertNotNull(pending)
            assertEquals(button, pending?.target)
            main { targetMounted.value = true }
            main { focus.placed(requireNotNull(pending)) }
            compose.onNodeWithTag(button).assertIsFocused()
            assertEquals(button, focus.focus)
            main { targetMounted.value = false }
            assertTrue(router.forward())
            assertEquals(detail, router.current)
            router.navigate(Routes.to_settings(), replace = true)
            val settings = router.current
            assertNotEquals(detail.id, settings.id)
            assertTrue(router.back())
            assertEquals(root, router.current)
            assertTrue(router.forward())
            assertEquals(settings, router.current)
            router.navigate(Routes.to_player())
            assertEquals("/player", router.current.destination.to)
            assertTrue(router.back())
            assertEquals(settings, router.current)
            assertFalse(router.forward())
            router.navigate(Routes.to_player())
            router.navigate(Routes.root())
            assertNotEquals(root.id, router.current.id)
            assertTrue(router.back())
            assertEquals(settings, router.current)
            router.openLayer({ calls.add("closed on direct entry") })
            assertTrue(router.openDirect("/title/%D1%8F%20%2B%2F%25?page=2&preview=true"))
            assertEquals("я +/%", router.current.destination.params["id"])
            assertEquals(mapOf("page" to 2.0, "preview" to true), router.current.destination.search)
            assertEquals(PageContext(), router.context(router.current))
            assertEquals(1, router.backStack.size)
            assertEquals("closed on direct entry", calls.last())
            assertFalse(router.openDirect("/title/abc?page=NaN"))
            router.navigate(Routes.to_search())
            screenOwnsBack = true
            inner = true
            compose.waitForIdle()
            // Both outer (depth=0) and inner (depth=1) handlers are active simultaneously; inner must run first.
            systemBack()
            assertEquals("inner", calls.last())
            systemBack()
            assertEquals("rail", calls.last())
            systemBack()
            assertEquals("home", calls.last())
            systemBack()
            assertEquals("exit from home", calls.last())
            // Browser History API parity: replace:true on a history:false route preserves forward history.
            main {
                screenOwnsBack = false
                router.openDirect("/")
            }
            val startHome = router.current
            router.navigate(Routes.to_settings())
            router.navigate(Routes.to_search())
            val forwardSearch = router.current
            assertTrue(router.back())
            assertEquals("/settings", router.current.destination.to)
            router.navigate(Routes.to_player(), replace = true)
            assertEquals("/player", router.current.destination.to)
            assertTrue(router.back())
            assertEquals(startHome, router.current)
            assertTrue(router.forward())
            assertEquals(forwardSearch, router.current)
            assertTrue(router.back())
            assertEquals(startHome, router.current)
            // Normal navigate from a replaced transient entry also replaces its slot and preserves forward history.
            router.openDirect("/")
            router.navigate(Routes.to_settings())
            router.navigate(Routes.to_search())
            val keptSearch = router.current
            assertTrue(router.back())
            router.navigate(Routes.to_player(), replace = true)
            router.navigate(Routes.to_title_2f__24_id("next"))
            assertEquals("/title/\$id", router.current.destination.to)
            assertTrue(router.forward())
            assertEquals(keptSearch, router.current)
            // Direct Home has one stack entry; unhandled Back reaches the application's exit callback.
            main {
                screenOwnsBack = false
                router.openDirect("/")
            }
            systemBack()
            assertEquals("exit", calls.last())
        }
    }

    @Test
    fun matchRouteHandlesPlusEncodingHexAndEmptyPath() {
        val router = KilnRouter(routes, Routes.root())
        // Literal '+' in path segment must stay '+' (not space), matching web decodeURIComponent.
        assertEquals("a+b", matchRoute(routes, "/title/a+b")?.params?.get("id"))
        assertTrue(router.openDirect("/title/a+b"))
        assertEquals("a+b", router.current.destination.params["id"])
        // Encoded '+', '%', space, Cyrillic, and '/' in path vs '+' as space in query.
        val complex = matchRoute(routes, "/title/%D1%8F%20%2B%2F%25?from=a+b&page=2&preview=true")
        assertNotNull(complex)
        assertEquals("я +/%", complex?.params?.get("id"))
        assertEquals("a b", complex?.search?.get("from"))
        assertEquals(2.0, complex?.search?.get("page"))
        assertEquals(true, complex?.search?.get("preview"))
        assertEquals("a+b", matchRoute(routes, "/title/x?from=a%2Bb")?.search?.get("from"))
        // Root URL without trailing slash normalizes empty rawPath to "/".
        assertEquals(Destination("/"), matchRoute(routes, "https://example.com"))
        // Invalid numbers, hex literals, empty values, invalid booleans, and duplicate search params are rejected.
        for (invalid in listOf(
            "https://example.com/title/abc?page=NaN",
            "https://example.com/title/abc?page=Infinity",
            "https://example.com/title/abc?page=-Infinity",
            "https://example.com/title/abc?page=1e309",
            "https://example.com/title/abc?page=",
            "https://example.com/title/abc?page=%20%20",
            "https://example.com/title/abc?page=0x10",
            "https://example.com/title/abc?page=0b10",
            "https://example.com/title/abc?page=0o10",
            "https://example.com/title/abc?page=1.0d",
            "https://example.com/title/abc?preview=yes",
            "https://example.com/title/abc?page=1&page=2",
        )) {
            assertNull(invalid, matchRoute(routes, invalid))
        }
        // Valid decimal and scientific numbers match web parsing.
        for ((raw, expected) in listOf(
            "16" to 16.0,
            "-3.5" to -3.5,
            ".5" to 0.5,
            "5." to 5.0,
            "1e2" to 100.0,
            "%2042%20" to 42.0,
        )) {
            assertEquals(raw, expected, matchRoute(routes, "/title/abc?page=$raw")?.search?.get("page"))
        }
    }
}
