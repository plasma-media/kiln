// Перенесено из Plasma (GPLv3), файл NavRail.kt. Стенд, не входит в библиотеку Kiln.
// Только внешний вид свёрнутого меню: без фокуса, без нажатий, без аватара профиля.
package app.plasmatv.proto.plasma

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.tv.material3.Icon

/** Свёрнутое меню слева: градиент шириной [PlasmaSpace.RailCollapsed], знак Plasma сверху,
 * пять иконок по центру (главная активна), настройки снизу. */
@Composable
internal fun RailStatic() {
    Box(Modifier.fillMaxHeight().width(PlasmaSpace.RailCollapsed)
        .background(Brush.horizontalGradient(listOf(
            PlasmaColors.Bg.copy(alpha = .85f), PlasmaColors.Bg.copy(alpha = .55f), Color.Transparent)))) {
        Box(Modifier.fillMaxHeight().padding(horizontal = PlasmaSpace.x4, vertical = PlasmaSpace.SafeTop)) {
            Row(Modifier.align(Alignment.TopStart).height(PlasmaSize.Brand), verticalAlignment = Alignment.CenterVertically) {
                Image(painterResource(R.drawable.ic_plasma_mark), "Plasma", Modifier.padding(start = PlasmaSpace.x2).size(PlasmaSize.Icon))
            }
            // Centered as in home.html (logo 26 dp vs bottom settings 40 dp -> -7 dp from screen center).
            Column(Modifier.align(Alignment.CenterStart).offset(y = -(PlasmaSize.RailItem - PlasmaSize.Brand) / 2)) {
                RailItem(R.drawable.ic_nav_home_active, active = true)
                Spacer(Modifier.height(PlasmaSize.RailStep - PlasmaSize.RailItem))
                RailItem(R.drawable.ic_nav_catalog, active = false)
                Spacer(Modifier.height(PlasmaSize.RailStep - PlasmaSize.RailItem))
                RailItem(R.drawable.ic_nav_search, active = false)
                Spacer(Modifier.height(PlasmaSize.RailStep - PlasmaSize.RailItem))
                RailItem(R.drawable.ic_nav_bookmark, active = false)
                Spacer(Modifier.height(PlasmaSize.RailStep - PlasmaSize.RailItem))
                RailItem(R.drawable.ic_nav_history, active = false)
            }
            Column(Modifier.align(Alignment.BottomStart)) {
                RailItem(R.drawable.ic_nav_settings, active = false)
            }
        }
    }
}

@Composable
private fun RailItem(icon: Int, active: Boolean) {
    Box(Modifier.size(PlasmaSize.RailItem), contentAlignment = Alignment.Center) {
        Icon(painterResource(icon), null, Modifier.size(PlasmaSize.RailIcon),
            tint = if (active) PlasmaColors.Plasma else PlasmaColors.TextSecondary)
    }
}