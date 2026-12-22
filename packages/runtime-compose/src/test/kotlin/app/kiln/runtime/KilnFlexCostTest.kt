package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.FlexAlignItems
import androidx.compose.foundation.layout.FlexBox
import androidx.compose.foundation.layout.FlexBoxConfig
import androidx.compose.foundation.layout.FlexDirection as ComposeFlexDirection
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * KILN-12: what the leaves are asked under nested flex containers, `FlexBox` against `KilnFlex`,
 * with default CSS values (`align-items: stretch`, `flex: 0 1 auto`). Containers alternate
 * row/column; `branches` is the number of children of each container, counts are summed over leaves.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class KilnFlexCostTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var measures = 0
    private var minIntrinsics = 0
    private var maxIntrinsics = 0

    private inner class Leaf(val content: Int) : MeasurePolicy {
        override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
            measures++
            return layout(constraints.constrainWidth(content), constraints.constrainHeight(20)) {}
        }
        override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int {
            minIntrinsics++
            return 40
        }
        override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int): Int {
            maxIntrinsics++
            return content
        }
        override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int {
            minIntrinsics++
            return 20
        }
        override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int {
            maxIntrinsics++
            return 20
        }

        private fun Constraints.constrainWidth(value: Int) = value.coerceIn(minWidth, maxWidth)
        private fun Constraints.constrainHeight(value: Int) = value.coerceIn(minHeight, maxHeight)
    }

    private val row = FlexBoxConfig { alignItems(FlexAlignItems.Stretch) }
    private val column = FlexBoxConfig {
        direction(ComposeFlexDirection.Column)
        alignItems(FlexAlignItems.Stretch)
    }

    @Composable
    private fun Tree(case: Case, level: Int) {
        val modifier = if (level == 0) Modifier.width(200.dp) else Modifier
        val inner: @Composable () -> Unit = {
            repeat(case.branches) {
                if (level + 1 < case.depth) Tree(case, level + 1) else Layout(measurePolicy = Leaf(case.content))
            }
        }
        val vertical = level % 2 == 1
        if (case.kiln) KilnFlex(modifier, KilnFlexStyle(column = vertical)) { inner() }
        else FlexBox(modifier, config = if (vertical) column else row) { inner() }
    }

    private data class Case(val kiln: Boolean, val depth: Int, val content: Int, val branches: Int)

    @Test
    fun leafQueriesAtDepth1_3_5() {
        var shown by mutableStateOf<Case?>(null)
        compose.setContent {
            shown?.let { case -> key(case) { Tree(case, 0) } }
        }
        // Content 150 fits the 200 dp width in a chain; 300 has to shrink.
        for ((branches, content) in listOf(1 to 150, 1 to 300, 2 to 90, 2 to 300)) {
            for (depth in listOf(1, 3, 5)) {
                val (stock, own) = listOf(false, true).map { kiln ->
                    compose.runOnIdle {
                        measures = 0
                        minIntrinsics = 0
                        maxIntrinsics = 0
                        shown = Case(kiln, depth, content, branches)
                    }
                    compose.waitForIdle()
                    println(
                        "FLEX-COST branches=$branches content=$content depth=$depth " +
                            "${if (kiln) "KilnFlex" else "FlexBox "} measure=$measures " +
                            "minIntrinsic=$minIntrinsics maxIntrinsic=$maxIntrinsics",
                    )
                    measures to minIntrinsics + maxIntrinsics
                }
                var leaves = 1
                repeat(depth) { leaves *= branches }
                assertEquals("KilnFlex measures a leaf once", leaves, own.first)
                assertTrue("KilnFlex asks no more than FlexBox: $own / $stock", own.second <= stock.second)
            }
        }
    }
}
