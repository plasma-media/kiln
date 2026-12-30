package app.kiln.runtime

import androidx.compose.runtime.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** KILN-99: the getter of a prop is one object which follows the latest one given by the caller. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class KilnPropTest {
    @get:Rule val compose = createComposeRule()

    @Test fun getterStaysAndGivesWhatTheCallerGivesNow() {
        var given by mutableStateOf("first")
        val getters = mutableListOf<Any>()
        lateinit var value: () -> String
        lateinit var handler: () -> () -> String
        lateinit var seen: State<String>
        lateinit var handled: State<String>
        compose.setContent {
            // Plain values: only a new function tells the component of them.
            val now = given
            value = kilnProp { now }
            handler = kilnHandlerProp { now }
            getters.add(value); getters.add(handler)
            // What an effect or a memo does: it keeps the getter it got first and reads through it.
            seen = remember { derivedStateOf { value() } }
            handled = remember { derivedStateOf { handler()() } }
        }
        compose.runOnIdle { assertEquals("first first", seen.value + " " + handled.value) }
        compose.runOnIdle { given = "second" }
        compose.runOnIdle {
            assertEquals("second second", seen.value + " " + handled.value)
            assertEquals("second", value())
        }
        assertSame(getters[0], getters[getters.size - 2])
        assertSame(getters[1], getters.last())
    }
}
