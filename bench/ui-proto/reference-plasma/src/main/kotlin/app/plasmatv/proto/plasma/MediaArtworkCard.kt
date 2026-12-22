// Перенесено из Plasma (GPLv3), файл MediaArtworkCard.kt. Стенд, не входит в библиотеку Kiln.
package app.plasmatv.proto.plasma

import androidx.compose.foundation.background
import androidx.compose.foundation.Image
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.graphics.TransformOrigin
import coil3.compose.rememberAsyncImagePainter
import coil3.compose.AsyncImagePainter
import coil3.compose.LocalPlatformContext
import coil3.request.ImageRequest
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.animation.core.*
import androidx.compose.runtime.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.focusable
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.*
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.tv.material3.*
import coil3.compose.AsyncImage
import kotlinx.coroutines.delay


@Composable
fun MediaArtworkCard(title: String, posterUrl: String?, backdropUrl: String?, year: Int?, rating: Double?, onClick: () -> Unit, modifier: Modifier = Modifier, onArtworkShown: () -> Unit = {}) {
    val bring = remember { BringIntoViewRequester() }
    var focused by remember { mutableStateOf(false) }
    var dwellElapsed by remember { mutableStateOf(false) }
    var backdropWanted by remember { mutableStateOf(false) }
    val reduced = LocalReducedMotion.current
    val scrolling = LocalMediaRowScrolling.current
    val expandable = !reduced
    // Decode at the final size. Layout animation must not issue a new image request each frame.
    val density = LocalDensity.current
    val context = LocalPlatformContext.current
    // The request starts after a short stable focus instead of in the key frame; expansion waits for it anyway.
    LaunchedEffect(focused, expandable) {
        if (focused && expandable) {
            delay(PlasmaMotion.BackdropRequest)
            backdropWanted = true
        } else backdropWanted = false
    }
    val backdropPainter = if (expandable && (backdropWanted || dwellElapsed) && backdropUrl != null) {
        val request = remember(context, backdropUrl, density) {
            ImageRequest.Builder(context).data(backdropUrl)
                .size(with(density) { PlasmaSize.ExpandedPoster.roundToPx() }, with(density) { PlasmaSize.PosterHeight.roundToPx() })
                .build()
        }
        rememberAsyncImagePainter(request)
    } else null
    val backdropState = backdropPainter?.state?.collectAsState()?.value
    // Focused but not requested yet counts as not ready: the dwell must not start before the request exists.
    val backdropPending = expandable && focused && backdropUrl != null && !backdropWanted
    val backdropReady = !backdropPending && (backdropPainter == null || backdropState is AsyncImagePainter.State.Success || backdropState is AsyncImagePainter.State.Error)
    val currentBackdropReady by rememberUpdatedState(backdropReady)
    LaunchedEffect(focused, expandable, posterUrl, backdropUrl) {
        if (!expandable) {
            dwellElapsed = false
        } else if (focused) {
            snapshotFlow { !scrolling.value && currentBackdropReady }.collectLatest { settled ->
                if (settled && !dwellElapsed) {
                    // The request delay is part of the dwell: total time from focus stays PosterDwell + loading.
                    delay(if (backdropUrl != null) PlasmaMotion.PosterDwell - PlasmaMotion.BackdropRequest else PlasmaMotion.PosterDwell)
                    dwellElapsed = true
                }
                // Once open, relocation caused by expansion must not collapse this card.
                // Only losing focus (or disabling expansion) clears the latched state.
            }
        } else if (dwellElapsed) {
            // Let native focus relocation finish against stable widths. Collapsing
            // the old item at the same time would move the destination under the scroller.
            withFrameNanos { }
            snapshotFlow { scrolling.value }.first { !it }
            dwellElapsed = false
        }
    }
    val expanded = expandable && dwellElapsed
    val targetWidth = if (expanded) PlasmaSize.ExpandedPoster else PlasmaSize.PosterWidth
    val width = remember { Animatable(targetWidth, Dp.VectorConverter) }
    val edge = LocalMediaRowEdge.current
    val placed = remember { arrayOfNulls<LayoutCoordinates>(1) }
    val stillFocused by rememberUpdatedState(focused)
    LaunchedEffect(targetWidth, reduced) {
        if (width.value == targetWidth) return@LaunchedEffect
        if (reduced) { width.snapTo(targetWidth); return@LaunchedEffect }
        val growing = targetWidth > width.value
        width.animateTo(targetWidth, tween(PlasmaMotion.Medium, easing = PlasmaMotion.Easing)) {
            // Runs in the animation frame, before layout: the row moves together with the width.
            val card = placed[0]
            if (growing && stillFocused && edge != null && card != null) {
                edge.keepVisible(card, with(density) { value.roundToPx() + PlasmaSize.FocusOutset.toPx() })
            }
        }
    }
    val shape = RoundedCornerShape(PlasmaShape.Md)
    val currentOnClick by rememberUpdatedState(onClick)
    val okPressed = remember { BooleanArray(1) }
    val artworkUrl = posterUrl
    // Loading → skeleton; Success → artwork only; Error / no artwork → the title instead of an image.
    var posterState by remember(artworkUrl) { mutableStateOf(if (artworkUrl == null) ArtworkState.Missing else ArtworkState.Loading) }
    // READY home: один вызов, когда постер впервые показан.
    var artworkReported by remember { mutableStateOf(false) }
    LaunchedEffect(posterState) {
        if (posterState == ArtworkState.Shown && !artworkReported) {
            artworkReported = true
            onArtworkShown()
        }
    }
    // Outside MediaRow nothing pins the edge during growth: reveal the final bounds once.
    LaunchedEffect(expanded, focused) {
        if (expanded && focused && edge == null) {
            snapshotFlow { width.value }.first { it == PlasmaSize.ExpandedPoster }
            withFrameNanos { }
            bring.bringIntoView()
        }
    }
    val rowFocus = Modifier.plasmaFocus(shape, scale = 1f,
        transformOrigin = TransformOrigin(0f, 0f), reserveWidth = true)
    Column(modifier.onPlaced { placed[0] = it }.then(rowFocus).layout { measurable, constraints ->
        // Read the animation in measurement, not composition: image and focus nodes stay stable.
        val pixels = constraints.constrainWidth(width.value.roundToPx())
        val child = measurable.measure(constraints.copy(minWidth = pixels, maxWidth = pixels))
        layout(child.width, child.height) { child.placeRelative(0, 0) }
    }.clearAndSetSemantics {
        val cardFocused = focused
        // One node per card instead of the inner Card/Image/Text nodes: with an accessibility service on
        // (TV launchers often keep one), Compose rebuilds this tree on every focus move.
        contentDescription = listOfNotNull(title, year?.toString(), rating?.toString()).joinToString(", ")
        role = Role.Button
        this.focused = cardFocused
        onClick { onClick(); true }
    }.bringIntoViewRequester(bring).onFocusChanged {
        focused = it.hasFocus
    }) {
        // A plain focusable box instead of tv-material Card: all Card focus visuals were disabled (plasmaFocus draws
        // them), yet its Surface still recomposed and ran colour/scale animations on every focus move in the key frame.
        // No container fill either: the placeholder below paints surface2 until the poster is loaded.
        Box(Modifier.fillMaxWidth().height(PlasmaSize.PosterHeight)
            .onKeyEvent { event ->
                // OK / Enter as in tv-material Card: click on key up after a key down on this card.
                if (event.key != Key.DirectionCenter && event.key != Key.Enter && event.key != Key.NumPadEnter) return@onKeyEvent false
                when (event.type) {
                    KeyEventType.KeyDown -> { okPressed[0] = true; true }
                    KeyEventType.KeyUp -> { if (okPressed[0]) { okPressed[0] = false; currentOnClick() }; true }
                    else -> false
                }
            }
            .onFocusChanged { if (!it.isFocused) okPressed[0] = false }
            .focusable()
            .clip(shape)) {
            Box(Modifier.fillMaxSize()) {
                // Placeholders are removed under a loaded poster: drawing them anyway costs RenderThread time in every card.
                when (posterState) {
                    ArtworkState.Loading -> Box(Modifier.fillMaxSize().skeletonShape(rememberSkeletonAlpha(), PlasmaShape.Md))
                    ArtworkState.Missing -> Box(Modifier.fillMaxSize().background(PlasmaColors.Surface2).padding(PlasmaSpace.x3), contentAlignment = Alignment.Center) {
                        Text(remember(title) { keepShortWordsWhole(title) }, style = MaterialTheme.typography.titleMedium, color = PlasmaColors.TextTertiary, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                    ArtworkState.Shown -> Unit
                }
                // The poster stays mounted underneath: no empty frame when the backdrop becomes visible.
                AsyncImage(model = artworkUrl,
                    contentDescription = title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
                    onState = { posterState = when (it) {
                        is AsyncImagePainter.State.Success -> ArtworkState.Shown
                        is AsyncImagePainter.State.Error -> ArtworkState.Missing
                        else -> if (artworkUrl == null) ArtworkState.Missing else ArtworkState.Loading
                    } })
                if (expanded && backdropState is AsyncImagePainter.State.Success && backdropPainter != null) {
                    Image(painter = backdropPainter, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                }
                if (expanded) Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, PlasmaColors.Bg))), contentAlignment = Alignment.BottomStart) {
                    Column(Modifier.padding(PlasmaSpace.x3)) {
                        Text(remember(title) { keepShortWordsWhole(title) }, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Box(Modifier.padding(top = PlasmaSpace.x1)) { RatingBadges(imdb = null, tmdb = rating) }
                    }
                }
            }
        }
    }
}

private enum class ArtworkState { Loading, Shown, Missing }