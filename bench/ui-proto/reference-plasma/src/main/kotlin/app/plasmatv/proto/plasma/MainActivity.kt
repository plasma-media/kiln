package app.plasmatv.proto.plasma

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import okhttp3.Cache
import okhttp3.OkHttpClient
import java.io.File

/**
 * Стенд (KILN-13): одна Главная, выглядит и ведёт себя как Главная Plasma;
 * данные — фикстура по HTTP из baseUrl (`am start --es baseUrl <url>`).
 * Клавиши D-pad не обрабатываются: фокус двигает сам Compose.
 */
class MainActivity : ComponentActivity() {

    private val rowsState = mutableStateOf<List<FixtureRow>?>(null)

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            // HTTP-кеш для data.json: тёплый старт не качает данные заново
            // (сервер фикстуры шлёт Cache-Control).
            .cache(Cache(File(cacheDir, "proto-http"), 20L * 1024 * 1024))
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setBackgroundDrawable(null)
        val rawBaseUrl = intent.getStringExtra("baseUrl") ?: "http://10.0.2.2:8765/"
        val baseUrl = if (rawBaseUrl.endsWith("/")) rawBaseUrl else "$rawBaseUrl/"

        lifecycleScope.launch {
            try {
                val rows = loadFixture(httpClient, baseUrl).rows
                rowsState.value = rows
                ProtoLog.debug("rows=${rows.size}")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.e("ProtoDebug", "fixture load failed", e)
            }
        }

        setContent {
            PlasmaTheme {
                val rows = rowsState.value
                if (rows != null) {
                    HomeScreen(rows, baseUrl)
                } else {
                    Box(Modifier.fillMaxSize().background(PlasmaColors.Bg))
                }
            }
        }
    }
}