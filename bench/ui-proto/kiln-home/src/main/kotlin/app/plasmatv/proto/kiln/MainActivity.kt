package app.plasmatv.proto.kiln

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.res.painterResource
import app.kiln.logic.configureKilnFetchCache
import app.kiln.runtime.LocalKilnImage
import app.kiln.runtime.LocalKilnQueryClient
import app.kiln.runtime.rememberQueryClient
import kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home
import java.io.File

/**
 * Тонкая оболочка Android для тестовой Главной на Kiln:
 * передаёт baseUrl, QueryClient, дисковый HTTP-кеш (20 МиБ, как в эталоне)
 * и адаптер векторных иконок рельса. Вся навигация, фокус, UI и маркеры
 * UIPROTO выполняются внутри сгенерированного Screen_Home и рантайма Kiln.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        configureKilnFetchCache(File(cacheDir, "proto-http"), 20L * 1024 * 1024)
        val rawBaseUrl = intent.getStringExtra("baseUrl") ?: "http://10.0.2.2:8765/"
        val baseUrl = if (rawBaseUrl.endsWith("/")) rawBaseUrl else "$rawBaseUrl/"

        setContent {
            val queryClient = rememberQueryClient()
            CompositionLocalProvider(
                LocalKilnQueryClient provides queryClient,
                LocalKilnImage provides { src ->
                    when (src) {
                        "icon:rail-home" -> painterResource(R.drawable.ic_rail_home)
                        "icon:rail-catalog" -> painterResource(R.drawable.ic_rail_catalog)
                        "icon:rail-search" -> painterResource(R.drawable.ic_rail_search)
                        "icon:rail-favorites" -> painterResource(R.drawable.ic_rail_favorites)
                        "icon:rail-history" -> painterResource(R.drawable.ic_rail_history)
                        "icon:rail-settings" -> painterResource(R.drawable.ic_rail_settings)
                        else -> null
                    }
                },
            ) {
                Screen_Home(baseUrl = baseUrl)
            }
        }
    }
}
