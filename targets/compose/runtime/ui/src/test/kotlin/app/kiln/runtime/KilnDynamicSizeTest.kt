package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h300dp-mdpi")
class KilnDynamicSizeTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun hundredDynamicWidthChangesCauseZeroRecompositions() {
        val progress = mutableDoubleStateOf(20.0)
        var parentCompositions = 0
        var barCompositions = 0
        var childCompositions = 0
        var measuredW = -1

        compose.setContent {
            SideEffect { parentCompositions++ }
            Column(modifier = Modifier.size(200.dp, 40.dp)) {
                SideEffect { barCompositions++ }
                Box(
                    modifier = Modifier
                        .kilnDynamicSize(
                            width = { progress.doubleValue },
                            widthPercent = true,
                            basisW = 200.0,
                            fallbackWidth = 40.0,
                            minWidth = 10.0,
                            maxWidth = 180.0,
                        )
                        .onSizeChanged { measuredW = it.width },
                ) {
                    SideEffect { childCompositions++ }
                }
            }
        }
        compose.waitForIdle()
        assertEquals(40, measuredW)
        val initialParent = parentCompositions
        val initialBar = barCompositions
        val initialChild = childCompositions

        for (i in 1..100) {
            compose.runOnIdle { progress.doubleValue = (i % 100).toDouble() }
            compose.waitForIdle()
        }

        // 100 % 100 == 0 -> clamped to minWidth = 10
        assertEquals(10, measuredW)
        assertEquals("parent must not recompose", initialParent, parentCompositions)
        assertEquals("bar must not recompose", initialBar, barCompositions)
        assertEquals("child must not recompose", initialChild, childCompositions)
    }

    @Test
    fun invalidValuesFallBackToClassAndMinMaxApplies() {
        val progress = mutableDoubleStateOf(50.0)
        var measuredW = -1

        compose.setContent {
            Row(modifier = Modifier.size(200.dp, 40.dp)) {
                Box(
                    modifier = Modifier
                        .kilnDynamicSize(
                            width = { progress.doubleValue },
                            widthPercent = true,
                            basisW = 200.0,
                            fallbackWidth = 60.0,
                            minWidth = 20.0,
                            maxWidth = 150.0,
                        )
                        .onSizeChanged { measuredW = it.width },
                )
            }
        }
        compose.waitForIdle()
        assertEquals(100, measuredW)

        // Clamped to maxWidth
        compose.runOnIdle { progress.doubleValue = 95.0 }
        compose.waitForIdle()
        assertEquals(150, measuredW)

        // Clamped to minWidth
        compose.runOnIdle { progress.doubleValue = 2.0 }
        compose.waitForIdle()
        assertEquals(20, measuredW)

        // Negative, NaN, Infinity -> fall back to class width (60)
        for (bad in listOf(-10.0, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY)) {
            compose.runOnIdle { progress.doubleValue = bad }
            compose.waitForIdle()
            assertEquals("bad value $bad must fall back to class", 60, measuredW)
        }
    }

    @Test
    fun kilnFlexDynamicWidthUpdatesWithZeroRecompositions() {
        val px = mutableDoubleStateOf(80.0)
        var parentCompositions = 0
        var measuredW = -1

        compose.setContent {
            SideEffect { parentCompositions++ }
            KilnFlex(modifier = Modifier.size(200.dp, 40.dp), style = KilnFlexStyle(column = false)) {
                Box(
                    modifier = Modifier
                        .kilnFlexItem(
                            KilnFlexItem(
                                width = 30.0,
                                dynamicWidth = { px.doubleValue },
                                dynamicWidthPercent = false,
                            ),
                        )
                        .onSizeChanged { measuredW = it.width },
                )
            }
        }
        compose.waitForIdle()
        assertEquals(80, measuredW)
        val initialParent = parentCompositions

        for (i in 1..100) {
            compose.runOnIdle { px.doubleValue = 40.0 + i }
            compose.waitForIdle()
        }
        assertEquals(140, measuredW)
        assertEquals("KilnFlex parent must not recompose", initialParent, parentCompositions)

        // Invalid value falls back to class width 30
        compose.runOnIdle { px.doubleValue = -5.0 }
        compose.waitForIdle()
        assertEquals(30, measuredW)
    }

    @Test
    fun percentWithIndefiniteBasisFallsBackToClass() {
        val pct = mutableDoubleStateOf(50.0)
        var measuredW = -1

        compose.setContent {
            Box(
                modifier = Modifier
                    .kilnDynamicSize(
                        width = { pct.doubleValue },
                        widthPercent = true,
                        basisW = null,
                        fallbackWidth = 45.0,
                    )
                    .onSizeChanged { measuredW = it.width },
            )
        }
        compose.waitForIdle()
        assertEquals(45, measuredW)
    }

    @Test
    fun minWidthWinsOverMaxWidth() {
        val w = mutableDoubleStateOf(100.0)
        var measuredW = -1
        compose.setContent {
            Box(
                modifier = Modifier
                    .kilnDynamicSize(
                        width = { w.doubleValue },
                        widthPercent = false,
                        minWidth = 120.0,
                        maxWidth = 80.0,
                    )
                    .onSizeChanged { measuredW = it.width },
            )
        }
        compose.waitForIdle()
        assertEquals("min-width must win over max-width per CSS", 120, measuredW)
    }
}
