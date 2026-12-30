package app.kiln.runtime

import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import kotlin.math.exp
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.MotionDurationScale
import androidx.compose.foundation.layout.Column
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-88: one press of the D-pad is one animation of a vertical list with `scroll-behavior: smooth`,
 * position by position in frames of 16 ms of the test clock.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnSmoothScrollTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val ids = (0 until 12).map { "i$it" }
    private val registry = KilnVirtualListRegistry()
    private var heights: (Int) -> Int = { 544 }
    private var host: KilnUiFocus? = null
    private var present by mutableStateOf(true)
    private var compositions = 0
    /** What a growing row has added to its height. */
    private val grown = mutableMapOf<Int, Int>()

    private fun show(
        snapType: String? = null,
        align: KilnSnapAlign = KilnSnapAlign.None,
        padding: Int = 0,
        grows: Boolean = false,
        widens: Boolean = false,
    ) {
        if (widens) compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    host = LocalKilnUiFocus.current
                    KilnFocusGroupHost(id = "g", targets = ids, listId = "l", initialFocus = "i0")
                    if (present) KilnVirtualList(
                        items = ids, keyed = { it }, direction = "vertical",
                        overscan = 0.0, prefetch = 0.0, id = "l", smoothScroll = true,
                        scrollSnapType = snapType, scrollPadding = PaddingValues(vertical = padding.dp),
                        modifier = Modifier.width(500.dp).height(488.dp),
                    ) { item, index ->
                        SideEffect { compositions++ }
                        val row = index().toInt()
                        val own = heights(index().toInt())
                        var focused by remember { mutableStateOf(false) }
                        var extra by remember { mutableStateOf(0) }
                        if (grows) androidx.compose.runtime.LaunchedEffect(focused) {
                            while (focused && extra < 40) {
                                androidx.compose.runtime.withFrameNanos { }
                                extra += 4
                                grown[row] = extra
                            }
                        }
                        if (widens) androidx.compose.runtime.LaunchedEffect(focused) {
                            while (focused && extra < 100) {
                                androidx.compose.runtime.withFrameNanos { }
                                extra += 1
                            }
                        }
                        Box(Modifier.kilnSnapArea(align)) {
                            Box(
                                Modifier.size((300 + if (widens) extra else 0).dp, (own + if (grows) extra else 0).dp).onFocusChanged { focused = it.hasFocus }
                                    .kilnRevealResized().kilnButton(id = item(), title = item()),
                            )
                        }
                    }
                }
            }
        }
        if (widens) {
            // The card goes on growing: the screen is never idle.
            compose.mainClock.autoAdvance = false
            frames(5)
        } else {
            compose.waitForIdle()
            compose.mainClock.autoAdvance = false
        }
    }

    private val state get() = registry.lists.getValue("l").state

    /** Pixels scrolled from the start of the list. */
    private fun position(): Int = (0 until state.firstVisibleItemIndex).sumOf { heights(it) + (grown[it] ?: 0) } +
        state.firstVisibleItemScrollOffset

    private val runs get() = registry.lists.getValue("l").scroller()!!.runs

    private fun send(code: Int) = compose.runOnUiThread {
        val down = SystemClock.uptimeMillis()
        for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
            compose.activity.dispatchKeyEvent(KeyEvent(down, SystemClock.uptimeMillis(), action, code, 0))
        }
    }

    private fun frames(count: Int): List<Int> = (0 until count).map {
        compose.mainClock.advanceTimeByFrame()
        compose.runOnIdle { position() }
    }

    /** Presses down or up and returns the path: the place before and in each frame after. */
    private fun press(code: Int = DOWN, count: Int = 60): List<Int> {
        val before = compose.runOnIdle { position() }
        send(code)
        return (listOf(before) + frames(count)).also { println("K88 $it") }
    }

    /**
     * The path of one move by a critically damped spring from rest, which is what a
     * move to a shown item always was, of the stiffness which makes 99 % of the way in 275 ms: nothing moves in its first frame.
     */
    private fun assertOneSpring(path: List<Int>) {
        val distance = (path.last() - path.first()).toDouble()
        val start = path.indexOfFirst { it != path.first() }
        assertTrue("moves: $path", start > 0 && distance != 0.0)
        val w = 6.638 / 0.275
        for (i in start - 1 until path.size) {
            val t = (i - start + 1) * 0.016
            val expected = path.first() + distance * (1 - (1 + w * t) * exp(-w * t))
            assertTrue("frame $i: ${path[i]}, expected $expected in $path", abs(path[i] - expected) <= 2 + abs(distance) * 0.01)
        }
    }

    /**
     * From the first step to the end the list goes one way, stands in no frame but those of the tail
     * and no step differs from the one before by more than a spring of this length can.
     */
    private fun assertSmooth(path: List<Int>, distance: Int = abs(path.last() - path.first())) {
        val up = path.last() > path.first()
        assertEquals("one way: $path", if (up) path.sorted() else path.sortedDescending(), path)
        val steps = path.zipWithNext { a, b -> abs(b - a) }
        val moving = steps.subList(steps.indexOfFirst { it > 0 }, steps.size)
        val left = abs(path.last() - path.first())
        var done = 0
        for ((i, step) in moving.withIndex()) {
            if (left - done > TAIL) assertTrue("stands in step $i: $steps", step > 0)
            done += step
        }
        for ((a, b) in steps.zipWithNext()) assertTrue("jump $a to $b: $steps", abs(b - a) <= distance * 0.15 + 2)
    }

    /** The speed of a move which goes on is that of the one before: no step falls to nothing or leaps. */
    private fun assertGoesOn(path: List<Int>, limit: Int) {
        val steps = path.zipWithNext { a, b -> b - a }
        for ((a, b) in steps.zipWithNext()) assertTrue("jump $a to $b: $steps", abs(b - a) <= limit)
    }

    private fun arrive(vararg presses: Int) {
        compose.mainClock.autoAdvance = true
        for (code in presses) {
            send(code)
            compose.waitForIdle()
        }
        compose.mainClock.autoAdvance = false
    }

    private fun focus() = compose.runOnIdle { host!!.controller.focus }

    @Test fun aShownNeighbourIsTheReference() {
        heights = { 300 }
        show()
        val path = press()
        assertEquals(112, path.last())
        assertOneSpring(path)
        assertEquals(1, runs)
    }

    @Test fun downAndUpToARowNotShownIsOneAnimation() {
        show()
        val down = press()
        assertEquals(544, down.last())
        assertOneSpring(down)
        assertEquals(1, runs)
        assertEquals("i1", focus())
        val up = press(UP)
        assertEquals(0, up.last())
        assertOneSpring(up)
        assertEquals(2, runs)
        assertEquals("i0", focus())
    }

    @Test fun twoAhead() {
        show()
        val before = compose.runOnIdle { position() }
        compose.runOnUiThread { host!!.controller.request("i2") }
        val path = listOf(before) + frames(60)
        assertEquals(1088, path.last())
        assertOneSpring(path)
        assertEquals(1, runs)
    }

    private fun pressAgain(after: Int) {
        show()
        val first = press(count = after)
        val second = press(count = 60)
        val path = first + second.drop(1)
        assertEquals(1088, path.last())
        assertSmooth(path, distance = 1088)
        assertEquals(1, runs)
    }

    @Test fun aPressInTheThirdFrameGoesOn() = pressAgain(3)

    @Test fun aPressInTheSixthFrameGoesOn() = pressAgain(6)

    @Test fun holdingKeepsOneAnimationGoing() {
        show()
        val path = mutableListOf(0)
        repeat(6) { path += press(count = 3).drop(1) }
        path += frames(60)
        assertEquals("${path}", 6 * 544, path.last())
        assertSmooth(path, distance = 2 * 544)
        assertEquals(1, runs)
    }

    /** A held key repeats every 50 ms: three frames of the clock. */
    @Test fun aHeldKeyNeverStandsStill() {
        show()
        val path = mutableListOf(0)
        repeat(8) { repeat ->
            compose.runOnUiThread {
                val down = SystemClock.uptimeMillis()
                compose.activity.dispatchKeyEvent(KeyEvent(down, down, KeyEvent.ACTION_DOWN, DOWN, repeat))
            }
            path += frames(3)
        }
        path += frames(60)
        assertEquals("$path", 8 * 544, path.last())
        assertSmooth(path, distance = 2 * 544)
        assertEquals(1, runs)
    }

    @Test fun turningBackSlowsDownAndReturns() {
        show()
        arrive(DOWN, DOWN)
        val starts = runs
        val first = press(count = 5)
        val second = press(UP, count = 60)
        val path = first + second.drop(1)
        assertEquals(1088, path.last())
        // The spring turns harder than it starts, so the bound is wider than for a move one way.
        assertGoesOn(path, limit = 130)
        val steps = path.zipWithNext { a, b -> b - a }
        val back = steps.indexOfFirst { it < 0 }
        assertTrue("stands at the turn: $steps", steps.subList(back - 3, back + 3).none { it == 0 })
        assertEquals(starts + 1, runs)
        val turn = path.indices.maxBy { path[it] }
        assertEquals(path.take(turn + 1).sorted(), path.take(turn + 1))
        assertEquals(path.drop(turn).sortedDescending(), path.drop(turn))
    }

    @Test fun theEndsOfTheList() {
        show()
        arrive(*IntArray(10) { DOWN })
        val last = press()
        assertEquals(11 * 544, last.last())
        assertOneSpring(last)
        assertTrue(press().distinct().size == 1)
        arrive(*IntArray(10) { UP })
        val first = press(UP)
        assertEquals(0, first.last())
        assertOneSpring(first)
        assertTrue(press(UP).distinct().size == 1)
    }

    @Test fun rowsOfDifferentHeights() {
        heights = { listOf(200, 700, 120, 544)[it % 4] }
        show()
        // The least movement: the end of a row at the end of the list, a longer one by its start.
        val places = listOf(200, 532, 1020, 1276, 1764, 2096, 2584)
        for (next in 1..7) {
            val path = press()
            // A row much shorter than the one shown is found nearer than was guessed: the move brakes,
            // so only its direction and that it does not stand on the way are asserted.
            assertEquals("one way: $path", path.sorted(), path)
            val steps = path.zipWithNext { a, b -> b - a }
            if (path.last() != path.first()) {
                val moving = steps.subList(steps.indexOfFirst { it > 0 }, steps.indexOfLast { it > 8 } + 1)
                assertTrue("stands: $steps", moving.all { it > 0 })
            }
            assertEquals("row $next: $path", places[next - 1], path.last())
            assertEquals("i$next", focus())
        }
    }

    private fun snapped(align: KilnSnapAlign, padding: Int, expected: (Int) -> Int) {
        heights = { 300 }
        show(snapType = "y mandatory", align = align, padding = padding)
        for (next in 1..4) {
            val path = press()
            if (path.last() != path.first()) {
                assertSmooth(path)
                assertOneSpring(path)
            }
            assertEquals("row $next: $path", maxOf(0, expected(next)), path.last())
        }
    }

    @Test fun snapStart() = snapped(KilnSnapAlign.Start, 0) { it * 300 }

    @Test fun snapStartWithPadding() = snapped(KilnSnapAlign.Start, 40) { it * 300 - 40 }

    @Test fun snapCenter() = snapped(KilnSnapAlign.Center, 0) { it * 300 - 94 }

    @Test fun snapNoneWithPadding() {
        heights = { 300 }
        show(padding = 40)
        for (next in 1..3) {
            val path = press()
            assertOneSpring(path)
            assertEquals(next * 300 + 300 - 448, path.last())
        }
    }

    @Test fun aRowWithAGrowingCard() {
        heights = { 300 }
        show(grows = true)
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        for (next in 1..3) {
            val path = press(count = 90)
            assertEquals("one way: $path", path.sorted(), path)
            val steps = path.zipWithNext { a, b -> b - a }
            val from = steps.indexOfFirst { it > 0 }
            val to = steps.indexOfLast { it > 8 }
            assertTrue("stands: $steps", steps.subList(from, to + 1).all { it > 0 })
            assertEquals("i$next", focus())
        }
        assertEquals(3, runs)
    }

    /** A focused card still growing asks to be seen while the row asked for is not there yet. */
    @Test fun theCardBeingLeftDoesNotSteerTheMove() {
        heights = { 300 }
        show(widens = true)
        compose.runOnUiThread { host!!.controller.request("i5") }
        val path = listOf(0) + frames(60)
        assertEquals("$path", 5 * 300 + 300 - 488, path.last())
        assertSmooth(path)
    }

    @Test fun aScrollToItemEndsTheMove() {
        show()
        press(count = 5)
        compose.runOnUiThread { MainScope().launch { state.scrollToItem(6) } }
        assertEquals(listOf(6 * 544), frames(30).distinct())
    }

    @Test fun aListWhichGoesAwayInTheMoveLeavesNoAnimation() {
        show()
        press(count = 5)
        compose.runOnUiThread { present = false }
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
    }

    @Test fun composingIsNotRepeatedByFrames() {
        show()
        compose.runOnIdle { compositions = 0 }
        press()
        assertTrue("$compositions", compositions <= 2)
    }

    @Test fun aFingerEndsTheMove() {
        show()
        press(count = 5)
        val list = compose.onNodeWithTag("l")
        list.performTouchInput { down(center) }
        val held = frames(20)
        assertEquals("$held", 1, held.distinct().size)
        list.performTouchInput { up() }
        assertEquals(held.last(), frames(20).last())
    }

    /** `Scroll` moves by the same animation. */
    @Test fun aScrollIsOneAnimation() {
        var top = 0f
        compose.setContent {
            KilnScreenHost {
                host = LocalKilnUiFocus.current
                KilnFocusGroupHost(id = "g", targets = ids, initialFocus = "i0")
                KilnScrollViewport(horizontal = false, smoothScroll = true) {
                    Column(Modifier.width(500.dp).height(488.dp).kilnScroll(false)) {
                        for (id in ids) {
                            val seen = if (id == "i0") Modifier.onGloballyPositioned { top = it.positionInRoot().y }
                            else Modifier
                            Box(seen.size(300.dp, 300.dp).kilnButton(id = id, title = id))
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        fun path(): List<Int> {
            send(DOWN)
            return listOf(-top.toInt()) + (0 until 60).map {
                compose.mainClock.advanceTimeByFrame()
                compose.runOnIdle { -top.toInt() }
            }
        }
        val first = path()
        assertEquals(112, first.last())
        assertOneSpring(first)
        val second = path()
        assertEquals(412, second.last())
        assertOneSpring(second)
    }

    /** A row inside the list: both axes move from the same frame, neither waits for the other. */
    @Test fun aRowInTheListStartsBothAxesTogether() {
        val rows = (0 until 4).map { "r$it" }
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    host = LocalKilnUiFocus.current
                    for (row in rows) KilnFocusGroupHost(
                        id = "g$row", targets = (0 until 8).map { "$row-$it" }, listId = "l$row",
                        outerListId = "l", outerKey = row, initialFocus = if (row == "r0") "r0-0" else null,
                    )
                    KilnVirtualList(
                        items = rows, keyed = { it }, direction = "vertical", id = "l", smoothScroll = true,
                        overscan = 0.0, prefetch = 0.0, modifier = Modifier.width(500.dp).height(488.dp),
                    ) { row, _ ->
                        KilnVirtualList(
                            items = (0 until 8).map { "${row()}-$it" }, keyed = { it }, direction = "horizontal",
                            id = "l${row()}", smoothScroll = true, itemSize = 156.0, overscan = 0.0, prefetch = 0.0,
                            modifier = Modifier.width(500.dp).height(300.dp),
                        ) { item, _ -> Box(Modifier.size(100.dp, 300.dp).kilnButton(id = item(), title = item())) }
                    }
                }
            }
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        fun at(list: String, size: Int) = registry.lists.getValue(list).state.let {
            it.firstVisibleItemIndex * size + it.firstVisibleItemScrollOffset
        }
        compose.runOnUiThread { host!!.controller.request("r1-3") }
        val path = (0 until 60).map {
            compose.mainClock.advanceTimeByFrame()
            compose.runOnIdle { at("l", 300) to at("lr1", 156) }
        }
        assertEquals(112 to 68, path.last())
        assertEquals("$path", path.indexOfFirst { it.first > 0 }, path.indexOfFirst { it.second > 0 })
        assertOneSpring(listOf(0) + path.map { it.first })
        assertOneSpring(listOf(0) + path.map { it.second })
    }

    private companion object {
        // One group of all rows: next and previous are right and left.
        const val DOWN = KeyEvent.KEYCODE_DPAD_RIGHT
        const val UP = KeyEvent.KEYCODE_DPAD_LEFT
        const val TAIL = 12
    }
}

/** The system scale of animations at 0 does not turn a smooth scroll into a jump. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnSmoothScrollWithoutSystemMotionTest {
    private val removed = object : MotionDurationScale {
        override val scaleFactor = 0f
    }

    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>(effectContext = removed)

    @Test fun aSmoothMoveStaysSmooth() {
        val registry = KilnVirtualListRegistry()
        var host: KilnUiFocus? = null
        val ids = (0 until 6).map { "i$it" }
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnScreenHost {
                    host = LocalKilnUiFocus.current
                    KilnFocusGroupHost(id = "g", targets = ids, listId = "l", initialFocus = "i0")
                    KilnVirtualList(
                        items = ids, keyed = { it }, direction = "vertical", id = "l", smoothScroll = true,
                        overscan = 0.0, prefetch = 0.0, modifier = Modifier.width(500.dp).height(488.dp),
                    ) { item, _ -> Box(Modifier.size(300.dp, 544.dp).kilnButton(id = item(), title = item())) }
                }
            }
        }
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        val state = registry.lists.getValue("l").state
        compose.runOnUiThread { host!!.controller.request("i1") }
        val path = (0 until 60).map {
            compose.mainClock.advanceTimeByFrame()
            compose.runOnIdle { state.firstVisibleItemIndex * 544 + state.firstVisibleItemScrollOffset }
        }
        assertEquals(544, path.last())
        assertTrue("$path", path.distinct().size > 8)
    }
}

/** The clock of the spring, fed with frame times which the test clock cannot make. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class KilnScrollSpringTest {
    private val period = 16_000_000L

    /** The place after each frame of a move of [distance]; [frames] are their lengths in ms. */
    private fun path(distance: Float, frames: List<Int>): List<Float> {
        val spring = KilnScrollSpring(period)
        var time = 0L
        var left = distance
        spring.step(time, left)
        return frames.map {
            time += it * 1_000_000L
            left = spring.step(time, left)
            distance - left
        }
    }

    private val even = path(544f, List(40) { 16 })

    /** KILN-92: the table which the web runtime goes through too (conformance/scroll-motion.mjs). */
    @Test fun theSharedTableOfMoves() {
        val table = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "scroll-motion.json").readText())
        assertEquals(table.getInt("durationMs"), KILN_SCROLL_DURATION_MS)
        fun JSONArray.ints() = List(length()) { getInt(it) }
        val times = table.getJSONArray("times").ints()
        val cases = table.getJSONArray("cases")
        val failures = mutableListOf<String>()
        for (frame in table.getJSONArray("frames").ints()) for (i in 0 until cases.length()) {
            val case = cases.getJSONObject(i)
            val presses = case.getJSONArray("presses").let { list -> List(list.length()) { list.getJSONArray(it).ints() } }
            val spring = KilnScrollSpring(frame * 1_000_000L)
            var at = 0f
            var goal = presses[0][1]
            spring.step(0L, goal.toFloat())
            val seen = mutableMapOf<Int, Float>()
            for (time in frame..times.last() step frame) {
                presses.lastOrNull { it[0] < time }?.let { goal = it[1] }
                val left = goal - at
                at += left - spring.step(time * 1_000_000L, left)
                seen[time] = at
            }
            times.forEachIndexed { n, time ->
                val expected = case.getJSONArray("positions").getDouble(n)
                if (abs(seen.getValue(time) - expected) > 1) {
                    failures += "${case.getString("name")}, frames of $frame: at $time ms expected $expected, was ${seen[time]}"
                }
            }
        }
        assertEquals(emptyList<String>(), failures)
    }

    private fun largestStep(path: List<Float>) = (listOf(0f) + path).zipWithNext { a, b -> b - a }.max()

    @Test fun aLateFrameIsNotALongStep() {
        val late = path(544f, listOf(16, 16, 48, 16) + List(36) { 16 })
        // The step of one period of the screen, not of the three the frame took.
        assertTrue("$late", late[2] - late[1] <= even[2] - even[1] + 0.01f)
        assertEquals(even.take(8), late.take(8))
        assertEquals(even.last(), late.last(), 0.5f)
    }

    @Test fun theWorkOfTheFirstFrameIsNotPartOfTheMove() {
        assertEquals(even[0], path(544f, listOf(90))[0], 0.01f)
        assertEquals(even[1], path(544f, listOf(90, 16))[1], 0.01f)
    }

    /** All frames long: the move keeps its own time but for its first frames. */
    @Test fun aSlowDeviceDoesNotStretchTheMove() {
        val slow = path(544f, List(8) { 100 })
        val fine = path(544f, listOf(16, 16) + List(6) { 100 })
        assertEquals(fine.last(), slow.last(), 0.05f)
        assertTrue("$slow", slow[4] > 540f)
        assertTrue(largestStep(slow) > largestStep(even))
    }
}
