package app.plasmatv.proto.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.tv.material3.LocalTextStyle
import app.plasmatv.proto.compose.screens.DetailsScreen
import app.plasmatv.proto.compose.screens.PlayerScreen

private val ProtoInterFont = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

/**
 * Переключение экранов (CONTRACT §3). Главная — через HomeEntry.
 * Шрифт Inter (те же файлы/веса, что в Kiln) подключён для честной сверки
 * метрик текста; вся остальная логика и разметка эталона без изменений.
 */
@Composable
fun ProtoApp(state: ProtoAppState) {
    val baseStyle = LocalTextStyle.current.copy(fontFamily = ProtoInterFont)
    CompositionLocalProvider(LocalTextStyle provides baseStyle) {
        Box(Modifier.fillMaxSize().background(ProtoColors.Bg)) {
            when (state.screen) {
                Screen.HOME -> HomeEntry(state)
                Screen.DETAILS -> DetailsScreen(state)
                Screen.PLAYER -> PlayerScreen(state)
            }
        }
    }
}