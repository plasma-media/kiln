package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** KILN-98: what a `VirtualList` tells its screen, and when, as on the web (conformance/virtual-list.mjs). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-television-mdpi")
class KilnListCallbacksTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val registry = KilnVirtualListRegistry()
    private val told = mutableListOf<String>()
    private var items by mutableStateOf(List(40) { "n$it" })
    private var width by mutableStateOf(100)

    /** A column of 100 px: cards of 32 px. */
    private fun show() {
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                // A new handler in each composition is not news.
                val seen = width
                KilnVirtualList(
                    items = items, keyed = { it }, itemSize = 32.0, overscan = 0.0, prefetch = 0.0, id = "l",
                    onVisibleKeys = { told += "visible.${it.joinToString("-")}".also { seen.hashCode() } },
                    onAnchorChange = { key, offset -> told += "anchor.$key.${offset.toInt()}".also { seen.hashCode() } },
                    modifier = Modifier.width(seen.dp).height(100.dp),
                ) { _, _ -> Box(Modifier.size(50.dp, 32.dp)) }
            }
        }
        compose.waitForIdle()
    }

    private fun after(change: () -> Unit): List<String> {
        compose.runOnUiThread { told.clear(); change() }
        compose.waitForIdle()
        return told.toList()
    }

    private fun scroll(pixels: Float) = after { MainScope().launch { registry.lists.getValue("l").state.scrollBy(pixels) } }

    /** `onReachEnd` fires by the last item in view, not one kept beyond it (`overscan`). */
    @Test fun theEndIsNearByWhatIsInView() {
        var ends = 0
        compose.setContent {
            CompositionLocalProvider(LocalKilnVirtualListRegistry provides registry) {
                KilnVirtualList(
                    items = items.take(20), keyed = { it }, itemSize = 32.0, overscan = 3.0, prefetch = 3.0, id = "l",
                    onReachEnd = { ends++ }, modifier = Modifier.width(100.dp).height(96.dp),
                ) { _, _ -> Box(Modifier.size(50.dp, 32.dp)) }
            }
        }
        compose.waitForIdle()
        // The 17th of 20 comes into view past 416.
        scroll(400f)
        assertEquals(0, ends)
        scroll(20f)
        assertEquals(1, ends)
        scroll(20f)
        assertEquals(1, ends)
    }

    /** The defaults are those of the web (conformance/virtual-list.mjs): 2 items of 100 on each side. */
    @Test fun theDefaultsKeepTwoItemsOnEachSide() {
        assertEquals(200.0 to 200.0, kilnKeptExtent(null, null, null, null))
        assertEquals(312.0 to 312.0, kilnKeptExtent(null, 156.0, null, null))
        assertEquals(64.0 to 64.0, kilnKeptExtent(32.0, 156.0, null, null))
        assertEquals(400.0 to 100.0, kilnKeptExtent(null, null, 1.0, 4.0))
    }

    @Test fun onlyNewsIsTold() {
        show()
        assertEquals(listOf("anchor.n0.0", "visible.n0-n1-n2-n3"), told)
        assertEquals(listOf("anchor.n0.8"), scroll(8f))
        assertEquals(emptyList<String>(), after { width = 90 })
        assertEquals(emptyList<String>(), after { items = items.toList() })
        // The same indices are in view: only the keys tell that the order changed.
        assertEquals(listOf("visible.n0-n2-n1-n3"), after {
            items = items.toMutableList().also { it[1] = "n2"; it[2] = "n1" }
        })
    }
}
