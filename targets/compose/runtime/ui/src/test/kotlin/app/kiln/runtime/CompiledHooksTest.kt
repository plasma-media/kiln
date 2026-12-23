package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.logic.m_state.m_log.lines
import kiln.generated.m_screens.m_Hooks_2e_tsx.Screen_Hooks
import kiln.generated.m_screens.m_Recompose_2e_tsx.Screen_Inline
import kiln.generated.m_screens.m_Recompose_2e_tsx.Screen_ViaHook
import kiln.generated.m_screens.m_Session_2e_tsx.Screen_Session
import org.junit.Assert.assertEquals
import org.junit.Before
import kiln.generated.m_screens.m_Once_2e_tsx.Screen_Once
import kiln.generated.m_screens.m_Once_2e_tsx.Screen_Root
import kiln.generated.m_screens.m_Options_2e_tsx.Screen_Options
import kiln.generated.m_screens.m_Shared_2e_tsx.Screen_Shared
import androidx.compose.runtime.CompositionLocalProvider
import org.junit.Assert.assertTrue
import kiln.generated.m_screens.m_Context_2e_tsx.Screen_Missing
import kiln.generated.m_screens.m_Context_2e_tsx.Screen_Context
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.Modifier
import androidx.compose.foundation.text.BasicText
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** KILN-32: the project `conformance/hooks-project`, which Chromium runs in `conformance/hooks.mjs`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledHooksTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})

    @Before fun start() {
        lines.clear()
        kilnResetApplicationQueryClient()
        // The «server» of the project is state of its module: it lives as long as the process.
        kiln.generated.logic.m_state.m_catalog.setServer(1.0)
        compose.setContent { screen() }
    }

    private fun show(content: @Composable () -> Unit) {
        screen = content
        settle()
    }

    /** Queued writes are flushed by a posted message; query answers come from another thread. */
    private fun settle() {
        repeat(3) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun text(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode()
        .config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun await(tag: String, expected: String) {
        compose.waitUntil(5_000) { settle(); text(tag) == expected }
    }

    private fun click(tag: String) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    @Test fun hooksKeepStatePerCallAndBelongToTheComponent() {
        show { Screen_Hooks() }
        assertEquals("1", text("first"))
        assertEquals("10", text("second"))
        assertEquals("3 6", text("chain"))
        assertEquals("start", text("label"))
        await("title", "title 7 title 8")
        assertEquals("40 2", text("picked"))
        click("pick")
        assertEquals("41 7", text("picked"))
        click("set-step")
        assertEquals("41 70", text("picked"))
        assertEquals("Главная " + if (kilnIsTvDevice(compose.activity)) "tv" else "other", text("heading"))
        compose.runOnUiThread { kilnUi_setTvMode(!kilnIsTvDevice(compose.activity)) }
        settle()
        assertEquals("Главная " + if (kilnIsTvDevice(compose.activity)) "other" else "tv", text("heading"))
        compose.runOnUiThread { kilnUi_setTvMode(null) }
        settle()
        await("pages", "page 1")
        click("more")
        await("pages", "page 1, page 2")
        click("add")
        assertEquals("2", text("first"))
        assertEquals("two calls, two states", "10", text("second"))
        assertEquals("4 8", text("chain"))
        assertEquals("changed", text("label"))
        assertEquals("2", text("loads"))

        click("toggle")
        compose.waitUntil(5_000) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(120))
            compose.waitForIdle()
            text("a-ticks").toInt() >= 3 && text("b-ticks").toInt() >= 3
        }
        // One interval per component however often it recomposed: ten beats a second, not more.
        lines.clear()
        repeat(10) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
            compose.waitForIdle()
        }
        val beats = lines.count { it == "a pulse" }
        val ticks = lines.count { it.startsWith("a effect") }
        assertTrue("pulses $beats", beats in 5..16)
        assertTrue("ticks $ticks", ticks in 5..16)
        click("toggle")
        assertEquals(listOf("b cleanup", "a cleanup").sorted(), lines.filter { it.endsWith("cleanup") }.sorted())
        val after = lines.size
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(500))
        compose.waitForIdle()
        assertEquals("the timers of the hook died with their component", after, lines.size)
    }

    @Test fun aSignalFromAHookRecomposesWhatAnInlineSignalDoes() {
        fun counts(content: @Composable () -> Unit): Map<String, Int> {
            show {}
            lines.clear()
            show(content)
            assertEquals("1 2", text("value"))
            repeat(3) { click("add") }
            assertEquals("4 8", text("value"))
            return lines.groupingBy { it }.eachCount()
        }
        val inline = counts { Screen_Inline() }
        val hook = counts { Screen_ViaHook() }
        assertEquals(inline, hook)
    }

    @Test fun moduleStateIsOneForTheApplication() {
        show { Screen_Session() }
        // The query function wrote from a background thread; readers and effects saw it.
        await("background", "done")
        await("one", "guest 1 0")
        assertEquals("guest 1 0", text("two"))
        assertEquals("guest 1/1", text("summary"))
        click("visit")
        assertEquals("guest 2 1", text("one"))
        assertEquals("guest 2 1", text("two"))
        assertEquals("guest 2/2", text("summary"))
        click("set")
        assertEquals("guest 10 1", text("one"))
        click("rename")
        await("one", "ann 11 1")
        assertEquals("ann 11/11", text("summary"))
        click("reset")
        assertEquals("ann 0 1", text("two"))
        // Started and not awaited, from a function and from a handler which are not async.
        click("kick")
        await("saved", "1")
        click("save")
        await("saved", "2")
        click("reset")
        assertEquals(listOf("one sees 0", "one sees 1", "one sees 2", "one sees 10", "one sees 11", "one sees 0", "one sees 1", "one sees 0"),
            lines.filter { it.startsWith("one sees") })
        click("hide")
        val seen = lines.count { it.startsWith("one sees") }
        click("visit")
        assertEquals("the effect of a removed component is gone", seen, lines.count { it.startsWith("one sees") })
        // A new activity: the state of the module is still there.
        show {}
        compose.activityRule.scenario.recreate()
        compose.activityRule.scenario.onActivity { activity -> activity.setContent { Screen_Session() } }
        settle()
        await("two", "ann 2 2")
    }

    @Test fun theNearestProviderWinsAndReachesEveryContent() {
        show { Screen_Context() }
        for (tag in listOf("outer", "shown", "for-a", "list-x", "overlay")) await(tag, "light 1")
        assertEquals("light 100", text("inner"))
        assertEquals("dark 1", text("both"))
        click("add-outer")
        for (tag in listOf("outer", "shown", "for-a", "list-x", "overlay")) await(tag, "light 2")
        assertEquals("light 100", text("inner"))
        assertEquals("dark 2", text("both"))
        click("add-inner")
        assertEquals("light 101", text("inner"))
        click("pair-add")
        assertEquals("6", text("pair"))
        // As in Solid, the value of a live provider is the one it appeared with.
        click("relabel")
        assertEquals("second", text("label-now"))
        assertEquals("first", text("named"))
        click("hide")
        assertEquals("first", text("late"))
    }

    @Test fun aMissingProviderGoesToErrored() {
        show { Screen_Missing() }
        val message = "Context has no provider above this read and no default value."
        assertTrue(text("error"), text("error").startsWith(message))
        assertEquals("1", text("after"))
        compose.onNodeWithTag("orphan").assertDoesNotExist()
        click("reset")
        assertTrue(text("error").startsWith(message))
    }

    @Test fun withoutABoundaryAMissingProviderIsThrown() {
        val error = runCatching {
            show { kiln.generated.logic.m_state.m_theme.useFavorites() }
        }.exceptionOrNull()
        assertTrue(generateSequence(error) { it.cause }.any { it is ContextNotFoundError })
    }

    /** A provider of the host, around the pages of the router: navigation does not replace it. */
    @Test fun aContextReachesThePagesOfTheRouter() {
        val routes = listOf("/" to null, "/next" to "/").map { (path, parent) -> RouteSpec(path, parent, emptyList(), emptyMap(), true) }
        lateinit var router: KilnRouter
        val theme = kiln.generated.logic.m_state.m_theme.ThemeContext
        show {
            router = rememberKilnRouter(routes, Destination("/"))
            KilnProvide(theme, { "host" }) {
                KilnNavDisplay(router) { entry ->
                    BasicText(kilnUi_useContext(theme), Modifier.testTag(entry.destination.to))
                }
            }
        }
        assertEquals("host", text("/"))
        compose.runOnUiThread { router.navigate(Destination("/next")) }
        settle()
        assertEquals("host", text("/next"))
        compose.runOnUiThread { router.back() }
        settle()
        assertEquals("host", text("/"))
    }

    @Test fun theCacheIsOneForTheApplication() {
        show { Screen_Shared() }
        await("left", "items 1")
        await("right", "items 1")
        assertEquals("one request for two readers", 1, lines.count { it == "request" })
        click("publish")
        await("left", "items 2")
        await("right", "items 2")
        assertEquals(2, lines.count { it == "request" })
        click("patch")
        await("left", "patched")
        await("right", "patched")
        click("cached")
        assertEquals("patched true", text("read"))
        click("fetch")
        await("read", "fetched")
        click("prefetch")
        await("read", "prefetched")
        // The answers outlive their readers; `close` drops those nobody reads and leaves the client usable.
        click("hide")
        click("show")
        await("left", "patched")
        assertEquals("fresh: no new request", 2, lines.count { it == "request" })
        click("close")
        assertEquals("patched none", text("read"))
        click("stale")
        await("left", "items 2")
        await("right", "items 2")
        assertEquals(3, lines.count { it == "request" })
    }

    /** A new activity reads the answers of the old one, and the old one is not held. */
    @Test fun theApplicationClientHoldsNoActivity() {
        show { Screen_Shared() }
        await("left", "items 1")
        val client = kilnApplicationQueryClient(compose.activity)
        val old = java.lang.ref.WeakReference(compose.activity)
        show {}
        compose.activityRule.scenario.recreate()
        compose.activityRule.scenario.onActivity { activity ->
            assertTrue(activity !== old.get())
            assertTrue(client === kilnApplicationQueryClient(activity))
            activity.setContent { Screen_Shared() }
        }
        settle()
        await("left", "items 1")
        assertEquals(1, lines.count { it == "request" })
    }

    @Test fun theClientOfTheHostComesFirst() {
        val own = app.kiln.logic.KilnQueryClient()
        own.setQueryData(mutableListOf<Any?>("catalog"), "host")
        show { CompositionLocalProvider(LocalKilnQueryClient provides own) { Screen_Shared() } }
        click("cached")
        assertEquals("host true", text("read"))
    }

    @Test fun queryOptionsNeedNoAnnotation() {
        show { Screen_Options() }
        await("called", "plain 3")
        await("variable", "local")
        await("held", "plain 5")
        await("pages", "plain page 7")
        click("fetch")
        await("read", "plain 9")
        click("hidden")
        await("read", "a none,b default,c d,e none")
        click("load")
        await("read", "plain 1,declared 2,maybe 3,none,nested,one,chosen")
    }

    @Test fun theBodyOfAComponentRunsOnce() {
        show { Screen_Once() }
        val tv = kilnIsTvDevice(compose.activity)
        await("frozen", "a 10 a! title 1 $tv")
        assertEquals("a 10 0", text("live"))
        assertEquals("row 10 10", text("row"))
        await("setups", "1")
        repeat(3) { click("tap") }
        assertEquals("a 13 3", text("live"))
        assertEquals("row 10 13", text("row"))
        // The `let` and the list outlive the re-renders of the component.
        assertEquals("3", text("taps"))
        click("rename")
        assertEquals("b 13 3", text("live"))
        assertEquals("a 10 a! title 1 $tv", text("frozen"))
        assertEquals("if a, tap, tap, tap", text("kept"))
        assertEquals(1, lines.count { it.startsWith("body log") })
        assertEquals("1", text("setups"))
        assertEquals(2, lines.count { it == "picked row" })
    }

    @Test fun whatAComponentReturnsIsChosenOnce() {
        show { Screen_Root() }
        click("flip")
        assertEquals("1", text("on"))
        assertEquals("0", text("choice"))
    }
}
