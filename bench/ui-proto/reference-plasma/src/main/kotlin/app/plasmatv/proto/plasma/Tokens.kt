// Перенесено из Plasma (GPLv3), файл Tokens.kt. Стенд, не входит в библиотеку Kiln.
// Только значения, которые использует стенд KILN-13; числа не изменены.
package app.plasmatv.proto.plasma

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.animation.core.CubicBezierEasing

object PlasmaColors {
    val Bg = Color(0xFF0A0A0F); val Surface1 = Color(0xFF121219); val Surface2 = Color(0xFF1A1A23)
    val Surface3 = Color(0xFF24242F)
    val StrokeStrong = Color(0xFF66637A)
    val TextPrimary = Color(0xFFF4F3F8); val TextSecondary = Color(0xFFB9B7C6); val TextTertiary = Color(0xFF8A889C)
    val Focus = Color.White
    val Plasma = Color(0xFFC7B6F7)
    val Danger = Color(0xFFFF6B6B)
}
object PlasmaSpace {
    val x1 = 4.dp; val x2 = 8.dp; val x3 = 12.dp; val x4 = 16.dp
    val x8 = 32.dp; val x16 = 64.dp
    val ContentStart = 112.dp; val RailCollapsed = 72.dp
    val SafeTop = 28.dp; val SafeEnd = 48.dp
    /**
     * Gap between the cards of a home row, 12 dp as in `home.html`: a card reserves [PlasmaSize.FocusOutset] on its trailing
     * edge for the focus frame (`plasmaFocus(reserveWidth)`), the row adds the rest (A58-POLISH: it was 12 dp on top of the 4 dp).
     */
    val RowGap = x3 - PlasmaSize.FocusOutset
    val RowFadeStart = RailCollapsed; val RowFadeEnd = ContentStart - x3
}
object PlasmaFocusMetrics { const val PosterScale = 1.06f }
object PlasmaSize {
    val PosterWidth = 112.dp; val PosterHeight = 168.dp; val ExpandedPoster = 299.dp
    val HeroHeight = 300.dp
    val ArtworkHeight = 360.dp; val HeroTextWidth = 520.dp
    val Icon = 20.dp; val RailIcon = 18.dp
    val RailItem = 40.dp
    val Brand = 26.dp
    /** Step of the rail icons in both states: the item [RailItem] and a gap of 8 dp (ДС 7.1), so the icons do not jump when the rail opens. */
    val RailStep = 48.dp
    val FocusWidth = 2.dp; val FocusInset = 3.dp; val FocusShadow = 24.dp
    val FocusOutset = FocusInset + FocusWidth / 2
    val RatingBadge = 20.dp
}
object PlasmaShape {
    /** Rating badge (7.5). */
    val Badge = 5.dp
    val Md = 12.dp
}
object PlasmaMotion {
    const val Fast = 150; const val Medium = 200; const val HeroDwell = 700L; const val HeroFade = 400; const val PosterDwell = 1_500L
    /** Stable focus before the expandable card starts its backdrop request: no request work in the key frame or while flipping through a row. Part of [PosterDwell], not added to it. */
    const val BackdropRequest = 250L
    val Easing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
}
/**
 * Overlays on top of a video frame or backdrop. Panels and cards themselves are opaque (6.1, rule 5):
 * translucency stays only where an image or the video is really visible under it.
 */
object PlasmaScrim {
    /** Value half of the rating badge (7.5), over artwork. */
    const val Badge = .12f
}