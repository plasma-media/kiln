package app.kiln.runtime

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFontFamilyResolver
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalLocaleList
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.ParagraphIntrinsics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.createFontFamilyResolver
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection as ComposeDirection
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt

enum class KilnWhiteSpace { Normal, Nowrap, PreLine }
enum class KilnWordBreak { Normal, BreakAll, KeepAll }

data class KilnText(
    val value: String,
    val size: Float,
    val weight: Int = 400,
    val lineHeight: Float? = null,
    val letterSpacing: Float = 0f,
    val color: Color = Color.Black,
    val align: TextAlign = TextAlign.Start,
    val whiteSpace: KilnWhiteSpace = KilnWhiteSpace.Normal,
    val ellipsis: Boolean = false,
    val maxLines: Int? = null,
    val wordBreak: KilnWordBreak = KilnWordBreak.Normal,
    val wrapAnywhere: Boolean = false,
    val italic: Boolean = false,
    val tabular: Boolean = false,
    val underline: Boolean = false,
    val uppercase: Boolean = false,
)

internal data class PreparedText(val intrinsic: LayoutIntrinsic, val modifier: Modifier)

private val collapsible = Regex("[ \\t\\r\\n\\u000c]+")
// Inter 4.1 static faces share these hhea and OS/2 sTypo metrics.
private data class CssLineBox(val height: Float, val size: Float) {
    val ascent = 1984f * size / 2048
    val descent = 494f * size / 2048
    val baseline = ascent + (height - ascent - descent) / 2
}

private val lineBreaks = Regex("\\r\\n?|\\n")

internal object KilnTextStats {
    var environmentsCreated = 0
    var singlePassLineHeightDraws = 0
    fun reset() {
        environmentsCreated = 0
        singlePassLineHeightDraws = 0
    }
}

internal class KilnTextEnvironment(
    val context: Context,
    val fontFamily: FontFamily,
    val resolver: FontFamily.Resolver,
    val composeResolver: FontFamily.Resolver,
    val measurer: TextMeasurer,
    val density: Density,
    val direction: ComposeDirection,
    val localeList: LocaleList,
)

internal val LocalKilnTextEnvironment = staticCompositionLocalOf<KilnTextEnvironment?> { null }

@Composable
internal fun rememberKilnTextEnvironment(): KilnTextEnvironment {
    val inherited = LocalKilnTextEnvironment.current
    val context = LocalContext.current
    val density = LocalDensity.current
    val direction = LocalLayoutDirection.current
    val composeResolver = LocalFontFamilyResolver.current
    val localeList = LocalLocaleList.current
    if (inherited != null && inherited.context === context && inherited.density == density &&
        inherited.direction == direction && inherited.composeResolver === composeResolver &&
        inherited.localeList == localeList
    ) return inherited

    val fontFamily = remember(context.assets) {
        FontFamily(
            Font("inter/inter_regular.ttf", context.assets, FontWeight.Normal),
            Font("inter/inter_medium.ttf", context.assets, FontWeight.Medium),
            Font("inter/inter_semibold.ttf", context.assets, FontWeight.SemiBold),
            Font("inter/inter_bold.ttf", context.assets, FontWeight.Bold),
        )
    }
    val resolver = remember(context) { createFontFamilyResolver(context) }
    return remember(context, fontFamily, resolver, composeResolver, density, direction, localeList) {
        KilnTextStats.environmentsCreated++
        val measurer = TextMeasurer(composeResolver, localeList, density, direction, cacheSize = 64)
        KilnTextEnvironment(context, fontFamily, resolver, composeResolver, measurer, density, direction, localeList)
    }
}

@Composable
internal fun KilnText.prepare(
    direction: ComposeDirection,
    clip: Boolean,
    interactive: Boolean,
    env: KilnTextEnvironment = rememberKilnTextEnvironment(),
): PreparedText {
    val fontFamily = env.fontFamily
    val resolver = env.resolver
    val measurer = env.measurer
    val density = env.density
    return remember(this, direction, clip, interactive, env) {
        val collapsed = if (whiteSpace == KilnWhiteSpace.PreLine) {
            value.split(lineBreaks).joinToString("\n") { it.replace(collapsible, " ").trim(' ') }
        } else value.replace(collapsible, " ").trim(' ')
        val input = AnnotatedString(if (uppercase) collapsed.uppercase() else collapsed)
        val style = TextStyle(
            fontFamily = fontFamily, fontWeight = FontWeight(weight), fontSize = size.sp,
            lineHeight = lineHeight?.sp ?: androidx.compose.ui.unit.TextUnit.Unspecified,
            lineHeightStyle = lineHeight?.let {
                LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)
            },
            fontStyle = if (italic) FontStyle.Italic else FontStyle.Normal,
            fontSynthesis = FontSynthesis.Style,
            letterSpacing = letterSpacing.sp, color = color, textAlign = align,
            fontFeatureSettings = if (tabular) "tnum" else null,
            textDecoration = if (underline) TextDecoration.Underline else TextDecoration.None,
            lineBreak = if (wordBreak == KilnWordBreak.KeepAll) {
                LineBreak.Simple.copy(wordBreak = LineBreak.WordBreak.Phrase)
            } else LineBreak.Simple,
            platformStyle = PlatformTextStyle(includeFontPadding = false),
        )
        val lineBox = with(density) { lineHeight?.let { CssLineBox(it.sp.toPx(), size.sp.toPx()) } }
        val softWrap = whiteSpace != KilnWhiteSpace.Nowrap
        val paragraph = ParagraphIntrinsics(input.text, style, annotations = emptyList(), density = density,
            fontFamilyResolver = resolver, placeholders = emptyList(), softWrap = softWrap,
            defaultLocaleList = env.localeList)
        val limit = maxLines ?: Int.MAX_VALUE
        val truncation = if ((clip || maxLines != null) && ellipsis) TextOverflow.Ellipsis else TextOverflow.Visible
        val preserveWords = softWrap && !wrapAnywhere && wordBreak != KilnWordBreak.BreakAll && !(ellipsis && limit == 1)
        val minWordPx = ceil(paragraph.minIntrinsicWidth).toInt()
        fun wrapWithoutBreakingWords(text: String, maxWidthPx: Int): String {
            if (maxWidthPx <= 0 || text.isEmpty()) return text
            val lines = mutableListOf<String>()
            for (para in text.split('\n')) {
                val words = para.split(' ')
                var current = ""
                for (word in words) {
                    if (current.isEmpty()) {
                        current = word
                    } else {
                        val candidate = "$current $word"
                        val measured = measurer.measure(
                            AnnotatedString(candidate), style, softWrap = false, maxLines = 1,
                            constraints = Constraints(), layoutDirection = direction,
                        ).size.width
                        if (measured <= maxWidthPx) {
                            current = candidate
                        } else {
                            lines.add(current)
                            current = word
                        }
                    }
                }
                lines.add(current)
            }
            return lines.joinToString("\n")
        }
        fun measure(width: Int?): androidx.compose.ui.text.TextLayoutResult {
            if (width != null && preserveWords && minWordPx > width) {
                val wrapped = AnnotatedString(wrapWithoutBreakingWords(input.text, width))
                return measurer.measure(
                    wrapped, style, overflow = truncation, softWrap = true, maxLines = limit,
                    constraints = Constraints(maxWidth = maxOf(width, minWordPx).coerceIn(0, 262142)),
                    layoutDirection = direction,
                )
            }
            return measurer.measure(
                input, style, overflow = truncation, softWrap = softWrap, maxLines = limit,
                constraints = if (width == null) Constraints() else Constraints(maxWidth = width),
                layoutDirection = direction,
            )
        }
        fun measureDp(width: Double?) = measure(width?.let { (it * density.density).roundToInt().coerceIn(0, 262142) })
        val min = when {
            !softWrap -> paragraph.maxIntrinsicWidth
            wrapAnywhere || wordBreak == KilnWordBreak.BreakAll ->
                input.text.codePoints().toArray().maxOfOrNull {
                    measurer.measure(String(Character.toChars(it)), style).size.width.toFloat()
                } ?: 0f
            else -> paragraph.minIntrinsicWidth
        }
        val intrinsic = LayoutIntrinsic(
            min.toDouble() / density.density, paragraph.maxIntrinsicWidth.toDouble() / density.density,
            { width ->
                val result = measureDp(width)
                (lineBox?.let { result.lineCount * it.height } ?: result.size.height.toFloat()).toDouble() / density.density
            },
            { width -> (lineBox?.baseline ?: measureDp(width).firstBaseline).toDouble() / density.density },
        )
        val semantics = if (interactive) Modifier.semantics { text = input } else Modifier
        PreparedText(intrinsic, semantics.drawWithCache {
            val result = measure(ceil(size.width).toInt())
            val singlePassOffset = lineBox?.let { box ->
                val first = box.baseline - result.getLineBaseline(0)
                val aligned = (0 until result.lineCount).all { line ->
                    val target = box.baseline + line * box.height
                    abs(result.getLineBaseline(line) + first - target) <= 0.5f
                }
                if (aligned) first else null
            }
            onDrawBehind {
                when {
                    lineBox == null -> drawText(result)
                    singlePassOffset != null -> {
                        KilnTextStats.singlePassLineHeightDraws++
                        translate(top = singlePassOffset) { drawText(result) }
                    }
                    else -> for (line in 0 until result.lineCount) {
                        val offset = lineBox.baseline + line * lineBox.height - result.getLineBaseline(line)
                        translate(top = offset) {
                            clipRect(left = -Float.MAX_VALUE, right = Float.MAX_VALUE,
                                top = if (line == 0) -Float.MAX_VALUE else result.getLineTop(line),
                                bottom = if (line == result.lineCount - 1) Float.MAX_VALUE else result.getLineBottom(line)) {
                                drawText(result)
                            }
                        }
                    }
                }
            }
        })
    }
}
