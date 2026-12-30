package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Composer
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.CompositionTracer
import androidx.compose.runtime.InternalComposeTracingApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import java.io.File
import java.time.Duration
import kiln.generated.granularity.contracts.AppNavigation
import kiln.generated.granularity.contracts.routes
import kiln.generated.granularity.contracts.setLocale
import kiln.generated.logic.m_state.m_audit85.events
import kiln.generated.logic.m_state.m_audit85.setModuleValue
import kiln.generated.logic.m_state.m_audit85.setRootMode
import kiln.generated.logic.m_state.m_hookAudit.resetHookAuditState
import kiln.generated.logic.m_state.m_keepAudit.resetKeepAudit
import kiln.generated.logic.m_state.m_keepAudit.resetLifeAudit
import kiln.generated.m_screens.m_BoundaryAudit_2e_tsx.Screen_BoundaryAudit
import kiln.generated.m_screens.m_BoundaryAudit_2e_tsx.Screen_BoundaryRows
import kiln.generated.m_screens.m_BoundaryAudit_2e_tsx.Screen_ConditionAudit
import kiln.generated.m_screens.m_BoundaryAudit_2e_tsx.Screen_SteadyAudit
import kiln.generated.m_screens.m_BoundaryAudit_2e_tsx.Screen_SteadyRows
import kiln.generated.m_screens.m_HookAudit_2e_tsx.Screen_LanguageListAudit
import kiln.generated.m_screens.m_HookAudit_2e_tsx.Screen_PropQueryAudit
import kiln.generated.m_screens.m_HookAudit_2e_tsx.Screen_QueryAudit
import kiln.generated.m_screens.m_IdentityAudit_2e_tsx.Screen_IdentityAudit
import kiln.generated.m_screens.m_KeepAudit_2e_tsx.Screen_KeepAudit
import kiln.generated.m_screens.m_LifeAudit_2e_tsx.Screen_LifeAudit
import kiln.generated.m_screens.m_ListAudit_2e_tsx.Screen_ListAudit
import kiln.generated.m_screens.m_ListAudit_2e_tsx.Screen_ScrollAudit
import kiln.generated.m_screens.m_ListAudit_2e_tsx.Screen_ShelfAudit
import kiln.generated.m_screens.m_PriceAudit_2e_tsx.Screen_PriceAudit
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoActiveChild
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoStretch
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoOffset
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoTv
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoDepth
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoClearBorder
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoBorder
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoActiveRoot
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoFocusChild
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoFocusRoot
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoFvChild
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoFvRoot
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoHoverChild
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoHoverRoot
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoMixed
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoNone
import kiln.generated.m_screens.m_PseudoAudit_2e_tsx.Screen_PseudoSame
import kiln.generated.m_screens.m_ReadAudit_2e_tsx.Screen_DerivedAudit
import kiln.generated.m_screens.m_ReadAudit_2e_tsx.Screen_MotionAudit
import kiln.generated.m_screens.m_ReadAudit_2e_tsx.Screen_ReadAudit
import kiln.generated.m_screens.m_ReadAudit_2e_tsx.Ui_EnvironmentAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeChildAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeFocusAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeInkAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeListAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeParentAudit
import kiln.generated.m_screens.m_SizeAudit_2e_tsx.Screen_SizeSidesAudit
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@OptIn(InternalComposeTracingApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledGranularityTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})
    private var serial by mutableStateOf(0)
    private var width by mutableStateOf(960)
    private var reduced by mutableStateOf(false)
    private val window = object : WindowInfo {
        override val isWindowFocused = true
        override val containerSize: IntSize get() = IntSize(width, 540)
        override val containerDpSize: DpSize get() = DpSize(width.dp, 540.dp)
    }

    private fun settle() = repeat(3) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)
    private fun click(tag: String) = node(tag).performSemanticsAction(SemanticsActions.OnClick)
    private fun text(tag: String) = node(tag).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun select(name: String, routed: Boolean): @Composable () -> Unit {
        if (routed) {
            val router = KilnRouter(routes, matchRoute(routes, "/?from=a")!!)
            return { AppNavigation(router) }
        }
        return when (name) {
            "IdentityAudit" -> { { Screen_IdentityAudit() } }
            "ReadAudit" -> { { Screen_ReadAudit() } }
            "KeepAudit" -> { { Screen_KeepAudit() } }
            "LifeAudit" -> { { Screen_LifeAudit() } }
            "MotionAudit" -> { { Screen_MotionAudit() } }
            "DerivedAudit" -> { { Screen_DerivedAudit() } }
            "BoundaryAudit" -> { { Screen_BoundaryAudit() } }
            "ConditionAudit" -> { { Screen_ConditionAudit() } }
            "SteadyAudit" -> { { Screen_SteadyAudit() } }
            "SteadyRows" -> { { Screen_SteadyRows() } }
            "BoundaryRows" -> { { Screen_BoundaryRows() } }
            "SizeChildAudit" -> { { Screen_SizeChildAudit() } }
            "SizeParentAudit" -> { { Screen_SizeParentAudit() } }
            "SizeSidesAudit" -> { { Screen_SizeSidesAudit() } }
            "SizeListAudit" -> { { Screen_SizeListAudit() } }
            "SizeInkAudit" -> { { Screen_SizeInkAudit() } }
            "SizeFocusAudit" -> { { Screen_SizeFocusAudit() } }
            "ListAudit" -> { { Screen_ListAudit() } }
            "ShelfAudit" -> { { Screen_ShelfAudit() } }
            "ScrollAudit" -> { { Screen_ScrollAudit() } }
            "EnvironmentAudit" -> { { Ui_EnvironmentAudit() } }
            "QueryAudit" -> { { Screen_QueryAudit() } }
            "LanguageListAudit" -> { { Screen_LanguageListAudit() } }
            "PropQueryAudit" -> { { Screen_PropQueryAudit() } }
            "PseudoNone" -> { { Screen_PseudoNone() } }
            "PseudoFvRoot" -> { { Screen_PseudoFvRoot() } }
            "PseudoFvChild" -> { { Screen_PseudoFvChild() } }
            "PseudoFocusRoot" -> { { Screen_PseudoFocusRoot() } }
            "PseudoFocusChild" -> { { Screen_PseudoFocusChild() } }
            "PseudoHoverRoot" -> { { Screen_PseudoHoverRoot() } }
            "PseudoHoverChild" -> { { Screen_PseudoHoverChild() } }
            "PseudoActiveRoot" -> { { Screen_PseudoActiveRoot() } }
            "PseudoActiveChild" -> { { Screen_PseudoActiveChild() } }
            "PseudoMixed" -> { { Screen_PseudoMixed() } }
            "PseudoSame" -> { { Screen_PseudoSame() } }
            "PseudoBorder" -> { { Screen_PseudoBorder() } }
            "PseudoClearBorder" -> { { Screen_PseudoClearBorder() } }
            "PseudoDepth" -> { { Screen_PseudoDepth() } }
            "PseudoTv" -> { { Screen_PseudoTv() } }
            "PseudoOffset" -> { { Screen_PseudoOffset() } }
            "PseudoStretch" -> { { Screen_PseudoStretch() } }
            else -> error("Unknown screen $name")
        }
    }

    @Test fun countsMatchTheAudit() {
        val cases = JSONObject(File(requireNotNull(System.getProperty("kiln.layout.fixtures")), "granularity.json").readText())
        val compositions = mutableMapOf<String, Int>()
        val function = Regex("""\.(Ui\d*_|Page_|Screen_)(\w+) \(""")
        val runtime = Regex("""\.(KilnScope|KilnVirtualList|rememberKilnFloatTransition) \(""")
        val failures = mutableListOf<String>()
        Composer.setTracer(object : CompositionTracer {
            override fun traceEventStart(key: Int, dirty1: Int, dirty2: Int, info: String) {
                val name = function.find(info)?.groupValues?.get(2)
                    ?: runtime.find(info)?.groupValues?.get(1) ?: return
                compositions.merge("compose.$name", 1, Int::plus)
            }
            override fun traceEventEnd() {}
            override fun isTraceInProgress() = true
        })
        try {
            compose.setContent {
                CompositionLocalProvider(LocalWindowInfo provides window, LocalKilnReducedMotion provides reduced) {
                    key(serial) { screen() }
                }
            }
            for (name in cases.keys()) {
                val test = cases.getJSONObject(name)
                val action = test.getString("action")
                compose.runOnIdle {
                    screen = {}
                    serial++
                }
                settle()
                compose.runOnIdle {
                    compositions.clear()
                    events.clear()
                    kilnResetApplicationQueryClient()
                    resetHookAuditState()
                    resetKeepAudit()
                    resetLifeAudit()
                    setRootMode(test.getBoolean("root"))
                    setModuleValue(0.0)
                    setLocale("ru")
                    width = 960
                    reduced = false
                    screen = select(test.getString("screen"), test.optBoolean("routed"))
                }
                settle()
                val ready = test.getString("ready")
                node(ready).assertExists()
                if (test.has("initialText")) {
                    val expectedInit = test.getJSONObject("initialText")
                    for (tag in expectedInit.keys()) {
                        val expectedVal = expectedInit.getString(tag)
                        compose.waitUntil(5_000) { settle(); runCatching { text(tag) == expectedVal }.getOrDefault(false) }
                    }
                    settle()
                }
                val found = sortedMapOf<String, Int>()
                fun collect(prefix: String = "", keep: Boolean = true) {
                    compose.runOnIdle {
                        if (keep) {
                            events.forEach { found.merge(prefix + it, 1, Int::plus) }
                            compositions.forEach { (key, count) -> found.merge(prefix + key, count, Int::plus) }
                        }
                        events.clear()
                        compositions.clear()
                    }
                }
                if (action != "mount") collect(keep = false)
                when (action) {
                    "mount" -> Unit
                    "language" -> compose.runOnIdle { setLocale("en") }
                    "width" -> compose.runOnIdle { width = 540 }
                    "reduced" -> compose.runOnIdle { reduced = true }
                    // KILN-91: two steps, counted apart, as the pseudo-class table of the KILN-85 audit does.
                    "focus", "hover" -> listOf("1." to "first", "2." to "second").forEach { (step, tag) ->
                        if (action == "focus") node(tag).performSemanticsAction(SemanticsActions.RequestFocus)
                        else node(tag).performMouseInput { moveTo(center) }
                        settle()
                        collect(step)
                    }
                    "press" -> {
                        node("first").performMouseInput { moveTo(center) }
                        settle()
                        collect(keep = false)
                        node("first").performMouseInput { press() }
                        settle()
                        collect("1.")
                        node("first").performMouseInput { release() }
                        settle()
                        collect("2.")
                    }
                    "scroll" -> node("scroll").performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 32f) }
                    "frames" -> {
                        compose.mainClock.autoAdvance = false
                        try {
                            if (test.optBoolean("focus")) node("motion").performSemanticsAction(SemanticsActions.RequestFocus)
                            else click("motion")
                            compose.mainClock.advanceTimeByFrame()
                            compose.waitForIdle()
                            collect()
                            for (frame in 1..6) {
                                compose.mainClock.advanceTimeByFrame()
                                compose.waitForIdle()
                                collect("frame.$frame.")
                            }
                            val moving = node("moving-width").fetchSemanticsNode().size.width
                            if (test.optBoolean("still")) assertEquals(name, 60, moving)
                            else assertTrue("$name: width in the transition: $moving", moving in 61..99)
                        } finally {
                            // Finish the transition after the last measured frame.
                            compose.mainClock.autoAdvance = true
                        }
                    }
                    // Several clicks in one action run one after another.
                    else -> action.split(" ").forEach { click(it); settle() }
                }
                settle()
                if (test.has("waitText")) {
                    val expectedWait = test.getJSONObject("waitText")
                    for (tag in expectedWait.keys()) {
                        val expectedVal = expectedWait.getString(tag)
                        compose.waitUntil(5_000) { settle(); runCatching { text(tag) == expectedVal }.getOrDefault(false) }
                    }
                    settle()
                }
                collect(keep = action != "frames")
                if (test.has("text")) assertEquals(name, test.getString("text"), text(ready))
                if (action == "language" && test.getString("screen") == "EnvironmentAudit") assertEquals(name, "Row 1", text("language"))
                if (action == "width") assertEquals(name, "compact", text("window-class"))
                if (action == "scroll") node("scroll-c").assertExists()
                println("KILN-85 compose $name ${JSONObject(found as Map<*, *>)}")
                val expectedJson = test.getJSONObject("now").getJSONObject("compose")
                val expected = expectedJson.keys().asSequence().associateWith { expectedJson.getInt(it) }
                if (expected != found) failures += "$name expected $expected, got $found"
            }
        } finally {
            Composer.setTracer(null)
        }
        assertEquals(failures.joinToString("\n"), 0, failures.size)
    }

    @Test fun priceOfCreatingCards() {
        val cards = mutableListOf<Long>()
        val timings = mutableMapOf<String, MutableList<Long>>()
        val stack = ArrayDeque<Pair<String, Long>>()
        val cardName = ".Ui_PriceCard ("
        val reached = listOf("rememberUpdatedState", "rememberKilnFloatTransition", "KilnScope", "useTranslation")
        fun median(samples: List<Long>) = samples.sorted()[samples.size / 2]

        compose.setContent { Screen_PriceAudit() }
        settle()
        Composer.setTracer(object : CompositionTracer {
            override fun isTraceInProgress() = true
            override fun traceEventStart(key: Int, dirty1: Int, dirty2: Int, info: String) {
                if (stack.isEmpty() && !info.contains(cardName)) return
                val label = if (stack.isEmpty()) "card" else reached.firstOrNull { info.contains(".$it (") } ?: ""
                stack.addLast(label to System.nanoTime())
            }
            override fun traceEventEnd() {
                val (label, start) = stack.removeLastOrNull() ?: return
                val elapsed = System.nanoTime() - start
                if (label == "card") cards += elapsed
                else if (label.isNotEmpty()) timings.getOrPut(label) { mutableListOf() } += elapsed
            }
        })
        try {
            repeat(8) { round ->
                click("create")
                settle()
                val modifiers = node("price-1").fetchSemanticsNode().layoutInfo.getModifierInfo()
                val nodeElements = modifiers.count { it.modifier is ModifierNodeElement<*> }
                assertEquals("cards mounted per round", 12, cards.size)
                println("KILN-85 price round=$round card-ns=${median(cards)} " +
                    "root-modifiers=${modifiers.size} root-node-elements=$nodeElements " +
                    timings.entries.sortedBy { it.key }.joinToString(" ") { (label, times) ->
                        "$label=${times.size}/${median(times)}ns"
                    })
                cards.clear()
                timings.clear()
                click("clear")
                settle()
                node("price-1").assertDoesNotExist()
            }
        } finally {
            Composer.setTracer(null)
        }
    }
}
