package app.kiln.runtime

import android.os.Bundle
import android.os.Parcel
import androidx.activity.ComponentActivity
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import kiln.generated.contracts.AppNavigation
import kiln.generated.contracts.Routes
import kiln.generated.contracts.routes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ProcessDeathRestoreTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun activityRecreateRestoresHistoryFocusScrollAndDropsInputAndLayers() {
        var activeRouter: KilnRouter? = null
        var activeFocus: KilnFocus? = null
        var activeScroll: ScrollState? = null
        var activeInput = ""
        val layerCalls = mutableListOf<String>()
        val targetMounted = mutableStateOf(false)
        val restoredScroll = mutableStateOf<Int?>(null)

        fun mountUi() {
            compose.setContent {
                val router = rememberKilnRouter(routes, Routes.root())
                SideEffect { activeRouter = router }
                AppNavigation(router) { entry ->
                    val buttonId = focusId(entry.id, "row", "saved", "button")
                    val focus = remember(entry.id) {
                        KilnFocus(
                            mapOf("row" to FocusGroup(entry.id, "page", FocusKind.Shelf, listOf(buttonId))),
                            listOf(FocusTarget(buttonId, "row")),
                            entry.id,
                            clearFocus = {},
                        )
                    }
                    SideEffect {
                        activeFocus = focus
                        activeInput = router.context(entry).input["query"].orEmpty()
                    }
                    val scroll = rememberScrollState()
                    SideEffect { activeScroll = scroll }
                    LaunchedEffect(entry.id) {
                        restoredScroll.value = null
                        router.restoreFocus(entry, focus) { anchor ->
                            restoredScroll.value = anchor.toInt()
                        }
                    }
                    LaunchedEffect(restoredScroll.value) {
                        restoredScroll.value?.let { scroll.scrollTo(it) }
                    }
                    Column {
                        Text(entry.destination.to, Modifier.testTag(entry.id))
                        Column(Modifier.height(90.dp).verticalScroll(scroll)) {
                            Spacer(Modifier.height(400.dp))
                        }
                        if (targetMounted.value) {
                            Text("Saved", Modifier.kilnFocusTarget(focus, buttonId).testTag(buttonId))
                        }
                    }
                }
            }
        }

        fun advance(action: () -> Unit = {}) {
            compose.runOnIdle(action)
            compose.mainClock.advanceTimeBy(700)
            compose.waitForIdle()
        }

        mountUi()
        compose.waitForIdle()

        val initialRouter = requireNotNull(activeRouter)
        val homeEntry = initialRouter.current
        val homeBtn = focusId(homeEntry.id, "row", "saved", "button")
        initialRouter.saveContext(PageContext(scrollAnchor = "123", focusKey = homeBtn, input = mapOf("query" to "home draft")))

        advance { initialRouter.navigate(Routes.to_title_2f__24_id("я +/%", search_page = 2, search_preview = true)) }
        val detailEntry = initialRouter.current
        val detailBtn = focusId(detailEntry.id, "row", "saved", "button")
        initialRouter.saveContext(PageContext(scrollAnchor = "245", focusKey = detailBtn, input = mapOf("query" to "secret draft")))
        initialRouter.openLayer({ layerCalls.add("layer closed") })

        // Recreate Activity (triggers onSaveInstanceState -> Bundle -> destroy -> create -> rememberSaveable restore).
        compose.activityRule.scenario.recreate()
        targetMounted.value = false
        mountUi()
        advance()

        val restoredRouter = requireNotNull(activeRouter)
        assertNotEquals(initialRouter, restoredRouter)
        assertEquals(detailEntry.id, restoredRouter.current.id)
        assertEquals("/title/\$id", restoredRouter.current.destination.to)
        assertEquals("я +/%", restoredRouter.current.destination.params["id"])
        assertEquals(mapOf("page" to 2.0, "preview" to true), restoredRouter.current.destination.search)
        // Input text is NOT restored after process death.
        assertEquals(emptyMap<String, String>(), restoredRouter.context(restoredRouter.current).input)
        assertEquals("", activeInput)
        // Scroll and focus go through KilnFocus pending mechanism.
        assertEquals("245", restoredRouter.context(restoredRouter.current).scrollAnchor)
        assertEquals(245, activeScroll?.value)
        val pendingDetail = requireNotNull(activeFocus?.pending)
        assertEquals(detailBtn, pendingDetail.target)
        advance { targetMounted.value = true }
        advance { requireNotNull(activeFocus).placed(pendingDetail) }
        compose.onNodeWithTag(detailBtn).assertIsFocused()
        assertEquals(detailBtn, requireNotNull(activeFocus).focus)

        // Layers are NOT restored; Back navigates directly to restored Home entry.
        targetMounted.value = false
        advance { compose.activity.onBackPressedDispatcher.onBackPressed() }
        assertTrue(layerCalls.isEmpty())
        assertEquals(homeEntry.id, restoredRouter.current.id)
        assertEquals("/", restoredRouter.current.destination.to)
        assertEquals(emptyMap<String, String>(), restoredRouter.context(restoredRouter.current).input)
        assertEquals("123", restoredRouter.context(restoredRouter.current).scrollAnchor)
        assertEquals(123, activeScroll?.value)
        val pendingHome = requireNotNull(activeFocus?.pending)
        assertEquals(homeBtn, pendingHome.target)
        advance { targetMounted.value = true }
        advance { requireNotNull(activeFocus).placed(pendingHome) }
        compose.onNodeWithTag(homeBtn).assertIsFocused()
        assertEquals(homeBtn, requireNotNull(activeFocus).focus)
    }

    @Test
    fun parcelBundleRoundTripSimulatesProcessDeathAndEnforcesSizeLimit() {
        val original = KilnRouter(routes, Routes.root())
        val home = original.current
        val homeFocusKey = focusId(home.id, "row", "item-1", "card")
        original.saveContext(PageContext("90", homeFocusKey, mapOf("query" to "not-saved")))

        original.navigate(Routes.to_settings())
        val settings = original.current
        val settingsFocusKey = focusId(settings.id, "row", "pref-2", "item")
        original.saveContext(PageContext("180", settingsFocusKey, mapOf("pin" to "1234")))

        original.navigate(Routes.to_title_2f__24_id("a+b", search_from = "search", search_page = 3, search_preview = false))
        val title = original.current
        val titleFocusKey = focusId(title.id, "row", "play", "button")
        original.saveContext(PageContext("310", titleFocusKey, mapOf("note" to "ephemeral")))

        // Step back to Settings so both back and forward history exist.
        assertTrue(original.back())
        assertEquals(settings.id, original.current.id)
        var layerClosed = false
        original.openLayer({ layerClosed = true })

        val savedBundle = original.saveState()
        val rawPayload = requireNotNull(savedBundle.getByteArray(KilnRouter.SAVED_STATE_KEY))

        // Marshall and unmarshall Bundle through Parcel to simulate IPC across process death.
        val parcel = Parcel.obtain()
        val unmarshalledBundle: Bundle = try {
            parcel.writeBundle(savedBundle)
            val bytes = parcel.marshall()
            parcel.unmarshall(bytes, 0, bytes.size)
            parcel.setDataPosition(0)
            requireNotNull(parcel.readBundle(Bundle::class.java.classLoader))
        } finally {
            parcel.recycle()
        }

        val restored = KilnRouter.restore(routes, Routes.root(), unmarshalledBundle)
        assertEquals(settings.id, restored.current.id)
        assertEquals("/settings", restored.current.destination.to)
        assertEquals(PageContext("180", settingsFocusKey, emptyMap()), restored.context(restored.current))
        // Layer was not restored.
        assertFalse(layerClosed)
        // Forward goes to restored Title entry with full params, search, scroll, focus, and empty input.
        assertTrue(restored.forward())
        assertEquals(title.id, restored.current.id)
        assertEquals("a+b", restored.current.destination.params["id"])
        assertEquals(mapOf("from" to "search", "page" to 3.0, "preview" to false), restored.current.destination.search)
        assertEquals(PageContext("310", titleFocusKey, emptyMap()), restored.context(restored.current))
        // Back twice goes to Settings -> Home.
        assertTrue(restored.back())
        assertEquals(settings.id, restored.current.id)
        assertTrue(restored.back())
        assertEquals(home.id, restored.current.id)
        assertEquals(PageContext("90", homeFocusKey, emptyMap()), restored.context(restored.current))
        // New navigation after restore gets a fresh non-colliding ID.
        restored.navigate(Routes.to_search())
        assertNotEquals(home.id, restored.current.id)
        assertNotEquals(settings.id, restored.current.id)
        assertNotEquals(title.id, restored.current.id)

        // Verify per-entry serialized size and MAX_SAVED_ENTRIES / MAX_SAVED_BYTES caps.
        val bytesPerEntry = rawPayload.size / 3.0
        println("KilnRouter saved state: ${rawPayload.size} bytes for 3 entries (~${"%.1f".format(bytesPerEntry)} bytes/entry)")
        assertTrue("Expected compact payload (< 512 bytes for 3 entries), got ${rawPayload.size}", rawPayload.size < 512)

        val deep = KilnRouter(routes, Routes.root())
        repeat(80) { i ->
            deep.navigate(Routes.to_title_2f__24_id("item-$i", search_page = i))
            deep.saveContext(PageContext("${i * 10}", focusId(deep.current.id, "row", "k$i", "btn")))
        }
        val deepBundle = deep.saveState()
        val deepBytes = requireNotNull(deepBundle.getByteArray(KilnRouter.SAVED_STATE_KEY))
        println("KilnRouter capped state (80 navs -> ${KilnRouter.MAX_SAVED_ENTRIES} max): ${deepBytes.size} bytes")
        assertTrue(deepBytes.size <= KilnRouter.MAX_SAVED_BYTES)
        val restoredDeep = KilnRouter.restore(routes, Routes.root(), deepBundle)
        assertEquals(deep.current.id, restoredDeep.current.id)
        assertEquals(KilnRouter.MAX_SAVED_ENTRIES, restoredDeep.backStack.size)

        // Corrupted or stale bundle falls back cleanly to initial route.
        val corrupt = Bundle().apply { putByteArray(KilnRouter.SAVED_STATE_KEY, byteArrayOf(1, 2, 3)) }
        val fallback = KilnRouter.restore(routes, Routes.root(), corrupt)
        assertEquals("/", fallback.current.destination.to)
        assertEquals(1, fallback.backStack.size)
    }
}
