package app.kiln.runtime

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.animation.core.LinearEasing
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.innerShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.unit.dp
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
        fun color(value: String) = if (value == "transparent") Color.Transparent
            else Color(android.graphics.Color.parseColor(value))
        val normalBg = color(fixture.getString("background"))
        val focusedBg = color(fixture.getString("focusedBackground"))
        val normalShadow = fixture.getString("normal").split(' ')
        val focusedShadow = fixture.getString("focused").split(' ')
        val normalSpread = normalShadow[4].removeSuffix("px").toFloat()
        val normalShadowColor = color(normalShadow[5])
        val focusedSpread = focusedShadow[4].removeSuffix("px").toFloat()
        val focusedShadowColor = color(focusedShadow[5])
        val duration = fixture.getDouble("duration")

        val bgAnim = KilnReversingTrack(normalBg, KilnPremultipliedColorConverter)
        val focusVisibleState = mutableStateOf(false)
        val bgColorState = mutableStateOf(normalBg)
        val id = focusId("page", "row", "control", "button")
        val focus = KilnFocus(
            mapOf("row" to FocusGroup("page", "page", FocusKind.Shelf, listOf(id))),
            listOf(FocusTarget(id, "row")),
            route = "page",
            clearFocus = {},
        )
        var rect = emptyList<Int>()
        Robolectric.buildActivity(ComponentActivity::class.java).use { activity ->
            val owner = activity.setup().get()
            val view = ComposeView(owner).apply {
                setContent {
                    val vis = focusVisibleState.value
                    val spread = if (vis) focusedSpread else normalSpread
                    val shColor = if (vis) focusedShadowColor else normalShadowColor
                    Box(Modifier.size(200.dp, 100.dp)) {
                        Box(
                            Modifier
                                .offset(bounds.getDouble(0).dp, bounds.getDouble(1).dp)
                                .size(bounds.getDouble(2).dp, bounds.getDouble(3).dp)
                                .background(bgColorState.value)
                                .then(
                                    if (spread > 0f && shColor.alpha > 0f) {
                                        Modifier.innerShadow(RectangleShape, Shadow(radius = 0.dp, spread = spread.dp, color = shColor))
                                    } else Modifier,
                                )
                                .kilnFocusTarget(focus, id)
                                .onGloballyPositioned {
                                    val position = it.positionInRoot()
                                    rect = listOf(position.x.toInt(), position.y.toInt(), it.size.width, it.size.height)
                                },
                        )
                    }
                }
            }
            owner.setContentView(view)
            fun render(mode: String, time: Double) {
                bgColorState.value = bgAnim.sample(time)
                val looper = shadowOf(Looper.getMainLooper())
                looper.idleFor(Duration.ofMillis(32))
                view.forceLayout()
                view.getChildAt(0)?.forceLayout()
                view.measure(
                    View.MeasureSpec.makeMeasureSpec(200, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(100, View.MeasureSpec.EXACTLY),
                )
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
            focusVisibleState.value = focus.focusVisible
            bgAnim.update(focusedBg, durationMs = duration, easing = LinearEasing, nowMs = 0.0)
            val entering = bgAnim.sample(duration / 2)
            assertNotEquals(normalBg, entering)
            assertNotEquals(focusedBg, entering)
            render("focused", duration)
            focus.pointerMove(id)
            assertEquals(id, focus.focus)
            focusVisibleState.value = focus.focusVisible
            bgAnim.update(normalBg, durationMs = duration, easing = LinearEasing, nowMs = duration)
            assertEquals(entering, bgAnim.sample(duration * 1.5))
            render("normal", duration * 2)
        }
    }
}
