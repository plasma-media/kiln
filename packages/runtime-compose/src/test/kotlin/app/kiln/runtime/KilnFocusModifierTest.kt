package app.kiln.runtime

import android.os.Looper
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.ComposeView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h300dp-mdpi")
class KilnFocusModifierTest {
    @Test
    fun retryingPlacementKeepsTheSameRequestAndMaterialization() {
        val id = "card"
        val groups = mapOf("row" to FocusGroup("home", "page", FocusKind.Shelf, listOf(id)))
        val materialized = mutableListOf<FocusRequest>()
        val cancelled = mutableListOf<FocusRequest>()
        val focus = KilnFocus(
            groups, listOf(FocusTarget(id, "row")), "home", clearFocus = {},
            materialize = { request, _ ->
                materialized.add(request)
                ({ cancelled.add(request); Unit })
            },
        )
        focus.request(id)
        val pending = requireNotNull(focus.pending)
        var requestCount = 0
        focus.mount(id) {
            requestCount++
            if (requestCount == 2) focus.confirm(id)
        }

        assertEquals(true, focus.placed(pending))
        assertEquals(pending, focus.pending)
        assertEquals(emptyList<FocusRequest>(), cancelled)
        assertEquals(true, focus.placed(pending))
        assertEquals(id, focus.focus)
        assertNull(focus.pending)
        assertEquals(listOf(pending), materialized)
        assertEquals(listOf(pending), cancelled)
        assertEquals(false, focus.placed(pending))
    }

    private fun frame(view: ComposeView) {
        androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
        val looper = shadowOf(Looper.getMainLooper())
        looper.idleFor(java.time.Duration.ofMillis(32))
        looper.idle()
        view.forceLayout()
        view.getChildAt(0)?.forceLayout()
        view.measure(
            View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY),
        )
        view.layout(0, 0, 400, 300)
        looper.idle()
    }

    @Test
    fun requestFocusOnDetachedTargetDoesNotThrowAndStaysPending() {
        val id = "home/row/a/button"
        val groups = mapOf("row" to FocusGroup("home", "page", FocusKind.Shelf, listOf(id)))
        val targets = listOf(FocusTarget(id, "row", centerX = 50.0, centerY = 30.0))
        val focus = KilnFocus(groups, targets, "home", clearFocus = {})
        var attachModifier by mutableStateOf(false)

        Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity)
            view.setContent {
                val targetModifier = Modifier.kilnFocusTarget(focus, id)
                val node = LayoutNode(
                    key = id,
                    style = LayoutStyle(width = LayoutLength(100.0), height = LayoutLength(60.0)),
                    modifier = if (attachModifier) targetModifier else Modifier,
                )
                KilnLayout(LayoutNode("root", children = listOf(node)))
            }
            activity.setContentView(view)
            frame(view)

            // FocusRequester is mounted via DisposableEffect but not attached to a FocusTargetNode yet.
            focus.request(id)
            assertNull(focus.focus)
            assertEquals(id, focus.pending?.target)

            // Once attached, placed() confirms focus.
            attachModifier = true
            frame(view)
            val pending = requireNotNull(focus.pending)
            assertEquals(true, focus.placed(pending))
            frame(view)
            assertEquals(id, focus.focus)
            assertNull(focus.pending)
        }
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(64))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test
    fun requestFocusCatchesIllegalStateExceptionAndStaysPending() {
        val id = "home/row/a/button"
        val groups = mapOf("row" to FocusGroup("home", "page", FocusKind.Shelf, listOf(id)))
        val targets = listOf(FocusTarget(id, "row", centerX = 50.0, centerY = 30.0))
        val focus = KilnFocus(groups, targets, "home", clearFocus = {})

        Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity)
            view.setContent {
                val targetModifier = Modifier.kilnFocusTarget(focus, id, FocusRequester.Default)
                KilnLayout(
                    LayoutNode(
                        "root",
                        children = listOf(
                            LayoutNode(
                                key = id,
                                style = LayoutStyle(width = LayoutLength(100.0), height = LayoutLength(60.0)),
                                modifier = Modifier.also { targetModifier },
                            ),
                        ),
                    ),
                )
            }
            activity.setContentView(view)
            frame(view)

            // FocusRequester.Default.requestFocus() throws IllegalStateException; runCatching must absorb it.
            focus.request(id)
            assertNull(focus.focus)
            assertEquals(id, focus.pending?.target)
        }
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(64))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test
    fun mouseHoverOnEnterAndOnlyPrimaryButtonActivates() {
        val id = "home/row/a/button"
        val groups = mapOf("row" to FocusGroup("home", "page", FocusKind.Shelf, listOf(id)))
        val targets = listOf(FocusTarget(id, "row", centerX = 50.0, centerY = 30.0))
        val activated = mutableListOf<String>()
        val focus = KilnFocus(groups, targets, "home", clearFocus = {}, activate = { target, _ ->
            activated += target
        })

        Robolectric.buildActivity(ComponentActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            val view = ComposeView(activity)
            view.setContent {
                val node = LayoutNode(
                    key = id,
                    style = LayoutStyle(width = LayoutLength(100.0), height = LayoutLength(60.0)),
                    modifier = Modifier.kilnFocusTarget(focus, id),
                )
                KilnLayout(LayoutNode("root", children = listOf(node)))
            }
            activity.setContentView(view)
            frame(view)

            fun mouseEvent(action: Int, buttonState: Int, downTime: Long, eventTime: Long): MotionEvent {
                val props = arrayOf(MotionEvent.PointerProperties().apply {
                    this.id = 0
                    toolType = MotionEvent.TOOL_TYPE_MOUSE
                })
                val coords = arrayOf(MotionEvent.PointerCoords().apply {
                    x = 50f
                    y = 30f
                })
                return MotionEvent.obtain(
                    downTime, eventTime, action, 1, props, coords,
                    0, buttonState, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0,
                )
            }

            // Hover enter without any subsequent move must set hover immediately.
            val t0 = android.os.SystemClock.uptimeMillis()
            val enter = mouseEvent(MotionEvent.ACTION_HOVER_ENTER, 0, t0, t0)
            try {
                view.dispatchGenericMotionEvent(enter)
            } finally {
                enter.recycle()
            }
            frame(view)
            assertEquals(id, focus.hover)
            assertEquals(FocusModality.Pointer, focus.modality)

            // Secondary mouse button press/release must not press or activate.
            val t1 = t0 + 20
            val rightDown = mouseEvent(MotionEvent.ACTION_DOWN, MotionEvent.BUTTON_SECONDARY, t1, t1)
            val rightUp = mouseEvent(MotionEvent.ACTION_UP, 0, t1, t1 + 10)
            try {
                view.dispatchTouchEvent(rightDown)
                assertNull(focus.active)
                view.dispatchTouchEvent(rightUp)
            } finally {
                rightDown.recycle()
                rightUp.recycle()
            }
            frame(view)
            assertEquals(emptyList<String>(), activated)

            // Primary mouse button press/release activates once.
            val t2 = t1 + 40
            val leftDown = mouseEvent(MotionEvent.ACTION_DOWN, MotionEvent.BUTTON_PRIMARY, t2, t2)
            val leftUp = mouseEvent(MotionEvent.ACTION_UP, 0, t2, t2 + 10)
            try {
                view.dispatchTouchEvent(leftDown)
                assertEquals(id, focus.active)
                view.dispatchTouchEvent(leftUp)
            } finally {
                leftDown.recycle()
                leftUp.recycle()
            }
            frame(view)
            assertEquals(listOf(id), activated)
        }
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(64))
        shadowOf(Looper.getMainLooper()).idle()
    }
}
