package app.kiln.runtime

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade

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
        LaunchedEffect(src, overridePainter) { onLoad?.invoke() }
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
    AsyncImage(
        model = ImageRequest.Builder(context)
            .data(src)
            .crossfade(150)
            .build(),
        contentDescription = alt,
        modifier = modifier,
        contentScale = contentScale,
        onSuccess = { onLoad?.invoke() },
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
