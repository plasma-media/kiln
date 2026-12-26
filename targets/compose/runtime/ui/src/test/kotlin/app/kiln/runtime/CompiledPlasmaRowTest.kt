package app.kiln.runtime

import android.content.pm.PackageManager
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.kilnSetTimerDispatcher
import app.kiln.logic.kilnResetTimerDispatcher
import kotlinx.coroutines.test.StandardTestDispatcher
import kiln.generated.benchplasma.logic.m_data.m_fixture.T_FixtureData as FixtureData
import kiln.generated.benchplasma.logic.m_data.m_fixture.T_FixtureItem as FixtureItem
import kiln.generated.benchplasma.logic.m_data.m_fixture.T_FixtureRow as FixtureRow
import kiln.generated.benchplasma.m_screens.m_Home_2e_tsx.Screen_Home
import kotlin.math.abs
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * KILN-23: the media row of the compiled Plasma prototype, frame by frame with a manual clock. The
 * card which lost focus shrinks only after the row has come to the new one.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class CompiledPlasmaRowTest {
    /** Timers of the screen run on the clock of the test, as its frames do. */
    private val time = StandardTestDispatcher()
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>(effectContext = time)

    private val client = KilnQueryClient()
    private var shown by mutableStateOf(true)
    /** The picture which the host does not have yet, and every card and image composed. */
    private var late = "-"
    private var arrived by mutableStateOf(false)
    private val composed = mutableListOf<String>()

    private fun home(count: Int = 14) {
        shadowOf(RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature(PackageManager.FEATURE_LEANBACK, true)
        val rows = MutableList(2) { r ->
            val items = MutableList(count) { i ->
                FixtureItem(
                    backdrop = "b_${r}_$i.jpg", id = "r${r}i$i", overview = "Overview $r $i",
                    poster = "p_${r}_$i.jpg", rating = 8.0, title = "Title R${r}I$i", year = 2020.0,
                )
            }
            FixtureRow(id = "r$r", items = items, title = "Row $r")
        }
        val baseUrl = "http://kiln-test.local/"
        client.setQueryData(listOf("fixture", baseUrl), FixtureData(rows = rows))
        kilnSetTimerDispatcher(time)
        val painter = ColorPainter(Color(0xFF334455))
        compose.setContent {
            CompositionLocalProvider(
                LocalKilnQueryClient provides client,
                LocalKilnImage provides { src -> painter.takeUnless { src.endsWith(late) && !arrived } },
                LocalKilnRecompositionObserver provides { composed.add(it) },
            ) {
                if (shown) Screen_Home(baseUrl = baseUrl)
            }
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        advance(3000)
        assertEquals("r0i0 opens", 309f, width("r0i0"), 0.5f)
    }

    @After fun close() {
        kilnResetTimerDispatcher()
        client.close()
    }

    private fun advance(ms: Long) {
        repeat((ms / 16).toInt()) {
            compose.mainClock.advanceTimeByFrame()
            compose.waitForIdle()
        }
    }

    private fun key(code: Int) {
        compose.runOnUiThread {
            compose.activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
            compose.activity.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        }
    }
    private fun pressRight() = key(KeyEvent.KEYCODE_DPAD_RIGHT)
    private fun pressLeft() = key(KeyEvent.KEYCODE_DPAD_LEFT)

    private fun node(tag: String): SemanticsNode? =
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().singleOrNull()
    private fun x(tag: String) = node(tag)!!.positionInRoot.x
    private fun width(tag: String) = node(tag)!!.size.width.toFloat()
    private fun focused(tag: String) = node(tag)!!.config.getOrNull(SemanticsProperties.Focused) == true

    /** The poster of a card; the hero image has the same description and is much wider. */
    private fun image(row: Int, item: Int): Float =
        compose.onAllNodes(hasContentDescription("Title R${row}I$item"), useUnmergedTree = true)
            .fetchSemanticsNodes().map { it.size.width.toFloat() }.single { it < 400f }

    /** Open layers of cards: each caption has its own rating badge, and so does the hero. */
    private fun layers() =
        compose.onAllNodes(hasText("TMDB"), useUnmergedTree = true).fetchSemanticsNodes().size - 1

    private fun <T> frames(count: Int = 75, read: () -> T): List<T> = List(count) {
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()
        read()
    }

    /** The first frame from which the value does not change any more. */
    private fun settled(values: List<Float>) = values.indexOfLast { abs(it - values.last()) > 0.5f } + 1
    private fun shrinksAt(sizes: List<Float>, full: Float) = sizes.indexOfFirst { it < full - 0.5f }

    private fun assertArrives(name: String, places: List<Float>, from: Float) {
        val all = listOf(from) + places
        val direction = if (places.last() >= from) 1f else -1f
        assertTrue("$name is not monotonic: $all", all.zipWithNext().all { (a, b) -> (b - a) * direction >= -1f })
        assertTrue("$name overshoots: $all", all.all { (it - places.last()) * direction <= 1f })
    }

    private fun walk(to: Int) = repeat(to) {
        pressRight()
        advance(100)
    }

    /** Moves from the open card `from` to its neighbour and checks every frame. */
    private fun move(from: Int, to: Int) {
        val old = "r0i$from"
        val new = "r0i$to"
        assertEquals(309f, width(old), 0.5f)
        assertEquals(299f, image(0, from), 0.5f)
        val start = x(new)
        if (to > from) pressRight() else pressLeft()
        val seen = frames { listOf(x(new), width(old), image(0, from), layers().toFloat()) }
        assertTrue(focused(new))
        val places = seen.map { it[0] }
        val arrival = settled(places)
        val shrink = shrinksAt(seen.map { it[1] }, 309f)
        println("KILN-23 $old->$new: place $start->${places.last()}, arrives at frame $arrival, shrinks at frame $shrink")
        println("KILN-23 x=${places.take(shrink.coerceAtLeast(0) + 16)}")
        println("KILN-23 old=${seen.map { it[1] }.take(shrink.coerceAtLeast(0) + 16)}")
        assertArrives("$old->$new", places, start)
        assertTrue("$old shrinks at frame $shrink, $new arrives at $arrival", shrink >= arrival)
        // Android waits 300 ms, 19 frames, and a transition shows its first step a few frames later.
        assertTrue("$old shrinks at frame $shrink, later than the 300 ms of Android", shrink <= 25)
        assertEquals("poster shrinks with the card", shrink, shrinksAt(seen.map { it[2] }, 299f))
        assertEquals(122f, seen.last()[1], 0.5f)
        assertEquals(112f, seen.last()[2], 0.5f)
        // The new card mounts its layer, hidden. The layer of the old one leaves in composition, and
        // a Compose transition moves its first pixel three frames after that.
        assertTrue("layers: ${seen.map { it[3] }}", seen.take(shrink - 3).all { it[3] == 2f })
        assertEquals("one layer is left", 1f, seen.last()[3], 0f)
    }

    @Test fun rightwards() {
        home()
        walk(2)
        advance(3000)
        move(2, 3)
    }

    @Test fun leftwards() {
        home()
        walk(5)
        advance(3000)
        move(5, 4)
    }

    @Test fun lastCardOfTheRow() {
        home()
        walk(12)
        advance(3000)
        move(12, 13)
    }

    /**
     * Not a matter of the delay, only recorded: with ten cards the old one, to the right of the new,
     * leaves too little content for it to stay at the start, and the list moves it back.
     */
    @Test fun leftNearTheEndOfARow() {
        home(10)
        walk(5)
        advance(3000)
        val start = x("r0i4")
        pressLeft()
        val seen = frames { x("r0i4") }
        println("KILN-23 left near the end: $start -> ${seen.distinct()}")
        assertArrives("left near the end", seen, start)
        assertEquals(175f, seen.last(), 1f)
    }

    @Test fun threeRightsEvery100ms() {
        home()
        walk(2)
        advance(3000)
        val places = mutableListOf<Float>()
        val old = mutableListOf<Float>()
        val others = mutableListOf<Float>()
        val start = x("r0i5")
        var most = 0
        val read = {
            places += x("r0i5")
            old += node("r0i2")?.let { width("r0i2") } ?: 122f
            others += maxOf(width("r0i3"), width("r0i4"))
            most = maxOf(most, layers())
        }
        repeat(3) {
            pressRight()
            frames(if (it == 2) 75 else 6, read)
        }
        println("KILN-23 three rights: arrives at ${settled(places)}, shrinks at ${shrinksAt(old, 309f)}, layers $most")
        assertArrives("three rights", places, start)
        // The old card has left the row's viewport: it is closed, but no longer measured.
        val shrink = shrinksAt(old, 309f)
        assertTrue("old shrinks at $shrink, arrives at ${settled(places)}: $old", shrink == -1 || shrink >= settled(places))
        assertTrue("cards passed by do not change: $others", others.all { abs(it - 122f) <= 0.5f })
        assertTrue("$most layers", most <= 2)
        // Off screen the card is not measured; walking back, it is closed, and opens again.
        repeat(3) {
            pressLeft()
            advance(100)
        }
        assertEquals(122f, width("r0i2"), 0.5f)
        advance(3000)
        assertEquals(309f, width("r0i2"), 0.5f)
    }

    /** Leftwards the old card stays on screen: every next move starts its wait anew. */
    @Test fun threeLeftsEvery100ms() {
        home()
        walk(5)
        advance(3000)
        val places = mutableListOf<Float>()
        val old = mutableListOf<Float>()
        val start = x("r0i2")
        val read = {
            places += x("r0i2")
            old += width("r0i5")
        }
        repeat(3) {
            pressLeft()
            frames(if (it == 2) 75 else 6, read)
        }
        println("KILN-23 three lefts: arrives at ${settled(places)}, shrinks at ${shrinksAt(old, 309f)}")
        assertArrives("three lefts", places, start)
        assertTrue("old shrinks at ${shrinksAt(old, 309f)}, arrives at ${settled(places)}: $old", shrinksAt(old, 309f) >= settled(places))
        // The last move is at frame 12; the 300 ms of Android are 19 frames more.
        assertTrue("shrinks at ${shrinksAt(old, 309f)}", shrinksAt(old, 309f) >= 30)
    }

    @Test fun returnDuringTheWait() {
        home()
        walk(2)
        advance(3000)
        pressRight()
        val read = { listOf(width("r0i2"), image(0, 2)) }
        val away = frames(6, read)
        pressLeft()
        val back = frames(120, read)
        assertTrue("never collapses: ${away + back}", (away + back).all { it == listOf(309f, 299f) })
        assertEquals(122f, width("r0i3"), 0.5f)
        assertEquals(1, layers())
    }

    @Test fun downIntoAnotherRow() {
        home()
        walk(2)
        advance(3000)
        val start = x("r1i0")
        key(KeyEvent.KEYCODE_DPAD_DOWN)
        val seen = frames { (node("r0i2")?.let { width("r0i2") }) to x("r1i0") }
        assertTrue(focused("r1i0"))
        println("KILN-23 down: x $start->${seen.last().second}, old=${seen.map { it.first }}")
        // The row above leaves the screen; while it is there its card does not change under the move.
        val shrink = seen.indexOfFirst { it.first != null && it.first!! < 308.5f }
        assertTrue("shrinks at $shrink", shrink == -1 || shrink >= 18)
    }

    @Test fun leavingDuringTheWait() {
        home()
        walk(2)
        advance(3000)
        pressRight()
        advance(100)
        shown = false
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertEquals(null, node("r0i2"))
    }

    /** The growing card stays inside the trailing edge: it moves with its growth, in the same frame. */
    @Test fun growthAtTheRightEdge() {
        home()
        walk(13)
        val seen = frames(150) { x("r0i13") + width("r0i13") }
        assertTrue("past the right edge: $seen", seen.all { it <= 960f - 43f + 1f })
        assertEquals(309f, width("r0i13"), 0.5f)
    }

    /** A poster fades in by the signal of its own card: the neighbours are not composed again. */
    @Test fun aLoadedPosterComposesItsCardOnly() {
        late = "p_1_2.jpg"
        home()
        composed.clear()
        compose.runOnUiThread { arrived = true; Snapshot.sendApplyNotifications() }
        advance(400)
        assertTrue("it has loaded: $composed", composed.any { it.contains("Title R1I2") })
        val others = composed.filterNot { it.contains("Title R1I2") || it.contains("r1i2") }
        assertEquals("composed besides the card: $composed", emptyList<String>(), others)
    }
}
