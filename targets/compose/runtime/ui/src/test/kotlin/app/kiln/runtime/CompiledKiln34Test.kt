package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.RoborazziTaskType
import com.github.takahirom.roborazzi.captureRoboImage
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import java.io.File
import java.time.Duration
import kiln.generated.kiln34.m_Details_2e_tsx.Screen_Details
import kiln.generated.kiln34.m_Fill_2e_tsx.Screen_Fill
import kiln.generated.kiln34.m_Focusing_2e_tsx.Screen_Focusing
import kiln.generated.kiln34.m_Form_2e_tsx.Screen_Form
import kiln.generated.kiln34.m_Frame_2e_tsx.Screen_Frame
import kiln.generated.kiln34.m_Narrow_2e_tsx.Screen_Narrow
import kiln.generated.kiln34.m_Nested_2e_tsx.Screen_Nested
import kiln.generated.kiln34.m_Page_2e_tsx.Screen_Page
import kiln.generated.kiln34.m_Percent_2e_tsx.Screen_Percent
import kiln.generated.kiln34.m_Queries_2e_tsx.Screen_Queries
import kiln.generated.kiln34.m_Rows_2e_tsx.Screen_Rows
import kiln.generated.kiln34.m_Tabs_2e_tsx.Screen_Tabs
import kiln.generated.kiln34.m_Caret_2e_tsx.Screen_Caret
import kiln.generated.kiln34.m_Data_2e_tsx.Screen_Data
import kiln.generated.kiln34.m_Dialogs_2e_tsx.Screen_Dialogs
import kiln.generated.kiln34.m_RootFull_2e_tsx.Screen_RootFull
import kiln.generated.kiln34.m_RootHalf_2e_tsx.Screen_RootHalf
import kiln.generated.kiln34.m_RootBounds_2e_tsx.Screen_RootBounds
import kiln.generated.kiln34.m_RootCalc_2e_tsx.Screen_RootCalc
import kiln.generated.kiln34.m_Words_2e_tsx.Screen_Words
import kiln.generated.kiln34.m_WordsBare_2e_tsx.Screen_WordsBare
import kiln.generated.kiln34.m_WordsLater_2e_tsx.Screen_WordsLater
import kiln.generated.kiln34.m_Slots_2e_tsx.Screen_Slots
import kiln.generated.kiln34.m_AmbientLayers_2e_tsx.Screen_AmbientLayers
import kiln.generated.kiln34.m_Ambient_2e_tsx.Screen_Ambient
import kiln.generated.kiln34.m_RootMost_2e_tsx.Screen_RootMost
import kiln.generated.kiln34.m_RootLeast_2e_tsx.Screen_RootLeast
import kiln.generated.kiln34.m_RootHighHalf_2e_tsx.Screen_RootHighHalf
import kiln.generated.kiln34.m_RootHigh_2e_tsx.Screen_RootHigh
import kiln.generated.kiln34.m_RootCaller_2e_tsx.Screen_RootCaller
import kiln.generated.kiln34.m_RootShared_2e_tsx.Screen_RootShared
import kiln.generated.kiln34.m_RootShown_2e_tsx.Screen_RootShown
import kiln.generated.kiln34.m_RootChain_2e_tsx.Screen_RootChain
import kiln.generated.kiln34.m_AbsWrapped_2e_tsx.Screen_AbsWrapped
import kiln.generated.kiln34.m_AbsSized_2e_tsx.Screen_AbsSized
import kiln.generated.kiln34.m_AbsStretchH_2e_tsx.Screen_AbsStretchH
import kiln.generated.kiln34.m_AbsStretchW_2e_tsx.Screen_AbsStretchW
import kiln.generated.kiln34.m_AbsCorner_2e_tsx.Screen_AbsCorner
import kiln.generated.kiln34.m_AbsFill_2e_tsx.Screen_AbsFill
import kiln.generated.kiln34.m_RootWrapped_2e_tsx.Screen_RootWrapped
import kiln.generated.kiln34.m_RootCentred_2e_tsx.Screen_RootCentred
import kiln.generated.kiln34.m_Lists_2e_tsx.Screen_Lists
import kiln.generated.kiln34.m_Scrolls_2e_tsx.Screen_Scrolls
import kiln.generated.kiln34.m_Edit_2e_tsx.Screen_Edit
import kiln.generated.kiln34.m_Todo_2e_tsx.Screen_Todo
import kiln.generated.kiln34.m_Profile_2e_tsx.Screen_Profile
import kiln.generated.kiln34.m_Filter_2e_tsx.Screen_Filter
import kiln.generated.kiln34.m_Feed_2e_tsx.Screen_Feed
import kiln.generated.kiln34.m_Cart_2e_tsx.Screen_Cart
import kiln.generated.kiln34.m_Mix_2e_tsx.Screen_Mix
import kiln.generated.kiln34.m_Shapes_2e_tsx.Screen_Shapes
import kiln.generated.kiln34.m_Rich_2e_tsx.Screen_Rich
import kiln.generated.kiln34.m_BuildFixes_2e_tsx.Screen_BuildFixes
import kiln.generated.kiln34.m_Sized_2e_tsx.Screen_Sized
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KILN-34: the screens of `fixtures/kiln34` run on Android and show every text which Chromium shows
 * (`conformance/kiln34.golden.json`), at its place: the fonts differ, so within [TOLERANCE] dp.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CompiledKiln34Test {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var screen by mutableStateOf<@Composable () -> Unit>({})

    private fun settle() {
        repeat(10) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    private class Shown(val text: String, val x: Float, val y: Float, val dialog: Boolean)

    private fun texts(): List<Shown> = compose
        .onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true)
        .fetchSemanticsNodes()
        .map { node ->
            var root = node
            var dialog = false
            while (true) {
                if (root.config.getOrNull(SemanticsProperties.IsDialog) != null) dialog = true
                root = root.parent ?: break
            }
            val text = node.config[SemanticsProperties.Text].joinToString("") { it.text }
            Shown(text, node.positionInRoot.x, node.positionInRoot.y, dialog)
        }

    @Test fun everyScreenShowsWhatChromiumShows() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val golden = JSONObject(File(directory, "kiln34.golden.json").readText())
        val screens = listOf<Pair<String, @Composable () -> Unit>>(
            "Rows" to { Screen_Rows() }, "Details" to { Screen_Details() }, "Form" to { Screen_Form() },
            "Queries" to { Screen_Queries() }, "Nested" to { Screen_Nested() }, "Fill" to { Screen_Fill() },
            "Page" to { Screen_Page() }, "Tabs" to { Screen_Tabs() },
            "Data" to { Screen_Data() }, "Lists" to { Screen_Lists() }, "Scrolls" to { Screen_Scrolls() },
            "Edit" to { Screen_Edit() }, "Todo" to { Screen_Todo() }, "Profile" to { Screen_Profile() },
            "Filter" to { Screen_Filter() }, "Feed" to { Screen_Feed() }, "Cart" to { Screen_Cart() },
            "Mix" to { Screen_Mix() }, "Shapes" to { Screen_Shapes() },
            "Frame" to { Screen_Frame() }, "Narrow" to { Screen_Narrow() },
            "Rich" to { Screen_Rich() },
            "Percent" to { Screen_Percent() }, "Focusing" to { Screen_Focusing() }, "Caret" to { Screen_Caret() }, "Dialogs" to { Screen_Dialogs() },
            "RootFull" to { Screen_RootFull() },
            "RootHalf" to { Screen_RootHalf() },
            "RootBounds" to { Screen_RootBounds() },
            "RootCalc" to { Screen_RootCalc() },
            "Words" to { Screen_Words() },
            "WordsBare" to { Screen_WordsBare() },
            "WordsLater" to { Screen_WordsLater() },
            "Slots" to { Screen_Slots() },
            "AmbientLayers" to { Screen_AmbientLayers() },
            "Ambient" to { Screen_Ambient() },
            "RootMost" to { Screen_RootMost() },
            "RootLeast" to { Screen_RootLeast() },
            "RootHighHalf" to { Screen_RootHighHalf() },
            "RootHigh" to { Screen_RootHigh() },
            "RootCaller" to { Screen_RootCaller() },
            "RootShared" to { Screen_RootShared() },
            "RootShown" to { Screen_RootShown() },
            "RootChain" to { Screen_RootChain() },
            "AbsWrapped" to { Screen_AbsWrapped() },
            "AbsSized" to { Screen_AbsSized() },
            "AbsStretchH" to { Screen_AbsStretchH() },
            "AbsStretchW" to { Screen_AbsStretchW() },
            "AbsCorner" to { Screen_AbsCorner() },
            "AbsFill" to { Screen_AbsFill() },
            "RootWrapped" to { Screen_RootWrapped() },
            "RootCentred" to { Screen_RootCentred() },
            "BuildFixes" to { Screen_BuildFixes() },
            "Sized" to { Screen_Sized() },
        )
        compose.setContent { screen() }
        val failures = mutableListOf<String>()
        for ((name, content) in screens) {
            screen = {}
            settle()
            screen = { KilnScreenHost(content) }
            settle()
            compare(name, golden.getJSONArray(name), failures)
            CLICKS[name]?.let { ids ->
                for (id in ids) {
                    compose.onNodeWithTag(id, useUnmergedTree = true).performClick()
                    settle()
                    golden.optJSONArray("$name.$id")?.let { compare("$name.$id", it, failures) }
                }
                compare("$name!", golden.getJSONArray("$name!"), failures)
            }
        }
        screen = {}
        settle()
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    @Test fun richScreenDynamicBarAndVisualCapture() {
        val directory = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val seams = JSONObject(File(directory, "kiln34.golden.json").readText()).getJSONArray("Rich.seams")
        compose.setContent { KilnScreenHost { Screen_Rich() } }
        settle()
        fun widthOf(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.width
        val barBefore = widthOf("bar")
        val flexBefore = widthOf("flexBar")
        assertTrue("bar before: expected ${seams.getDouble(0)}, got $barBefore", abs(barBefore - seams.getDouble(0).toFloat()) <= 2f)
        assertTrue("flexBar before (40% of flex:1 240dp): expected ${seams.getDouble(1)}, got $flexBefore", abs(flexBefore - seams.getDouble(1).toFloat()) <= 2f)
        val shotPath = System.getenv("KILN_RICH_SHOT")
        if (!shotPath.isNullOrBlank()) {
            compose.onRoot().captureRoboImage(
                filePath = shotPath,
                roborazziOptions = RoborazziOptions(taskType = RoborazziTaskType.Record),
            )
        }
        compose.onNodeWithTag("openDlg", useUnmergedTree = true).performClick()
        settle()
        val dlgBarBefore = widthOf("dlgBar")
        val dlgFontW = widthOf("dlgFont")
        assertTrue("dlgBar before (40% of dialog): expected ${seams.getDouble(2)}, got $dlgBarBefore", abs(dlgBarBefore - seams.getDouble(2).toFloat()) <= 2f)
        assertTrue("dlgFont CustomSans width inside dialog: expected ${seams.getDouble(3)}, got $dlgFontW", abs(dlgFontW - seams.getDouble(3).toFloat()) <= 2f)
        compose.onNodeWithTag("dlgBump", useUnmergedTree = true).performClick()
        settle()
        val dlgBarAfter = widthOf("dlgBar")
        val barAfter = widthOf("bar")
        val flexAfter = widthOf("flexBar")
        assertTrue("dlgBar after (80% of dialog): expected ${seams.getDouble(4)}, got $dlgBarAfter", abs(dlgBarAfter - seams.getDouble(4).toFloat()) <= 2f)
        assertTrue("bar after: expected ${seams.getDouble(5)}, got $barAfter", abs(barAfter - seams.getDouble(5).toFloat()) <= 2f)
        assertTrue("flexBar after (80% of flex:1 240dp): expected ${seams.getDouble(6)}, got $flexAfter", abs(flexAfter - seams.getDouble(6).toFloat()) <= 2f)
    }

    /** An answer of a query comes from another thread, in real time: a screen which differs is read again for 10 s. */
    private fun compare(name: String, expected: JSONArray, failures: MutableList<String>) {
        val end = System.nanoTime() + 10_000_000_000
        while (true) {
            val found = differences(name, expected)
            if (found.isEmpty() || System.nanoTime() > end) {
                failures += found
                return
            }
            Thread.sleep(20)
            settle()
        }
    }

    private fun differences(name: String, expected: JSONArray): List<String> = buildList {
            val shown = texts()
            for (index in 0 until expected.length()) {
                val item = expected.getJSONArray(index)
                val text = item.getString(0)
                val x = item.getDouble(1).toFloat()
                val y = item.getDouble(2).toFloat()
                // A dialog is a window of its own on Android: its texts have coordinates of that window.
                val found = shown.any { it.text == text && (it.dialog || abs(it.x - x) <= TOLERANCE && abs(it.y - y) <= TOLERANCE) }
                if (!found) add("$name: \"$text\" at ($x, $y), Android has " +
                    shown.filter { it.text == text }.map { "(${it.x}, ${it.y})" })
            }
    }

    private companion object {
        const val TOLERANCE = 6f
        /** `CLICKS` of `conformance/scripts/kiln34-project.mjs`. */
        val CLICKS = mapOf(
            "Edit" to listOf("fill"), "Todo" to listOf("add", "toggle", "bump", "remove"), "Profile" to listOf("fill", "save"),
            "Filter" to listOf("sort", "hide"), "Feed" to listOf("more", "pick"), "Cart" to listOf("tea", "milk", "tea"), "Mix" to listOf("go"), "Shapes" to listOf("go"),
            "Frame" to listOf("commit", "bump", "loop", "later"), "Narrow" to listOf("pick", "wait"),
            "Rich" to listOf("bump"),
            "Focusing" to listOf("a", "b", "a", "go"),
            "WordsLater" to listOf("open", "change", "inner"),
            "Dialogs" to listOf("n1", "n2", "n3", "n4", "n5"),
            "BuildFixes" to listOf("go"),
            "Sized" to listOf("grow"),
        )
    }
}
