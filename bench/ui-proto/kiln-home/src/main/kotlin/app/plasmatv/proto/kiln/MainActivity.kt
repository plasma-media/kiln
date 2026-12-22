package app.plasmatv.proto.kiln

import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.res.painterResource
import app.kiln.runtime.KilnVirtualListRegistry
import app.kiln.runtime.LocalKilnImage
import app.kiln.runtime.LocalKilnQueryClient
import app.kiln.runtime.LocalKilnVirtualListRegistry
import app.kiln.runtime.rememberQueryClient
import kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home
import kotlinx.coroutines.launch

/**
 * Тонкая оболочка Android для тестовой Главной на Kiln (CONTRACT §3.1/§4).
 * Весь UI, стили, скримы, VirtualList, mask-image, fetch/useQuery и Coil-картинки
 * сгенерированы компилятором Kiln из web/src/screens/Home.tsx.
 */
class MainActivity : ComponentActivity() {
    companion object {
        private const val TAG = "UIPROTO"
        private const val ROW_COUNT = 8
        private const val COL_COUNT = 40
        private const val MENU_COUNT = 6
        private const val ROW0_READY_THRESHOLD = 5
    }

    private var focusRow by mutableIntStateOf(0)
    private var focusCol by mutableIntStateOf(0)
    private var menuOpen by mutableStateOf(false)
    private var menuIndex by mutableIntStateOf(0)
    private val rememberedCols = IntArray(ROW_COUNT)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val rawBaseUrl = intent.getStringExtra("baseUrl") ?: "http://10.0.2.2:8765/"
        val baseUrl = if (rawBaseUrl.endsWith("/")) rawBaseUrl else "$rawBaseUrl/"

        setContent {
            val queryClient = rememberQueryClient()
            val registry = remember { KilnVirtualListRegistry() }
            val scope = rememberCoroutineScope()
            var dataReady by remember { mutableStateOf(false) }
            var focusedCardId by remember { mutableStateOf<String?>(null) }
            var readyLogged by remember { mutableStateOf(false) }
            val row0Loaded = remember { mutableStateMapOf<Int, Boolean>() }

            // Материализация целевой строки/карточки в VirtualList и передача реального Compose-фокуса.
            LaunchedEffect(dataReady, focusRow, focusCol, menuOpen, menuIndex) {
                if (!dataReady) return@LaunchedEffect
                if (menuOpen) {
                    val railId = "rail-$menuIndex"
                    var attempts = 0
                    while (attempts < 20) {
                        withFrameNanos { }
                        if (registry.requestFocus(railId)) break
                        attempts++
                    }
                    return@LaunchedEffect
                }
                val rowKey = "r$focusRow"
                val cardId = "r${focusRow}i$focusCol"
                var attempts = 0
                while (attempts < 40) {
                    withFrameNanos { }
                    registry.scrollToKey("home-rows", rowKey)
                    registry.scrollToKey("row-$rowKey", cardId)
                    registry.requestFocus(cardId)
                    if (focusedCardId == cardId) break
                    attempts++
                }
            }

            // READY home (CONTRACT §2/§4): data.json загружен, видимые постеры строки 0 декодированы, фокус на r0i0.
            LaunchedEffect(dataReady, row0Loaded.size, focusedCardId) {
                if (readyLogged || !dataReady || focusedCardId != "r0i0") return@LaunchedEffect
                if (row0Loaded.size >= ROW0_READY_THRESHOLD) {
                    readyLogged = true
                    withFrameNanos { Log.i(TAG, "READY home") }
                }
            }

            CompositionLocalProvider(
                LocalKilnQueryClient provides queryClient,
                LocalKilnVirtualListRegistry provides registry,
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
                Screen_Home(
                    baseUrl = baseUrl,
                    focusRow = focusRow.toDouble(),
                    focusCol = focusCol.toDouble(),
                    menuOpen = menuOpen,
                    menuIndex = menuIndex.toDouble(),
                    onFocusCard = { itemId ->
                        focusedCardId = itemId
                        scope.launch { withFrameNanos { Log.i(TAG, "FOCUS $itemId") } }
                    },
                    onFocusRail = { idx ->
                        menuIndex = idx.toInt()
                    },
                    onRow0PosterLoaded = { col ->
                        row0Loaded[col.toInt()] = true
                    },
                    onDataLoaded = { count ->
                        Log.i(TAG, "DEBUG rows=${count.toInt()}")
                        if (count > 0) dataReady = true
                    },
                )
            }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)
        return when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_LEFT -> {
                if (!menuOpen) {
                    if (focusCol > 0) {
                        focusCol -= 1
                        rememberedCols[focusRow] = focusCol
                    } else {
                        menuOpen = true
                    }
                }
                true
            }
            KeyEvent.KEYCODE_DPAD_RIGHT -> {
                if (menuOpen) {
                    menuOpen = false
                } else if (focusCol < COL_COUNT - 1) {
                    focusCol += 1
                    rememberedCols[focusRow] = focusCol
                }
                true
            }
            KeyEvent.KEYCODE_DPAD_UP -> {
                if (menuOpen) {
                    if (menuIndex > 0) menuIndex -= 1
                } else if (focusRow > 0) {
                    focusRow -= 1
                    focusCol = rememberedCols[focusRow]
                }
                true
            }
            KeyEvent.KEYCODE_DPAD_DOWN -> {
                if (menuOpen) {
                    if (menuIndex < MENU_COUNT - 1) menuIndex += 1
                } else if (focusRow < ROW_COUNT - 1) {
                    focusRow += 1
                    focusCol = rememberedCols[focusRow]
                }
                true
            }
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_DPAD_CENTER -> {
                if (menuOpen) menuOpen = false
                true
            }
            KeyEvent.KEYCODE_BACK -> {
                if (menuOpen) {
                    menuOpen = false
                } else {
                    finish()
                }
                true
            }
            else -> super.dispatchKeyEvent(event)
        }
    }
}
