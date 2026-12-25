package app.kiln.runtime

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import java.time.Duration
import kiln.generated.kiln34.contracts.fonts.KilnAppFonts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h300dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class KilnCustomFontTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun settle() {
        repeat(5) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            compose.waitForIdle()
        }
    }

    @Test
    fun customFontWidthMatchesMetricsForRegularAndBoldAndDiffersFromDefault() {
        var regularWidth = -1
        var boldWidth = -1
        var defaultWidth = -1
        var tightLineHeight = -1

        // "Movies" = 6 chars:
        // CustomSans Regular (16sp, 1.0em/char) -> 96dp
        // CustomSans Bold    (24sp, 1.25em/char) -> 180dp
        // CustomSans contentHeight = 1.60; at 20sp with line-height: 20sp -> kilnLineBox trims to 20dp
        compose.setContent {
            val defaultFf = rememberKilnFontFamily()
            CompositionLocalProvider(
                LocalKilnFontFamily provides defaultFf,
                LocalKilnCustomFonts provides KilnAppFonts,
            ) {
                val regStyle = kilnMergeTextStyle(
                    TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle),
                    declared = 3,
                    fontFamilyName = "CustomSans",
                )
                BasicText("Movies", style = regStyle, modifier = Modifier.onSizeChanged { regularWidth = it.width })

                val boldStyle = kilnMergeTextStyle(
                    TextStyle(fontSize = 24.sp, fontWeight = FontWeight(700), platformStyle = KilnDefaultPlatformTextStyle),
                    declared = 7,
                    fontFamilyName = "CustomSans",
                )
                BasicText("Movies", style = boldStyle, modifier = Modifier.onSizeChanged { boldWidth = it.width })

                val interStyle = kilnMergeTextStyle(
                    TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle),
                    declared = 3,
                )
                BasicText("Movies", style = interStyle, modifier = Modifier.onSizeChanged { defaultWidth = it.width })

                val tightStyle = kilnMergeTextStyle(
                    TextStyle(
                        fontSize = 20.sp,
                        fontWeight = FontWeight(400),
                        lineHeight = 20.sp,
                        lineHeightStyle = KilnDefaultLineHeightStyle,
                        platformStyle = KilnDefaultPlatformTextStyle,
                    ),
                    declared = 19,
                    fontFamilyName = "CustomSans",
                )
                BasicText(
                    "Movies",
                    style = tightStyle,
                    modifier = Modifier.onSizeChanged { tightLineHeight = it.height }.kilnLineBox(tightStyle),
                )
            }
        }
        settle()

        assertEquals("CustomSans Regular 16sp width (6 * 16 = 96dp)", 96, regularWidth)
        assertEquals("CustomSans Bold 24sp width (6 * 30 = 180dp)", 180, boldWidth)
        assertTrue(
            "CustomSans Regular ($regularWidth) must clearly differ from Inter ($defaultWidth)",
            kotlin.math.abs(regularWidth - defaultWidth) >= 25,
        )
        assertEquals("kilnLineBox with actual font contentHeight (1.60) trims 20sp line-height to 20dp", 20, tightLineHeight)
    }

    @Test
    fun missingFontAssetThrowsWithFontName() {
        val broken = mapOf("CustomSans".lowercase() to listOf(KilnFontAsset("kiln-fonts/does-not-exist.ttf", 400, false)))
        try {
            compose.setContent {
                CompositionLocalProvider(LocalKilnCustomFonts provides broken) {
                    rememberKilnCustomFontFamily("CustomSans", LocalKilnCustomFonts.current)
                }
            }
            compose.waitForIdle()
            fail("Expected IllegalStateException when font asset is missing")
        } catch (e: IllegalStateException) {
            assertTrue("Message must name font: ${e.message}", e.message?.contains("CustomSans") == true)
        }
    }

    @Test
    fun unregisteredFontFamilyThrowsWithFontName() {
        try {
            compose.setContent {
                CompositionLocalProvider(LocalKilnCustomFonts provides emptyMap()) {
                    rememberKilnCustomFontFamily("CustomSans", LocalKilnCustomFonts.current)
                }
            }
            compose.waitForIdle()
            fail("Expected IllegalStateException when font family is not provided")
        } catch (e: IllegalStateException) {
            assertTrue("Message must name font: ${e.message}", e.message?.contains("CustomSans") == true)
        }
    }
}
