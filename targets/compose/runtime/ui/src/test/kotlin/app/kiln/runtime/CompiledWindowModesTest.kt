package app.kiln.runtime

import android.app.UiModeManager
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import java.io.File
import java.time.Duration
import kotlin.math.roundToInt
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/**
 * KILN-21: `useTvMode`, `useWindowClass` and `setTvMode` in a compiled screen. The widths and
 * expected classes are conformance/platform.cases.json, which Chromium reads too
 * (conformance/platform.mjs).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-mdpi")
class CompiledWindowModesTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private class Window : WindowInfo {
        var widthDp by mutableStateOf(960.0)
        override val isWindowFocused = true
        override val containerSize: IntSize get() = IntSize(widthDp.roundToInt(), 540)
        override val containerDpSize: DpSize get() = DpSize(widthDp.dp, 540.dp)
    }

    @Before fun clear() = ShadowLog.clear()
    /** The service, not the qualifier, is what a Robolectric television needs. */
    private fun asTelevision() {
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(UiModeManager::class.java)).currentModeType =
            Configuration.UI_MODE_TYPE_TELEVISION
    }
    @After fun reset() = kilnUi_setTvMode(null)

    private fun settle() {
        compose.waitForIdle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(64))
        compose.waitForIdle()
    }

    private fun has(tag: String, expected: Boolean = true) = assertEquals(
        tag, expected, compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty(),
    )

    private fun tv(yes: Boolean) {
        has(if (yes) "tv-yes" else "tv-no")
        has(if (yes) "tv-no" else "tv-yes", false)
    }

    private fun click(tag: String) {
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.OnClick)
        settle()
    }

    private fun logs(tag: String) = ShadowLog.getLogs().filter { it.tag == tag }.map { it.msg }

    private fun screen() {
        compose.setContent { kiln.generated.m_screens.m_Modes_2e_tsx.Screen_Modes() }
        settle()
    }

    /** A real window of this device, without any override. */
    private fun device(tvMode: Boolean, windowClass: String) {
        screen()
        tv(tvMode)
        has("size-$windowClass")
    }

    @Test @Config(qualifiers = "w411dp-h891dp-mdpi")
    fun phone() = device(false, "compact")

    @Test @Config(qualifiers = "w800dp-h1280dp-mdpi")
    fun tablet() = device(false, "medium")

    @Test @Config(qualifiers = "w960dp-h540dp-television-mdpi")
    fun television() {
        asTelevision()
        device(true, "expanded")
    }

    @Test
    fun leanbackFeatureIsATelevisionToo() {
        shadowOf(RuntimeEnvironment.getApplication().packageManager)
            .setSystemFeature(PackageManager.FEATURE_LEANBACK, true)
        device(true, "expanded")
    }

    @Test
    fun classesByTheTableKeepStateAndRunNoBodyAgain() {
        val window = Window()
        compose.setContent {
            CompositionLocalProvider(LocalWindowInfo provides window) {
                kiln.generated.m_screens.m_Modes_2e_tsx.Screen_Modes()
            }
        }
        settle()
        click("outer")
        click("wide")
        val steps = JSONObject(File(System.getProperty("kiln.layout.fixtures"), "platform.cases.json").readText())
            .getJSONArray("steps")
        for (at in 0 until steps.length()) {
            val step = steps.getJSONObject(at)
            window.widthDp = step.getDouble("width")
            settle()
            has("size-${step.getString("class")}")
            has("outer-hit")
            has("narrow", step.isNull("wide"))
            if (!step.isNull("wide")) has("wide-${step.getString("wide")}")
        }
        assertEquals(listOf("Modes"), logs("kiln-body"))
        assertEquals(
            listOf("expanded", "medium", "compact", "expanded"),
            logs("kiln-effect").filterNot { it.endsWith("tv") },
        )
        // As `@media (min-width: 600px)`: a fraction below the threshold is still below it.
        for ((width, expected) in listOf(599.5 to "compact", 839.5 to "medium")) {
            window.widthDp = width
            settle()
            has("size-$expected")
        }
    }

    private fun override(detected: Boolean, expectedRuns: List<String>) {
        screen()
        tv(detected)
        click("outer")
        click("force-tv")
        tv(true)
        click("force-phone")
        tv(false)
        click("force-auto")
        tv(detected)
        has("outer-hit")
        assertEquals(listOf("Modes"), logs("kiln-body"))
        assertEquals(expectedRuns, logs("kiln-effect").filter { it.endsWith("tv") })
    }

    @Test
    fun setTvModeOverridesAPhone() = override(false, listOf("no-tv", "tv", "no-tv", "no-tv"))

    @Test @Config(qualifiers = "w960dp-h540dp-television-mdpi")
    fun setTvModeOverridesATelevision() {
        asTelevision()
        override(true, listOf("tv", "tv", "no-tv", "tv"))
    }

    /** One value for the application: a screen composed later sees it. */
    @Test
    fun theOverrideOutlivesTheScreen() {
        kilnUi_setTvMode(true)
        screen()
        tv(true)
    }
}
