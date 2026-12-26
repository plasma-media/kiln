package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.geometry.Offset
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.runtime.CompositionLocalProvider
import org.junit.Assert.assertEquals
import androidx.compose.ui.test.performSemanticsAction
import java.io.File
import java.time.Duration
import kiln.generated.kiln52.m_Edge_2e_tsx.Screen_Edge
import kiln.generated.kiln52.m_Ink_2e_tsx.Screen_Ink
import kiln.generated.kiln52.m_Lazy_2e_tsx.Screen_Lazy
import kiln.generated.kiln52.m_Nest_2e_tsx.Screen_Nest
import kiln.generated.kiln52.m_Shelf_2e_tsx.Screen_Shelf
import kiln.generated.kiln52.m_States_2e_tsx.Screen_States
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-52: `.a:state .b`. After the same focus, hover, press and clicks as in `conformance/kiln52.mjs`,
 * every element is where Chromium has it and the screen has its colour every ten pixels.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln52Test {
    /** Runs what the closed composition left on the main looper: a frame still pending there stalls later tests. */
    @get:Rule(order = 0) val drain = object : ExternalResource() {
        override fun after() { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1)) }
    }

    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<Pair<String, @Composable () -> Unit>>("" to {})

    private val screens = mapOf<String, @Composable () -> Unit>("States" to { Screen_States() }, "Nest" to { Screen_Nest() }, "Edge" to { Screen_Edge() })

    private fun settle() {
        repeat(12) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private fun node(id: String) = compose.onNodeWithTag(id, useUnmergedTree = true)

    private fun found(id: String) = compose.onAllNodes(androidx.compose.ui.test.hasTestTag(id), useUnmergedTree = true)
        .fetchSemanticsNodes().firstOrNull { it.layoutInfo.isPlaced && it.size.width > 0 }

    private fun grid(): List<String> {
        val view = compose.activity.window.decorView
        val picture = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(picture)) }
        val letters = mapOf(
            "000" to 'k', "333" to '-', "0f0" to 'g', "00f" to 'b', "f00" to 'r', "fff" to 'w', "0ff" to 'c', "f0f" to 'm',
        )
        return (5 until 540 step 10).map { y ->
            (5 until 960 step 10).map { x ->
                val color = picture.getPixel(x, y)
                val key = listOf(16, 8, 0).map { (color shr it) and 255 }.joinToString("") {
                    if (it > 224) "f" else if (it in 41..63) "3" else if (it < 24) "0" else "?"
                }
                letters[key] ?: '?'
            }.joinToString("")
        }
    }

    private fun compare(name: String, expected: JSONObject, out: MutableList<String>) {
        val rects = expected.getJSONObject("rects")
        for (id in rects.keys()) {
            val rect = rects.getJSONArray(id)
            val node = found(id)
            if (node == null) {
                out.add("$name $id is not there")
                continue
            }
            // `boundsInRoot` has the `transform` which `getBoundingClientRect` has too.
            val box = node.boundsInRoot
            val actual = listOf(box.left, box.top, box.width, box.height)
            if ((0..3).any { abs(actual[it] - rect.getInt(it)) > 1f }) {
                out.add("$name $id at ${actual.map { it.toInt() }}, Chromium $rect")
            }
        }
        val wanted = expected.getJSONArray("grid").let { rows -> (0 until rows.length()).map { rows.getString(it) } }
        val actual = grid()
        val wrong = mutableListOf<String>()
        for (row in wanted.indices) for (column in wanted[row].indices) {
            if (wanted[row][column] != '?' && actual[row][column] != '?' && wanted[row][column] != actual[row][column]) {
                wrong.add("(${column * 10 + 5},${row * 10 + 5}) ${actual[row][column]} for ${wanted[row][column]}")
            }
        }
        if (wrong.isNotEmpty()) out.add("$name: ${wrong.size} points differ, first ${wrong.take(4)}")
    }

    private fun focus(id: String) {
        node(id).performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
    }

    /** The colour in the middle of an element, as the screen is drawn. */
    private fun colour(id: String): Int {
        val view = compose.activity.window.decorView
        val picture = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(picture)) }
        val box = node(id).fetchSemanticsNode().boundsInRoot
        return picture.getPixel(box.center.x.toInt(), box.center.y.toInt())
    }

    private fun red(id: String) = (colour(id) shr 16) and 255

    /** A card is asked by its own children only, and composes nothing when the focus comes or goes. */
    @Test fun onlyTheChildrenWhichAskTheCardComposeAgain() {
        val composed = mutableListOf<String>()
        compose.setContent {
            CompositionLocalProvider(LocalKilnRecompositionObserver provides { composed.add(it) }) { Screen_Shelf() }
        }
        settle()
        focus("pick0")
        for (next in 1 until 20) {
            composed.clear()
            focus("pick$next")
            assertEquals("to card $next", listOf("btn:mark${next - 1}", "btn:mark$next").sorted(), composed.sorted())
        }
    }

    @Test fun theTransitionOfAChildRunsBothWays() {
        compose.setContent { Screen_Shelf() }
        settle()
        compose.mainClock.autoAdvance = false
        fun after(id: String): Int {
            node(id).performSemanticsAction(SemanticsActions.RequestFocus)
            compose.mainClock.advanceTimeBy(200)
            shadowOf(Looper.getMainLooper()).idle()
            return red("fade0")
        }
        fun rest(): Int {
            compose.mainClock.advanceTimeBy(1000)
            shadowOf(Looper.getMainLooper()).idle()
            return red("fade0")
        }
        val hidden = red("fade0")
        val coming = after("pick0")
        val shown = rest()
        val going = after("pick1")
        val gone = rest()
        assertTrue("$hidden $coming $shown $going $gone",
            shown > 240 && hidden < 60 && gone == hidden && coming in (hidden + 40)..(shown - 40) && going in (hidden + 40)..(shown - 40))
    }

    /** Pixels of the label which are mostly of one channel: the colour of its letters. */
    private fun letters(channel: Int): Int {
        val view = compose.activity.window.decorView
        val picture = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(picture)) }
        val box = node("label").fetchSemanticsNode().boundsInRoot
        return (box.left.toInt() until box.right.toInt()).sumOf { x ->
            (box.top.toInt() until box.bottom.toInt()).count { y ->
                val color = picture.getPixel(x, y)
                (color shr channel) and 255 > 200 && (color shr (24 - channel)) and 255 < 60
            }
        }
    }

    @Test fun theColourOfATextFollowsTheCard() {
        compose.setContent { Screen_Ink() }
        settle()
        val rest = letters(16) to letters(8)
        focus("pick")
        val within = letters(16) to letters(8)
        focus("away")
        assertTrue("$rest $within", rest.first > 50 && rest.second == 0 && within.first == 0 && within.second > 50)
        assertEquals(rest, letters(16) to letters(8))
    }

    /** As the states of an element itself, those of a card which is leaving count no more. */
    @Test fun aLeavingCardIsInNoState() {
        compose.setContent { Screen_Edge() }
        settle()
        // Both a pointer and the focus are on the card while it goes.
        node("list").performMouseInput { moveTo(center) }
        focus("listpick")
        fun green() = (colour("cellp") shr 8) and 255
        assertTrue("within: ${green()}", green() < 40)
        compose.mainClock.autoAdvance = false
        node("drop").performSemanticsAction(SemanticsActions.OnClick)
        val seen = (1..5).map {
            compose.mainClock.advanceTimeBy(16)
            shadowOf(Looper.getMainLooper()).idle()
            Integer.toHexString(colour("cellp"))
        }
        // Fading white, not the colour of `:focus-within`: red, green and blue stay alike.
        assertTrue("leaving: $seen", green() > 40)
    }

    /** An item of a lazy list follows the class of the card which comes and goes while the focus stays. */
    @Test fun anItemOfALazyListFollowsTheClassOfTheCard() {
        compose.setContent { Screen_Lazy() }
        settle()
        focus("pick")
        fun click() {
            node("toggle").performSemanticsAction(SemanticsActions.OnClick)
            settle()
        }
        val white = 0xffffffff.toInt()
        val red = 0xffff0000.toInt()
        assertEquals(white, colour("cellp"))
        click()
        assertEquals(red, colour("cellp"))
        click()
        assertEquals(white, colour("cellp"))
        click()
        assertEquals(red, colour("cellp"))
    }

    @Test fun aTouchDoesNotHoverTheCard() {
        compose.setContent { Screen_States() }
        settle()
        val rest = colour("c1wide")
        val width = node("c1wide").fetchSemanticsNode().size.width
        node("c1bg").performTouchInput { down(center) }
        settle()
        // `:active` widens it to 64; a hover would have shown the red box too.
        val pressed = node("c1wide").fetchSemanticsNode().size.width
        val hidden = found("c1op")?.let { red("c1op") }
        node("c1bg").performTouchInput { up() }
        settle()
        assertEquals(40, width)
        assertEquals(64, pressed)
        assertTrue("opacity 0 box is drawn $hidden", hidden == null || hidden < 100)
        assertEquals(width, node("c1wide").fetchSemanticsNode().size.width)
        assertEquals(rest, colour("c1wide"))
    }

    @Test fun everyStateLooksAsInChromium() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val cases = JSONArray(File(directory, "kiln52.cases.json").readText())
        val golden = JSONObject(File(directory, "kiln52.golden.json").readText())
        val failures = mutableListOf<String>()
        compose.setContent { key(screen.first) { screen.second() } }
        for (index in 0 until cases.length()) {
            val entry = cases.getJSONObject(index)
            val name = entry.getString("name")
            screen = name to screens.getValue(name)
            settle()
            val shots = golden.getJSONObject(name)
            compare("$name start", shots.getJSONObject("start"), failures)
            val steps = entry.getJSONArray("steps")
            var mouse: String? = null
            for (at in 0 until steps.length()) {
                val step = steps.getJSONArray(at)
                val action = step.getString(0)
                val id = if (step.length() > 1) step.getString(1) else ""
                when (action) {
                    "hover" -> { node(id).performMouseInput { moveTo(center) }; mouse = id }
                    // The pointer leaves the screen.
                    "away" -> mouse?.let { node(it).performMouseInput { exit(Offset(2000f, 2000f)) }; mouse = null }
                    "press" -> { node(id).performMouseInput { moveTo(center); press() }; mouse = id }
                    "release" -> node(mouse!!).performMouseInput { release() }
                    "activate" -> node(id).performSemanticsAction(SemanticsActions.OnClick)
                    else -> node(id).performSemanticsAction(SemanticsActions.RequestFocus)
                }
                settle()
                val label = "$at $action${if (id.isEmpty()) "" else " $id"}"
                compare("$name $label", shots.getJSONObject(label), failures)
            }
        }
        assertTrue("${failures.size} differences\n" + failures.joinToString("\n"), failures.isEmpty())
    }
}
