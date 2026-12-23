package app.kiln.runtime

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import coil3.compose.AsyncImage
import coil3.request.ImageRequest

/**
 * Default image pipeline for Kiln Compose runtime:
 * - Honours [LocalKilnImage] when a host/test supplies a custom [Painter].
 * - Otherwise decodes at display size with memory + disk caching via Coil 3 + OkHttp.
 */
@Composable
fun KilnImageContent(
    src: String,
    alt: String?,
    contentScale: ContentScale,
    modifier: Modifier = Modifier,
    onLoad: (() -> Unit)? = null,
    onError: (() -> Unit)? = null,
) {
    LocalKilnRecompositionObserver.current?.invoke("img:${alt ?: src}")
    val overridePainter = LocalKilnImage.current(src)
    if (overridePainter != null) {
        // Keyed by `src` alone: once per source, as `load` of an `<img>`, whatever painter the host returns.
        LaunchedEffect(src) { onLoad?.invoke() }
        Image(
            painter = overridePainter,
            contentDescription = alt,
            modifier = modifier,
            contentScale = contentScale,
        )
        return
    }
    if (src.isEmpty()) return
    val context = LocalContext.current
    // Shown whole from the frame in which it is loaded: fading is up to the screen (`onLoad` and CSS).
    val announced = remember(src) { BooleanArray(1) }
    AsyncImage(
        model = ImageRequest.Builder(context)
            .data(src)
            .build(),
        contentDescription = alt,
        modifier = modifier,
        contentScale = contentScale,
        onSuccess = {
            if (!announced[0]) onLoad?.invoke()
            announced[0] = true
        },
        onError = { onError?.invoke() },
    )
}

@Composable
internal fun KilnImageContent(
    src: String,
    alt: String?,
    objectFit: String?,
    onLoad: (() -> Unit)? = null,
    onError: (() -> Unit)? = null,
) {
    val contentScale = when (objectFit) {
        "cover" -> ContentScale.Crop
        else -> ContentScale.Fit
    }
    KilnImageContent(src, null, contentScale, Modifier.fillMaxSize(), onLoad, onError)
}
