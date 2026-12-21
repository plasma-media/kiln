package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w200dp-h100dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class FocusPaintTest {
    @Test
    fun cssFocusVisibleTransitionsInsideControl() {
        val fixtures = File(requireNotNull(System.getProperty("kiln.layout.fixtures")))
        val fixture = JSONObject(fixtures.resolve("focus/paint.json").readText())
        val bounds = fixture.getJSONArray("rect")
        val style = LayoutStyle(
            position = LayoutPosition.Absolute,
            inset = LayoutEdges(LayoutLength(bounds.getDouble(1)), null, null, LayoutLength(bounds.getDouble(0))),
            width = LayoutLength(bounds.getDouble(2)), height = LayoutLength(bounds.getDouble(3)),
        )
        fun color(value: String) = if (value == "transparent") Color.Transparent
            else Color(android.graphics.Color.parseColor(value))
        fun resolve(visible: Boolean): KilnStyleFrame {
            val shadow = fixture.getString(if (visible) "focused" else "normal").split(' ')
            val paint = KilnPaint(
                background = color(fixture.getString(if (visible) "focusedBackground" else "background")),
                shadows = listOf(KilnShadow(0f, 0f, 0f, shadow[4].removeSuffix("px").toFloat(), color(shadow[5]), inset = true)),
            )
            return KilnStyleFrame(style, paint)
        }
        val background = KilnLonghand({ it.paint.background },
            { frame, value -> frame.copy(paint = frame.paint.copy(background = value)) }, ::interpolateColor)
        val duration = fixture.getDouble("duration")
        val clock = KilnAnimatedStyle(resolve(false),
            listOf(background.transition(KilnTiming(duration, easing = KilnEasing.Linear))), now = 0.0)
        val frameState = mutableStateOf(clock.sample(0.0))
        val id = focusId("page", "row", "control", "button")
        val focus = KilnFocus(mapOf("row" to FocusGroup("page", "page", FocusKind.Shelf, listOf(id))),
            listOf(FocusTarget(id, "row")), route = "page", clearFocus = {})
        var rect = emptyList<Int>()
        Robolectric.buildActivity(ComponentActivity::class.java).use { activity ->
            val owner = activity.setup().get()
            val view = ComposeView(owner).apply {
                setContent {
                    val frame = frameState.value
                    val control = LayoutNode(id, frame.layout, paint = frame.paint,
                        modifier = Modifier.kilnFocusTarget(focus, id).onGloballyPositioned {
                            val position = it.positionInRoot()
                            rect = listOf(position.x.toInt(), position.y.toInt(), it.size.width, it.size.height)
                        })
                    KilnLayout(LayoutNode("root", children = listOf(control)))
                }
            }
            owner.setContentView(view)
            fun render(mode: String, time: Double) {
                frameState.value = clock.sample(time)
                val looper = shadowOf(Looper.getMainLooper())
                looper.idleFor(Duration.ofMillis(32))
                view.forceLayout()
                view.getChildAt(0)?.forceLayout()
                view.measure(View.MeasureSpec.makeMeasureSpec(200, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(100, View.MeasureSpec.EXACTLY))
                view.layout(0, 0, 200, 100)
                looper.idle()
                assertEquals(List(4, bounds::getInt), rect)
                val bitmap = Bitmap.createBitmap(200, 100, Bitmap.Config.ARGB_8888)
                try {
                    bitmap.eraseColor(android.graphics.Color.WHITE)
                    view.draw(Canvas(bitmap))
                    val points = fixture.getJSONArray("points")
                    val pixels = fixture.getJSONObject("pixels").getJSONArray(mode)
                    for (index in 0 until points.length()) {
                        val point = points.getJSONArray(index)
                        val expected = pixels.getJSONArray(index)
                        val argb = android.graphics.Color.argb(expected.getInt(3), expected.getInt(0), expected.getInt(1), expected.getInt(2))
                        assertEquals("$mode probe $index", argb, bitmap.getPixel(point.getInt(0), point.getInt(1)))
                    }
                } finally {
                    bitmap.recycle()
                }
            }
            render("normal", 0.0)
            focus.request(id)
            assertEquals(id, focus.focus)
            clock.updateFocus(focus, id, 0.0) { _, visible -> resolve(visible) }
            val entering = clock.sample(duration / 2).paint.background
            assertNotEquals(resolve(false).paint.background, entering)
            assertNotEquals(resolve(true).paint.background, entering)
            render("focused", duration)
            focus.pointerMove(id)
            assertEquals(id, focus.focus)
            clock.updateFocus(focus, id, duration) { _, visible -> resolve(visible) }
            assertEquals(entering, clock.sample(duration * 1.5).paint.background)
            render("normal", duration * 2)
        }
    }
}
