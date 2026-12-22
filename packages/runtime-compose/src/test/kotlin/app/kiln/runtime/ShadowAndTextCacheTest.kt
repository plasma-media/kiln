package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h300dp-mdpi")
class ShadowAndTextCacheTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun drawFrame(view: View, width: Int = 400, height: Int = 300) {
        androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
        val looper = shadowOf(Looper.getMainLooper())
        looper.idleFor(java.time.Duration.ofMillis(32))
        looper.idle()
        view.forceLayout()
        (view as? ViewGroup)?.getChildAt(0)?.forceLayout()
        view.measure(
            View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
        )
        view.layout(0, 0, width, height)
        looper.idle()
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
            view.draw(Canvas(bitmap))
        } finally {
            bitmap.recycle()
        }
    }

    @Test
    fun shadowBitmapSurvivesSiblingRecompositionAndRecyclesOnChangeOrDispose() {
        KilnShadowStats.reset()
        var siblingWidth by mutableStateOf(80.0)
        var shadowColor by mutableStateOf(Color.Black)
        var showCard by mutableStateOf(true)
        var recompositions = 0

        compose.setContent {
            SideEffect { recompositions++ }
            val children = buildList {
                if (showCard) {
                    add(
                        LayoutNode(
                            key = "card",
                            style = LayoutStyle(width = LayoutLength(120.0), height = LayoutLength(80.0)),
                            paint = KilnPaint(
                                background = Color.White,
                                shadows = listOf(KilnShadow(0f, 4f, 8f, 0f, shadowColor)),
                            ),
                        ),
                    )
                }
                add(
                    LayoutNode(
                        key = "sibling",
                        style = LayoutStyle(width = LayoutLength(siblingWidth), height = LayoutLength(80.0)),
                        paint = KilnPaint(background = Color.Gray),
                    ),
                )
            }
            KilnLayout(LayoutNode("root", style = LayoutStyle(columnGap = 12.0), children = children))
        }
        val view = compose.activity.findViewById<View>(android.R.id.content)
        fun drawSettledFrame() {
            compose.waitForIdle()
            drawFrame(view)
        }
        drawSettledFrame()
        compose.runOnIdle {
            assertEquals(1, KilnShadowStats.bitmapCreations)
            assertEquals(0, KilnShadowStats.bitmapRecycles)
            siblingWidth = 140.0
        }

        // Recompose the sibling twice and verify that the card keeps its shadow bitmap.
        drawSettledFrame()
        compose.runOnIdle { siblingWidth = 100.0 }
        drawSettledFrame()
        compose.runOnIdle {
            assertTrue("Expected sibling recompositions >= 3, got $recompositions", recompositions >= 3)
            assertEquals(1, KilnShadowStats.bitmapCreations)
            assertEquals(0, KilnShadowStats.bitmapRecycles)
            shadowColor = Color.Red
        }
        drawSettledFrame()
        compose.runOnIdle {
            assertEquals(2, KilnShadowStats.bitmapCreations)
            assertEquals(1, KilnShadowStats.bitmapRecycles)
            showCard = false
        }
        drawSettledFrame()
        compose.runOnIdle {
            assertEquals(2, KilnShadowStats.bitmapCreations)
            assertEquals(2, KilnShadowStats.bitmapRecycles)
        }
    }

    @Test
    fun insetShadowDoesNotDoubleExpandAndHugeShadowIsBounded() {
        val insetPath = android.graphics.Path().apply {
            addRect(-21f, -21f, 121f, 101f, android.graphics.Path.Direction.CW)
        }
        val paint = android.graphics.Paint()
        val insetCached = CachedShadow(
            KilnShadow(0f, 0f, 10f, 0f, Color.Black, inset = true),
            insetPath,
            paint,
            density = 1f,
        )
        try {
            // For inset shadows, pad is 0 so bitmap matches path bounds (142x122), not double-expanded (184x164).
            val field = CachedShadow::class.java.getDeclaredField("bitmap").apply { isAccessible = true }
            val bitmap = field.get(insetCached) as Bitmap
            assertEquals(142, bitmap.width)
            assertEquals(122, bitmap.height)
        } finally {
            insetCached.recycle()
        }

        val hugePath = android.graphics.Path().apply {
            addRect(0f, 0f, 4000f, 4000f, android.graphics.Path.Direction.CW)
        }
        val hugeCached = CachedShadow(
            KilnShadow(0f, 0f, 12f, 0f, Color.Black, inset = false),
            hugePath,
            paint,
            density = 1f,
        )
        try {
            val field = CachedShadow::class.java.getDeclaredField("bitmap").apply { isAccessible = true }
            val bitmap = field.get(hugeCached) as Bitmap
            assertTrue("Expected bounded width <= 2048, got ${bitmap.width}", bitmap.width <= 2048)
            assertTrue("Expected bounded height <= 2048, got ${bitmap.height}", bitmap.height <= 2048)
            assertTrue("Expected bounded pixels <= 2097152, got ${bitmap.width.toLong() * bitmap.height}",
                bitmap.width.toLong() * bitmap.height <= 2_097_152L)
        } finally {
            hugeCached.recycle()
        }
    }

    @Test
    fun textEnvironmentIsSharedAcrossTreeAndMultiLineExplicitLineHeightUsesSinglePass() {
        KilnTextStats.reset()
        Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity)
            view.setContent {
                val items = (1..5).map { index ->
                    LayoutNode(
                        key = "text-$index",
                        style = LayoutStyle(width = LayoutLength(120.0)),
                        text = KilnText(
                            value = "Item $index with enough words to wrap across multiple lines",
                            size = 16f,
                            lineHeight = 24f,
                        ),
                    )
                }
                KilnLayout(LayoutNode("root", style = LayoutStyle(direction = FlexDirection.Column), children = items))
            }
            activity.setContentView(view)
            drawFrame(view)
            assertEquals(1, KilnTextStats.environmentsCreated)
            assertTrue(
                "Expected multi-line explicit lineHeight to use single-pass drawText, got ${KilnTextStats.singlePassLineHeightDraws}",
                KilnTextStats.singlePassLineHeightDraws >= 5,
            )
        }
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(64))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test
    fun nestedLayoutsShareTextEnvironmentWithTheSameComposeLocals() {
        KilnTextStats.reset()
        Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity)
            view.setContent {
                val cards = (1..5).map { index ->
                    LayoutNode("slot-$index", LayoutStyle(width = LayoutLength(120.0), height = LayoutLength(32.0))) {
                        KilnLayout(LayoutNode("card-$index", text = KilnText("Card $index", size = 16f)))
                    }
                }
                KilnLayout(LayoutNode("root", style = LayoutStyle(direction = FlexDirection.Column), children = cards))
            }
            activity.setContentView(view)
            drawFrame(view)
            assertEquals(1, KilnTextStats.environmentsCreated)
        }
    }
}
