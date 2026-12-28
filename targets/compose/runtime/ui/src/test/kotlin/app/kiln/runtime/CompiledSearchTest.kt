package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import kiln.generated.logic.m_state.m_searchLog.lines
import kiln.generated.m_screens.m_SearchBadge_2e_tsx.Screen_SearchBadge
import kiln.generated.m_screens.m_SearchItems_2e_tsx.Screen_SearchItems
import kiln.generated.search.contracts.AppNavigation
import kiln.generated.search.contracts.routes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** KILN-75: the project `conformance/search-project`, which Chromium runs in `conformance/search.mjs`. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledSearchTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})
    private lateinit var router: KilnRouter

    @Before fun start() {
        lines.clear()
        kilnResetApplicationQueryClient()
        compose.setContent { screen() }
    }

    private fun show(content: @Composable () -> Unit) {
        screen = content
        settle()
    }

    private fun settle() {
        repeat(3) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun open(url: String) {
        router = KilnRouter(routes, matchRoute(routes, url)!!)
        show { AppNavigation(router) }
    }

    private fun text(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode()
        .config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun all(vararg expected: Pair<String, String>) {
        for ((tag, value) in expected) assertEquals(tag, value, text(tag))
    }

    private fun click(tag: String) {
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    private fun taken(): List<String> = lines.toList().also { lines.clear() }

    private fun back() {
        compose.runOnIdle { router.back() }
        settle()
    }

    @Test fun absentValuesAndHistory() {
        open("/")
        all("from" to "none", "page" to "absent", "inline" to "none", "flag" to "absent", "odd" to "-|-|-|-",
            "hook" to "none", "memo" to "?/absent", "passed" to "absent", "shown" to "none", "slot" to "-",
            "badge-one" to "-")
        taken()
        click("go")
        compose.waitUntil(5_000) { settle(); text("query") == "loaded" }
        all("from" to "home", "id" to "2", "flag" to "no", "badge-items" to "home")
        assertEquals(emptyList<String>(), taken())
        click("next")
        all("from" to "-", "id" to "1.5", "flag" to "yes", "badge-items" to "-")
        back()
        all("from" to "home", "id" to "2", "flag" to "no")
        back()
        all("from" to "none", "page" to "absent")
        compose.runOnIdle { router.forward() }
        settle()
        all("from" to "home", "id" to "2")
    }

    @Test fun addressReplaceAndRestore() {
        open("/?from=%D1%8F+x%26&page=2&flag=false&a-b=1&class=c&object=o&__proto__=p&extra=1")
        all("from" to "я x&", "page" to "2", "flag" to "no", "odd" to "1|c|o|p", "hook" to "я x&", "memo" to "я x&/2",
            "passed" to "[я x&]", "shown" to "4:я x&", "slot" to "я x&", "badge-one" to "я x&")
        // Process death: the saved bytes give the same values.
        val saved = router.saveState()
        router = KilnRouter.restore(routes, matchRoute(routes, "/")!!, saved)
        val restored = router
        show { AppNavigation(restored) }
        all("from" to "я x&", "page" to "2", "odd" to "1|c|o|p")
        taken()
        click("read")
        assertEquals(listOf("click я x&"), taken())
        click("open")
        all("in-dialog" to "я x&")
        click("open")

        click("same")
        all("from" to "again", "page" to "0", "inline" to "0", "flag" to "absent", "odd" to "-|-|-|-",
            "hook" to "again", "memo" to "again/0", "slot" to "again", "shown" to "5:again")
        click("push")
        all("from" to "", "page" to "0", "flag" to "no", "hook" to "", "passed" to "[]", "shown" to "", "badge-one" to "")
        back()
        all("from" to "again", "page" to "0", "flag" to "absent")

        open("/?from=&page=-0&flag=true")
        all("from" to "", "page" to "0", "flag" to "yes", "passed" to "[]")
        open("/?page=1.5")
        all("page" to "1.5")
        for (bad in listOf("/?page=abc", "/?from=a&from=b", "/items?from=x&id=1", "/items?id=1&flag=yes")) {
            assertEquals(bad, null, matchRoute(routes, bad))
        }
    }

    @Test fun aPageWhichIsLeftKeepsItsOwnParameters() {
        open("/card/zero?from=start")
        taken()
        click("other")
        all("key" to "two", "from" to "second")
        assertEquals(listOf("card two second"), taken())
        click("swap")
        all("key" to "three", "from" to "-")
        assertEquals(listOf("card three -"), taken())
        back()
        all("key" to "zero", "from" to "start")
        taken()
        click("leave")
        all("key" to "late", "from" to "later")
        compose.waitUntil(5_000) { settle(); lines.any { it.startsWith("left ") } }
        assertEquals(listOf("left zero start"), taken().filter { it.startsWith("left ") })
        click("home")
        all("from" to "none")
        assertFalse(taken().any { it.startsWith("card") })
    }

    @Test fun outsideAPageTheCurrentEntryIsRead() {
        router = KilnRouter(routes, matchRoute(routes, "/?from=a")!!)
        show {
            CompositionLocalProvider(LocalKilnRouter provides router) { Screen_SearchBadge(tag = "shell") }
        }
        all("badge-shell" to "a")
        compose.runOnIdle { router.navigate(Destination("/", search = mapOf("from" to "b"))) }
        settle()
        all("badge-shell" to "b")
    }

    @Test fun withoutARouterTheValuesAreEmpty() {
        show { Screen_SearchItems() }
        all("from" to "-", "id" to "0", "flag" to "no", "badge-items" to "-")
    }
}
