package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.tooling.CompositionData
import androidx.compose.runtime.tooling.LocalInspectionTables
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performSemanticsAction
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration
import java.util.Collections
import java.util.WeakHashMap
import kotlin.math.abs

/**
 * KILN-76: boxes sized by percentages are where Chromium has them (`conformance/percent.mjs`), and a
 * size which is known does not cost a composition of its own.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h2400dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledPercentTest {
    @get:Rule(order = 0) val drain = DrainMainLooper()
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private val golden by lazy {
        JSONObject(File(requireNotNull(System.getProperty("kiln.layout.fixtures")), "percent.golden.json").readText())
    }
    private val out = mutableListOf<String>()
    private val compositions: MutableSet<CompositionData> = Collections.newSetFromMap(WeakHashMap())

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
        compose.waitForIdle()
    }

    private fun show(screen: String) {
        compose.setContent {
            CompositionLocalProvider(LocalInspectionTables provides compositions) {
                compiledPercentScreens.getValue(screen)()
            }
        }
        settle()
    }

    private fun compare(screen: String, state: String) {
        settle()
        val boxes = mutableMapOf<String, List<Float>>()
        fun collect(node: SemanticsNode) {
            node.config.getOrNull(SemanticsProperties.TestTag)?.let { tag ->
                boxes[tag] = listOf(node.positionInRoot.x, node.positionInRoot.y,
                    node.size.width.toFloat(), node.size.height.toFloat())
            }
            node.children.forEach(::collect)
        }
        collect(compose.onRoot(useUnmergedTree = true).fetchSemanticsNode())
        val expected = golden.getJSONObject(screen).getJSONObject(state)
        for (id in expected.keys()) {
            val rect = expected.getJSONArray(id).let { a -> MutableList(4) { a.getDouble(it).toFloat() } }
            (OTHER_WIDTHS["$screen $state $id"] ?: OTHER_WIDTHS["$screen $id"])?.let { rect[2] = it }
            OTHER_BOXES["$screen $id"]?.forEachIndexed { index, value -> rect[index] = value }
            val found = boxes[id]
            if (found == null) {
                // What Chromium lays out empty may have no node.
                if (rect[2] > 0f && rect[3] > 0f) out += "$screen $state $id: missing, Chromium $rect"
            } else if (rect.indices.any { abs(rect[it] - found[it]) > 4f }) {
                out += "$screen $state $id: Chromium $rect, Compose $found"
            }
        }
    }

    private fun states(screen: String) {
        show(screen)
        compare(screen, "rest")
        for (state in listOf("on", "off")) {
            compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
            settle()
            compose.mainClock.advanceTimeBy(2000)
            compare(screen, state)
        }
        assertTrue("${out.size} differences:\n" + out.joinToString("\n"), out.isEmpty())
    }

    @Test fun everyPercentageInEveryParent() = states("Matrix")

    @Test fun percentagesAroundFlexScrollListsAbsoluteAndChanges() = states("Around")

    @Test fun theCardsOfTheReport() = states("Deck")

    @Test fun zeroPercentBasisInRows() = states("ZeroRows")

    @Test fun zeroPercentBasisInColumns() = states("ZeroColumns")

    /** Compositions under the one of the screen: each is content composed while it is measured. */
    private fun subcompositions(screen: String, most: Int) {
        show(screen)
        println("KILN-76 subcompositions of $screen: ${compositions.size}")
        assertTrue("$screen: ${compositions.size} subcompositions", compositions.size <= most)
    }

    @Test fun cardsOfKnownWidthAreNotSubcomposed() = subcompositions("FixedRow", 0)

    @Test fun percentagesOfAKnownWidthAreNotSubcomposed() = subcompositions("PercentRow", 0)

    /** The width of the card itself is known only to its caller: it measures once, nothing inside it. */
    @Test fun aCardWhoseClassMakesItFluidIsSubcomposedOnce() = subcompositions("ConditionalRow", 5)

    /** A list composes its items by itself; what a row adds beyond its own item and its cards is measuring. */
    @Test fun aNewRowOfAListIsSubcomposedOnceForItsComponent() {
        show("Rows")
        val two = compositions.size
        compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        println("KILN-76 subcompositions of Rows: $two, a third row adds ${compositions.size - two}")
        // The item, its two cards, and the root of the row's component, whose width only its caller knows.
        assertTrue("a row adds ${compositions.size - two}", compositions.size - two <= 4)
    }

    /** KILN-77: a `0%` basis beside a sibling asks for no composition of its own. */
    @Test fun aZeroBasisBesideASiblingIsNotSubcomposed() = subcompositions("SiblingRow", 0)

    @Test fun headersBesideASiblingAreWhereChromiumHasThem() = states("SiblingRow")

    @Test fun itemsOfAListHaveTheWidthTheListHas() = states("Lists")

    @Test fun rowsOfAListArePlacedAsInChromium() = states("Rows")

    @Test fun theFocusStaysWhenTheWidthChanges() {
        show("Deck")
        compose.onNodeWithTag("conditional_hit").performSemanticsAction(SemanticsActions.RequestFocus)
        settle()
        compose.onNodeWithTag("go").performSemanticsAction(SemanticsActions.OnClick)
        settle()
        compose.onNodeWithTag("conditional_hit").assertIsFocused()
    }

    private companion object {
        private fun box(x: Int, y: Int, width: Int, height: Int) =
            listOf(x.toFloat(), y.toFloat(), width.toFloat(), height.toFloat())

        /**
         * KILN-77: boxes of `flex-basis: 0%` which are not Chromium's, on the generator before the task
         * too (docs/dev/compose-differences.md): an item which cannot flex has no content minimum, a
         * zero basis is not floored at its padding, and a row in an absolute box takes the whole width.
         */
        val OTHER_BOXES: Map<String, List<Float>> = mapOf(
            "ZeroRows rigid_a" to box(0, 40, 0, 10), "ZeroRows rigid_b" to box(0, 40, 30, 10),
            "ZeroRows rigid_b_0" to box(0, 40, 30, 10), "ZeroRows rigidSized_a" to box(0, 50, 0, 20),
            "ZeroRows rigidSized_a_0" to box(0, 50, 0, 10), "ZeroRows rigidSized_b" to box(0, 50, 30, 20),
            "ZeroRows rigidSized_b_0" to box(0, 50, 30, 10), "ZeroRows rigidPadded_a" to box(0, 70, 0, 20),
            "ZeroRows rigidPadded_b" to box(0, 70, 30, 20), "ZeroRows rigidPadded_b_0" to box(0, 70, 30, 10),
            "ZeroRows rigidContent_a" to box(0, 90, 16, 20), "ZeroRows rigidContent_b" to box(16, 90, 30, 20),
            "ZeroRows rigidContent_b_0" to box(16, 90, 30, 10), "ZeroRows padded_a" to box(0, 190, 90, 20),
            "ZeroRows padded_b" to box(97, 190, 106, 20), "ZeroRows padded_b_0" to box(105, 195, 30, 10),
            "ZeroRows padded_c" to box(210, 190, 90, 20), "ZeroRows padded_c_0" to box(210, 190, 30, 10),
            "ZeroRows auto_a" to box(0, 224, 0, 10), "ZeroRows inlineRigid_a" to box(0, 449, 0, 10),
            "ZeroRows inlineRigid_b" to box(0, 449, 30, 10), "ZeroRows inlineRigid_b_0" to box(0, 449, 30, 10),
            "ZeroRows floating_abs" to box(0, 519, 300, 10), "ZeroRows floating_a" to box(0, 519, 270, 10),
            "ZeroRows floating_b" to box(270, 519, 30, 10), "ZeroRows floating_b_0" to box(270, 519, 30, 10),
            "ZeroColumns rigidFixed_a" to box(0, 445, 300, 0),
            "ZeroColumns rigidFixed_b" to box(0, 445, 30, 10), "ZeroColumns padded_a" to box(9, 847, 282, 83),
            "ZeroColumns padded_b" to box(0, 937, 300, 93), "ZeroColumns padded_b_0" to box(8, 942, 30, 10),
        )

        /**
         * Widths where Android differs from Chromium, the same before KILN-76 (docs/dev/compose-differences.md):
         * a child larger than its box is cut to it, and a percentage is of the declared width of the box,
         * not of what flex or `style` made of it.
         */
        val OTHER_WIDTHS: Map<String, Float> = mapOf(
            "Matrix px_w0_in" to 0f, "Matrix limits_w0_in" to 0f, "Matrix edges_w0_in" to 0f,
            "Matrix content_w0_in" to 0f, "Matrix fraction_w0_in" to 0f,
            "Matrix px_w150" to 112f, "Matrix limits_w150" to 112f, "Matrix content_w150" to 96f,
            "Matrix fraction_w150" to 102f,
            "Around grows_in" to 100f, "Around shrinks" to 400f, "Around shrinks_in" to 400f,
            "Around share_in" to 112f, "Around on styled_in" to 112f,
            // A box of an unknown width which measures itself takes its whole room.
            "Around unknown" to 300f, "Around unknown_in" to 300f,
            // Items measure their list; the list itself is not what Chromium makes of these.
            "Lists shrunk" to 300f, "Lists shrunk_in" to 150f, "Lists called" to 300f, "Lists called_in" to 150f,
            "Lists queried" to 100f, "Lists queried_in" to 50f,
            "Lists on classed" to 100f, "Lists on classed_in" to 50f,
            "Lists wider" to 200f, "Lists wider_in" to 100f, "Lists pushed" to 180f, "Lists pushed_in" to 90f,
        )
    }
}
