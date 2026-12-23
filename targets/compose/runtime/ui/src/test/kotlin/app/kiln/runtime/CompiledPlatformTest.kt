package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.performSemanticsAction
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/**
 * KILN-21: conformance/scripts/platform-screens.mjs compiled for Android: every form of a platform
 * condition keeps the Android branch. The web platforms run the same screen in Vite
 * (conformance/targets/platform.test.ts).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CompiledPlatformTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun exists(tag: String) = compose.onAllNodes(androidx.compose.ui.test.hasTestTag(tag), useUnmergedTree = true)
        .fetchSemanticsNodes().isNotEmpty()

    @Test
    fun onlyAndroidBranchesRunOnAndroid() {
        compose.setContent { kiln.generated.m_screens.m_Forms_2e_tsx.Screen_Forms() }
        compose.waitForIdle()
        val forms = listOf("show", "noteq", "not", "and", "or", "alias", "switch", "ternary", "attr", "memo", "root", "tv", "gone", "child")
        for (form in forms) {
            val (live, dead) = if (form == "tv" || form == "gone") "no" to "yes" else "yes" to "no"
            assertEquals("live $form", true, exists("mk-$form-$live"))
            assertEquals("dead $form", false, exists("mk-$form-$dead"))
        }
        assertEquals(true, exists("mk-signal-off").not() && exists("mk-signal-or"))
        assertEquals(false, exists("mk-signal-and"))

        ShadowLog.clear()
        compose.onNodeWithTag("run").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(64))
        assertEquals(
            listOf("h-if-yes", "h-ternary-yes", "h-and-yes", "h-or-yes", "h-switch-no", "h-return-yes",
                "h-spread-yes", "h-source-yes", "h-assign-yes").map { "mk-$it" }.sorted(),
            ShadowLog.getLogs().filter { it.tag == "kiln" }.map { it.msg }.sorted(),
        )
        // The handler's `if (flags.isAndroid) setOn(true)` took effect.
        assertEquals(true, exists("mk-signal-and"))
    }
}
