// Перенесено из Plasma (GPLv3), файл Skeleton.kt. Стенд, не входит в библиотеку Kiln.
// Только rememberSkeletonAlpha и skeletonShape (остальные скелетоны стенду не нужны).
package app.plasmatv.proto.plasma

import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.foundation.shape.RoundedCornerShape

/**
 * Loading placeholders (18-design-system.md 7.7, 6.1 rule 6): still `surface2` shapes that repeat the
 * layout of the screen, no pulse and no spinners. On the reference TV the whole screen is redrawn every
 * frame, so an endless animation costs a full frame for as long as loading lasts (the pulse of 2026-11-20
 * was replaced by this rule on 2026-11-22). They are not focusable: focus stays on the content anchor.
 */
@Composable
internal fun rememberSkeletonAlpha(): State<Float> = remember { mutableFloatStateOf(SKELETON_ALPHA) }

internal fun Modifier.skeletonShape(alpha: State<Float>, radius: Dp) = drawWithCache {
    val outline = RoundedCornerShape(radius).createOutline(size, layoutDirection, this)
    onDrawBehind { drawOutline(outline, PlasmaColors.Surface2, alpha = alpha.value) }
}

/** The former «Меньше анимаций» level of the pulse, now the only one. */
private const val SKELETON_ALPHA = .8f