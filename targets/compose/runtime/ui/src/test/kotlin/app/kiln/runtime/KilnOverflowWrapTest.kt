package app.kiln.runtime

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Current behaviour, not the CSS one: Compose breaks a word which is longer than its line also with
 * `overflow-wrap: normal`, where Chromium keeps it in one line of 20 dp and lets it stick out.
 * Awaiting the owner: docs/dev/compose-differences.md, section 5, `overflow-wrap: normal`.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w960dp-h720dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class KilnOverflowWrapTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun composeBreaksALongWordAndKilnKeepsItWhole() {
        val words = listOf(
            Triple("cyrillic", "Достопримечательности", 40),
            Triple("url", "https://example.org/catalog/item42", 120),
            Triple("file", "Season_01_Episode_02_2160p.mkv", 120),
        )
        compose.setContent {
            KilnScreenHost {
                Column {
                    for ((tag, word, width) in words) for (whole in listOf(false, true)) {
                        BasicText(
                            text = word,
                            modifier = Modifier.width(width.dp).testTag("$tag$whole")
                                .then(if (whole) Modifier.kilnWholeWords() else Modifier),
                            style = kilnMergeTextStyle(
                                TextStyle(
                                    fontSize = 14.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle,
                                    lineHeight = 20.sp, lineHeightStyle = KilnDefaultLineHeightStyle,
                                ),
                                // Size and line height are its own.
                                declared = 2 or 16,
                            ),
                        )
                    }
                }
            }
        }
        // Density 1: pixels are dp.
        fun heights(whole: Boolean) = words.map { compose.onNodeWithTag("${it.first}$whole").fetchSemanticsNode().size.height }
        assertEquals(listOf(100, 60, 40), heights(false))
        // A word stays whole; a URL and a file name still wrap where Android allows: after `/`, `.` and `_`.
        assertEquals(listOf(20, 60, 40), heights(true))
        // The box keeps the width it was given.
        for ((tag, _, width) in words) {
            assertEquals(width, compose.onNodeWithTag("${tag}true").fetchSemanticsNode().size.width)
        }
    }
}
