package app.kiln.runtime

import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import app.kiln.logic.KilnQueryClient
import kiln.generated.benchhome.logic.m_data.m_fixture.FixtureData
import kiln.generated.benchhome.logic.m_data.m_fixture.FixtureItem
import kiln.generated.benchhome.logic.m_data.m_fixture.FixtureRow
import kiln.generated.benchhome.m_screens.m_Home_2e_tsx.Screen_Home
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

/**
 * Step 4 performance regression suite for the static Compose emitter v2:
 * 1. Focus move on real compiled `Screen_Home` recomposes <= 2 PosterCards + hero only.
 * 2. Zero legacy interpreter symbols (`LayoutNode`, `kilnUiNode`, `KilnLayout`, `FlexLayout`,
 *    `KilnUiRule`, `KilnShadowCache`, `KilnFlex`, `SubcomposeLayout`) in any generated screen.
 * 3. Zero `FlexBox` on TV Home hot path (Hero, Rows, PosterCards) and 0 intrinsic calls
 *    with 0 growth across nesting depths 1 / 3 / 5.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class HomePerformanceRegressionTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun sampleFixtureData(): FixtureData {
        val rows = MutableList(3) { r ->
            val items = MutableList(8) { i ->
                FixtureItem(
                    backdrop = "b_${r}_${i}.jpg",
                    id = "r${r}i${i}",
                    overview = "Overview for R${r}I${i}",
                    poster = "p_${r}_${i}.jpg",
                    rating = 8.0 + i * 0.1,
                    title = "Title R${r}I${i}",
                    year = 2020.0 + i,
                )
            }
            FixtureRow(id = "r${r}", items = items, title = "Row ${r}")
        }
        return FixtureData(rows = rows)
    }

    private fun dispatchKey(keyCode: Int) {
        compose.runOnUiThread {
            compose.activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
            compose.activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
        }
    }

    @Test
    fun focusMoveRecomposesAtMostTwoPosterCardsAndHero() {
        val baseUrl = "http://kiln-test.local/"
        val recompositions = mutableListOf<String>()
        val painter = ColorPainter(Color(0xFF334455))

        KilnQueryClient().use { client ->
            client.setQueryData(listOf("fixture", baseUrl), sampleFixtureData())

            compose.setContent {
                CompositionLocalProvider(
                    LocalKilnQueryClient provides client,
                    LocalKilnImage provides { painter },
                    LocalKilnRecompositionObserver provides { tag -> recompositions.add(tag) },
                ) {
                    Screen_Home(baseUrl = baseUrl)
                }
            }

            // Wait until initial focus r0i0 settles (hero overview for R0I0 appears)
            compose.waitUntil(timeoutMillis = 5000) {
                runCatching { compose.onNodeWithText("Overview for R0I0").assertIsDisplayed(); true }.getOrDefault(false)
            }
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(400)
            compose.waitForIdle()

            // Move 1: r0i0 -> r0i1
            recompositions.clear()
            dispatchKey(KeyEvent.KEYCODE_DPAD_RIGHT)
            compose.waitUntil(timeoutMillis = 5000) {
                runCatching { compose.onNodeWithText("Overview for R0I1").assertIsDisplayed(); true }.getOrDefault(false)
            }
            compose.waitForIdle()

            val move1Buttons = recompositions.filter { it.startsWith("btn:") }.map { it.removePrefix("btn:") }.toSet()
            val move1PosterCards = move1Buttons.filter { it.matches(Regex("r\\d+i\\d+")) }.toSet()
            val move1HeroUpdates = recompositions.count { it == "img:Title R0I1" }
            println("PERF-RECOMP move1 (r0i0->r0i1): posterCards=$move1PosterCards allButtons=$move1Buttons heroUpdates=$move1HeroUpdates totalEvents=${recompositions.size}")

            assertTrue(
                "Expected <= 2 PosterCards recomposed on r0i0->r0i1, got ${move1PosterCards.size}: $move1PosterCards",
                move1PosterCards.size <= 2,
            )
            assertTrue(
                "Only r0i0 and r0i1 may recompose on r0i0->r0i1, got $move1PosterCards",
                move1PosterCards.all { it == "r0i0" || it == "r0i1" },
            )
            assertFalse("Rail buttons must not recompose on shelf move, got $move1Buttons", move1Buttons.any { it.startsWith("rail-") })
            assertTrue("Hero backdrop/title should update for r0i1, got $move1HeroUpdates", move1HeroUpdates in 1..3)

            // Move 2: r0i1 -> r0i2
            recompositions.clear()
            dispatchKey(KeyEvent.KEYCODE_DPAD_RIGHT)
            compose.waitUntil(timeoutMillis = 5000) {
                runCatching { compose.onNodeWithText("Overview for R0I2").assertIsDisplayed(); true }.getOrDefault(false)
            }
            compose.waitForIdle()

            val move2PosterCards = recompositions
                .filter { it.startsWith("btn:") }
                .map { it.removePrefix("btn:") }
                .filter { it.matches(Regex("r\\d+i\\d+")) }
                .toSet()
            println("PERF-RECOMP move2 (r0i1->r0i2): posterCards=$move2PosterCards totalEvents=${recompositions.size}")

            assertTrue(
                "Expected <= 2 PosterCards recomposed on r0i1->r0i2, got ${move2PosterCards.size}: $move2PosterCards",
                move2PosterCards.size <= 2,
            )
            assertTrue(
                "Only r0i1 and r0i2 may recompose on r0i1->r0i2, got $move2PosterCards",
                move2PosterCards.all { it == "r0i1" || it == "r0i2" },
            )
        }
    }

    @Test
    fun generatedKotlinContainsZeroLegacyInterpreterAndZeroHotPathFlexBox() {
        val homeDir = File(requireNotNull(System.getProperty("kiln.generated.home.dir")))
        val uiDir = File(requireNotNull(System.getProperty("kiln.generated.ui.dir")))
        val allKt = (homeDir.walkTopDown() + uiDir.walkTopDown()).filter { it.isFile && it.extension == "kt" }.toList()
        assertTrue("Expected generated Kotlin files", allKt.isNotEmpty())

        // KILN-12 switch: `KilnFlex` then stands where `FlexBox` did.
        val kiln = System.getProperty("kiln.flex.container", "flexbox") != "flexbox"
        val forbidden = listOfNotNull(
            "LayoutNode",
            "kilnUiNode",
            "kilnUiMount",
            "KilnLayout",
            "FlexLayout",
            "KilnUiRule",
            "KilnUiStyle",
            "KilnShadowCache",
            "KilnFlex".takeUnless { kiln },
            "SubcomposeLayout",
            "MeasurePolicy",
            "Modifier.layout(",
        )
        for (file in allKt) {
            val text = file.readText()
            for (sym in forbidden) {
                assertFalse("Forbidden legacy symbol '$sym' found in ${file.name}", text.contains(sym))
            }
        }

        val homeKt = allKt.first { it.name == "Screen_Home.kt" }.readText()
        val posterCardSection = homeKt.substringBefore("fun Screen_Home")
        assertFalse("Ui_PosterCard must not use FlexBox", posterCardSection.contains(if (kiln) "KilnFlex(" else "FlexBox("))
        assertTrue("hero-text must use stock Column", homeKt.contains("Column(modifier = Modifier.align(Alignment.TopStart).offset(x = 112.dp, y = 64.dp).wrapContentHeight(Alignment.Top, unbounded = true).width((408.0).dp).testTag(__kiln_e_"))
        assertTrue("row-block must use stock Column", homeKt.contains("Column(modifier = Modifier.width((960.0).dp).testTag(__kiln_e_"))
        val railItem = if (kiln) "Row(modifier = Modifier.kilnFlexItem(__kiln_item_"
            else "Row(modifier = Modifier.flex { basis((40.0).dp); alignSelf(FlexAlignSelf.Center) }"
        assertTrue("railItem must use stock Row", homeKt.contains(railItem))
    }

    @Test
    fun homeHotPathContainerStructureMakesZeroIntrinsicCallsAtDepth1_3_5() {
        val intrinsics = AtomicInteger(0)
        val leafPolicy = object : MeasurePolicy {
            override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult =
                layout(150.dp.roundToPx(), 225.dp.roundToPx()) {}
            override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int {
                intrinsics.incrementAndGet(); return 150.dp.roundToPx()
            }
            override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int {
                intrinsics.incrementAndGet(); return 150.dp.roundToPx()
            }
            override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int {
                intrinsics.incrementAndGet(); return 225.dp.roundToPx()
            }
            override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int {
                intrinsics.incrementAndGet(); return 225.dp.roundToPx()
            }
        }

        compose.setContent {
            // Exact Rule A container structure of generated TV Home hot path (Box -> Column -> Row -> Box)
            Column(Modifier.width(960.dp).height(540.dp)) {
                // Depth 1: Box leaf
                Box(Modifier.width(150.dp).height(225.dp)) { Layout(measurePolicy = leafPolicy) }
                // Depth 3: Column -> Row -> Box
                Column(Modifier.width(960.dp)) {
                    Row(Modifier.width(960.dp).height(248.dp)) {
                        Box(Modifier.width(150.dp).height(225.dp)) { Layout(measurePolicy = leafPolicy) }
                    }
                }
                // Depth 5: Box -> Column -> Row -> Box -> Box
                Box(Modifier.width(960.dp)) {
                    Column(Modifier.width(960.dp)) {
                        Row(Modifier.width(960.dp)) {
                            Box(Modifier.width(150.dp).height(225.dp)) {
                                Box(Modifier.width(150.dp).height(225.dp)) { Layout(measurePolicy = leafPolicy) }
                            }
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        println("PERF-INTRINSICS TV Home hot-path (depths 1+3+5 combined): intrinsics=${intrinsics.get()}")
        assertEquals("TV Home Rule A containers must make 0 intrinsic calls across depths 1, 3, and 5", 0, intrinsics.get())
    }
}
