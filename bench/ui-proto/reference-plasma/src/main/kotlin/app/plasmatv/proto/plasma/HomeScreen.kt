// Перенесено из Plasma (GPLv3), файл HomeScreen.kt. Стенд, не входит в библиотеку Kiln.
// HomePreview/HomeBannerView/HomeBannerText — из референса; экран собран по заданию KILN-13:
// данные всегда есть (фикстура), состояния загрузки и скелетоны героя убраны.
package app.plasmatv.proto.plasma

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.layout.LazyLayoutCacheWindow
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil3.BitmapImage
import coil3.compose.LocalPlatformContext
import coil3.imageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.size.Scale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun HomeScreen(rows: List<FixtureRow>, baseUrl: String) {
    val selectedRow = remember { mutableStateOf<String?>(null) }
    val selectedId = remember { mutableStateOf<String?>(null) }
    // Keep adjacent shelves measured when the remote reverses direction (как в референсе).
    val rowWindow = remember { LazyLayoutCacheWindow(aheadFraction = 1f, behindFraction = 1f) }
    val listState = rememberLazyListState(cacheWindow = rowWindow)
    val rowStates = remember { mutableMapOf<String, LazyListState>() }
    val initialFocus = remember { FocusRequester() }
    val scope = rememberCoroutineScope()
    LaunchedEffect(listState) {
        snapshotFlow { selectedRow.value }.collectLatest { id ->
            val index = rows.indexOfFirst { it.id == id }
            if (index >= 0 && (listState.firstVisibleItemIndex != index || listState.firstVisibleItemScrollOffset != 0)) {
                listState.animateScrollToItem(index)
            }
        }
    }
    LaunchedEffect(Unit) { withFrameNanos { }; runCatching { initialFocus.requestFocus() } }
    // READY home: постеры первых 5 карточек первого ряда показаны и фокус стоит на первой.
    val firstItemId = rows.firstOrNull()?.items?.firstOrNull()?.id
    var readyLogged by remember { mutableStateOf(false) }
    val shownFirstRow = remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        snapshotFlow { shownFirstRow.intValue >= 5 && selectedId.value == firstItemId }.collectLatest { ready ->
            if (ready && !readyLogged) {
                readyLogged = true
                withFrameNanos { ProtoLog.readyHome() }
            }
        }
    }
    Box(Modifier.fillMaxSize().background(ScreenBackground)) {
        HomePreview(rows, baseUrl, selectedRow, selectedId) {
            listState.isScrollInProgress || rowStates[selectedRow.value]?.isScrollInProgress == true
        }
        Column(Modifier.fillMaxSize()) {
            Spacer(Modifier.height(PlasmaSize.HeroHeight))
            FocusManagedViewport {
                LazyColumn(state = listState, modifier = Modifier.fillMaxWidth().weight(1f),
                    contentPadding = PaddingValues(bottom = PlasmaSpace.x8),
                    verticalArrangement = Arrangement.spacedBy(PlasmaSpace.x1)) {
                    itemsIndexed(rows, key = { _, it -> it.id }) { rowIndex, row ->
                        val rowEntryFocus = remember { FocusRequester() }
                        var rememberedCard by rememberSaveable { mutableStateOf<String?>(null) }
                        Column(Modifier.onFocusChanged { if (it.hasFocus) selectedRow.value = row.id }.focusGroup()) {
                            Text(row.title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(start = PlasmaSpace.ContentStart))
                            val rowState = rowStates.getOrPut(row.id) { LazyListState() }
                            val entryId = rememberedCard ?: row.items.firstOrNull()?.id
                            MediaRow(rowState, fallback = rowEntryFocus) {
                                itemsIndexed(row.items, key = { _, it -> it.id }) { itemIndex, item ->
                                    MediaArtworkCard(
                                        title = item.title,
                                        posterUrl = resolveUrl(baseUrl, item.poster),
                                        backdropUrl = resolveUrl(baseUrl, item.backdrop),
                                        year = item.year,
                                        rating = item.rating,
                                        onClick = { },
                                        modifier = Modifier
                                            .then(if (item.id == entryId) Modifier.focusRequester(rowEntryFocus) else Modifier)
                                            .then(if (rowIndex == 0 && item.id == firstItemId) Modifier.focusRequester(initialFocus) else Modifier)
                                            .onFocusChanged { if (it.isFocused || it.hasFocus) {
                                                selectedRow.value = row.id
                                                selectedId.value = item.id
                                                rememberedCard = item.id
                                                scope.launch { withFrameNanos { ProtoLog.focus(item.id) } }
                                            } },
                                        onArtworkShown = { if (rowIndex == 0 && itemIndex < 5) shownFirstRow.intValue++ },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        RailStatic()
    }
}

private data class HomeBanner(val item: FixtureItem, val artwork: ImageBitmap?)

@Composable
private fun HomePreview(rows: List<FixtureRow>, baseUrl: String, section: State<String?>, id: State<String?>, scrolling: () -> Boolean) {
    val reduced = LocalReducedMotion.current
    var banner by remember { mutableStateOf<HomeBanner?>(null) }
    val context = LocalPlatformContext.current
    val width = LocalWindowInfo.current.containerSize.width.coerceAtLeast(1)
    val height = with(LocalDensity.current) { PlasmaSize.ArtworkHeight.roundToPx() }
    val fadeEndX = with(LocalDensity.current) { (PlasmaSize.HeroTextWidth + PlasmaSpace.x16 + PlasmaSpace.x8).toPx() }
    val currentRows by rememberUpdatedState(rows)
    // The target is resolved inside the flow, not in composition: a focus move must not recompose the hero
    // in the key frame. snapshotFlow emits only when the target changes.
    LaunchedEffect(width, height, fadeEndX) {
        snapshotFlow {
            val all = currentRows
            all.firstOrNull { it.id == section.value }
                ?.items?.firstOrNull { item -> item.id == id.value }
                ?: all.firstNotNullOfOrNull { it.items.firstOrNull() }
        }.collectLatest { target ->
            if (target == null) { banner = null; return@collectLatest }
            if (banner != null) delay(PlasmaMotion.HeroDwell)
            snapshotFlow(scrolling).first { !it }
            val image = target.backdrop?.let { backdrop ->
                // Software bitmap: the scrims are painted into a copy off the main thread (bakeBackdrop).
                val request = ImageRequest.Builder(context).data(resolveUrl(baseUrl, backdrop)).size(width, height).scale(Scale.FILL)
                    .allowHardware(false).build()
                val result = context.imageLoader.execute(request) as? SuccessResult
                (result?.image as? BitmapImage)?.bitmap?.let { source ->
                    withContext(Dispatchers.Default) { bakeBackdrop(source, width, height, fadeEndX) }
                }
            }
            snapshotFlow(scrolling).first { !it }
            banner = HomeBanner(target, image)
        }
    }
    HomeBannerView(banner, reduced)
}

/**
 * Banner change (owner: 700 ms dwell, 400 ms fade). The artwork arrives with the scrims baked in
 * ([bakeBackdrop]), so a frame of the fade is two textured quads: the old image opaque and the new one
 * over it at alpha t, which also keeps the brightness (two half-transparent layers over the dark
 * background dipped by ≈6%). The text fades out during the first half and in during the second, so
 * the two titles never overlap. No offscreen layer is allocated: [CompositingStrategy.ModulateAlpha]
 * applies the alpha per glyph.
 */
@Composable
private fun HomeBannerView(banner: HomeBanner?, reduced: Boolean) {
    var shown by remember { mutableStateOf(banner) }
    var previous by remember { mutableStateOf<HomeBanner?>(null) }
    val fade = remember { Animatable(1f) }
    LaunchedEffect(banner) {
        if (banner === shown) return@LaunchedEffect
        // Replaced mid-fade: keep what is mostly visible as the outgoing banner.
        previous = if (previous != null && fade.value < .5f) previous else shown
        shown = banner
        if (reduced) { fade.snapTo(1f); previous = null; return@LaunchedEffect }
        fade.snapTo(0f)
        try { fade.animateTo(1f, tween(PlasmaMotion.HeroFade, easing = LinearEasing)) }
        finally { if (fade.value >= 1f) previous = null }
    }
    // Recomposes once, at the midpoint; the alpha itself is read in the draw phase.
    val textOld by remember { derivedStateOf { previous != null && fade.value < .5f } }
    Box {
        Box(Modifier.fillMaxWidth().height(PlasmaSize.ArtworkHeight).drawBehind {
            val t = fade.value
            val dst = IntSize(size.width.toInt(), size.height.toInt())
            val incoming = shown?.artwork
            previous?.artwork?.let { drawImage(it, dstSize = dst, alpha = if (incoming == null) 1f - t else 1f) }
            incoming?.let { drawImage(it, dstSize = dst, alpha = t) }
        })
        val preview = (if (textOld) previous else shown)?.item
        Box(Modifier.graphicsLayer {
            compositingStrategy = CompositingStrategy.ModulateAlpha
            val t = fade.value
            alpha = when {
                previous == null -> t
                t < .5f -> 1f - 2 * t
                else -> 2 * t - 1f
            }
        }) { HomeBannerText(preview) }
    }
}

@Composable
private fun HomeBannerText(preview: FixtureItem?) {
    Box(Modifier.fillMaxWidth().height(PlasmaSize.HeroHeight)) {
        Column(Modifier.padding(start = PlasmaSpace.ContentStart, top = PlasmaSpace.x16, end = PlasmaSpace.SafeEnd)
            .widthIn(max = PlasmaSize.HeroTextWidth)) {
            Text(preview?.title ?: "", style = MaterialTheme.typography.displayMedium,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(PlasmaSpace.x3))
            preview?.let { item ->
                // 7.5: «Фильм · … · 2026» и бейдж TMDB в одну строку.
                MetaWithRatings("Фильм · ${item.year}", null, item.rating)
                Spacer(Modifier.height(PlasmaSpace.x3))
                Text(item.overview, style = MaterialTheme.typography.bodyLarge,
                    color = PlasmaColors.TextSecondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}