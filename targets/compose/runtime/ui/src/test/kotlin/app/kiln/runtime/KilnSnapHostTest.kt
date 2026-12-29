package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** KILN-91: an element with `scroll-snap-align` notices that the container around it is another one. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class KilnSnapHostTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun theNewContainerLearnsTheAlignment() {
        val first = KilnSnapHost()
        val second = KilnSnapHost()
        var host by mutableStateOf(first)
        compose.setContent {
            CompositionLocalProvider(LocalKilnSnapHost provides host) { Box(Modifier.kilnSnapArea(KilnSnapAlign.Start)) }
        }
        compose.waitForIdle()
        assertEquals(KilnSnapAlign.Start, first.align)
        assertEquals(KilnSnapAlign.None, second.align)

        host = second
        compose.waitForIdle()
        assertEquals(KilnSnapAlign.Start, second.align)
    }
}
