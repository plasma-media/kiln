package app.kiln.runtime

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.util.LruCache
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import coil3.SingletonImageLoader
import coil3.request.CachePolicy
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.size.Precision
import coil3.size.Scale
import coil3.toBitmap
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/*
 * KILN-22: less GPU work. The compiler finds pictures which cover each other and static dimming
 * layers over them (targets/compose/emit/paint-cover.ts); this file adds what is only known while
 * running. A covered picture or fill is not drawn. Dimming layers are drawn once into a copy of
 * each picture, which is exact because source-over is affine in the colour below: the dimming of a
 * crossfade `a → b` equals the crossfade of the dimmed `a` and `b`, as long as both are opaque.
 * All conditions are read in the draw phase, without recomposition.
 */

/** One static layer over a picture: a solid colour below an axial gradient, in dp of the picture. */
data class KilnScrim(
    val left: Double,
    val top: Double,
    val width: Double,
    val height: Double,
    val color: Color? = null,
    val stops: List<Pair<Float, Color>> = emptyList(),
    val horizontal: Boolean = false,
    val reverse: Boolean = false,
)

internal data class KilnScrimPx(
    val rect: List<Int>,
    val color: Color?,
    val stops: List<Pair<Float, Color>>,
    val horizontal: Boolean,
    val reverse: Boolean,
)

internal data class KilnPictureKey(val src: String, val width: Int, val height: Int, val scrims: List<KilnScrimPx>)

/** A decoded picture: as loaded, and with the scrims drawn into it (only when it has no alpha). */
internal class KilnPicture(val original: Bitmap, val baked: Bitmap?, val opaque: Boolean) {
    val bytes get() = original.allocationByteCount + (baked?.allocationByteCount ?: 0)
}

/** A bitmap for `src`, decoded for `width`×`height`; `cached` skips the fade-in. */
class KilnLoadedPicture(val bitmap: Bitmap, val cached: Boolean = false)

fun interface KilnPictureLoader {
    /** Null means that the picture cannot be loaded. */
    suspend fun load(context: Context, src: String, width: Int, height: Int): KilnLoadedPicture?
}

private val coilPictureLoader = KilnPictureLoader { context, src, width, height ->
    val request = ImageRequest.Builder(context)
        .data(src)
        .size(width, height)
        .scale(Scale.FILL)
        .precision(Precision.INEXACT)
        // Baking needs a software source; the pictures which are shown are cached below, once.
        .allowHardware(false)
        .memoryCachePolicy(CachePolicy.DISABLED)
        .build()
    val result = SingletonImageLoader.get(context).execute(request)
    (result as? SuccessResult)?.let { KilnLoadedPicture(it.image.toBitmap()) }
}

/** 48 MiB: four 1920×720 pictures with their baked copies, or eight without. */
private const val DEFAULT_PICTURE_CACHE_BYTES = 48 * 1024 * 1024

/**
 * How covering pictures are loaded, baked and kept. `upload` runs on [dispatcher], off the main
 * thread: a hardware copy is uploaded by HWUI's own upload thread, so neither the main thread nor
 * the RenderThread does the baking or waits for it.
 */
class KilnPicturePipeline(
    internal val loader: KilnPictureLoader = coilPictureLoader,
    internal val dispatcher: CoroutineDispatcher = Dispatchers.Default,
    internal val upload: (Bitmap) -> Bitmap = { it.copy(Bitmap.Config.HARDWARE, false) ?: it },
    cacheBytes: Int = DEFAULT_PICTURE_CACHE_BYTES,
) {
    private val cache = object : LruCache<KilnPictureKey, KilnPicture>(cacheBytes) {
        override fun sizeOf(key: KilnPictureKey, value: KilnPicture) = value.bytes
    }

    val cachedBytes: Int get() = cache.size()

    internal fun cached(key: KilnPictureKey): KilnPicture? = cache.get(key)

    internal suspend fun prepare(key: KilnPictureKey, source: Bitmap): KilnPicture = withContext(dispatcher) {
        val opaque = !source.hasAlpha()
        val baked = if (opaque && key.scrims.isNotEmpty()) upload(bakeScrims(source, key)) else null
        KilnPicture(upload(source), baked, opaque).also { cache.put(key, it) }
    }
}

private val defaultPictures by lazy { KilnPicturePipeline() }

val LocalKilnPictures = staticCompositionLocalOf<KilnPicturePipeline?> { null }

/** Test hook: what was drawn or skipped, for example `baked:1`, `skip:0`, `scrim-skip`. */
internal val LocalKilnPaintObserver = staticCompositionLocalOf<((String) -> Unit)?> { null }

/** Where `ContentScale.Crop` with centre alignment puts a bitmap, as `Image` of Compose does. */
internal fun coverRect(bitmapWidth: Int, bitmapHeight: Int, width: Int, height: Int): Rect {
    val scale = max(width / bitmapWidth.toFloat(), height / bitmapHeight.toFloat())
    val scaledWidth = (bitmapWidth * scale).roundToInt()
    val scaledHeight = (bitmapHeight * scale).roundToInt()
    val left = ((width - scaledWidth) / 2f).roundToInt()
    val top = ((height - scaledHeight) / 2f).roundToInt()
    return Rect(left, top, left + scaledWidth, top + scaledHeight)
}

private fun bakeScrims(source: Bitmap, key: KilnPictureKey): Bitmap {
    val out = Bitmap.createBitmap(key.width, key.height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val software = if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
    // The flags and the source rectangle of a Compose `drawImage`.
    canvas.drawBitmap(software, Rect(0, 0, software.width, software.height),
        coverRect(source.width, source.height, key.width, key.height),
        Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG or Paint.FILTER_BITMAP_FLAG))
    for (scrim in key.scrims) {
        val (left, top, width, height) = scrim.rect
        val area = RectF(left.toFloat(), top.toFloat(), (left + width).toFloat(), (top + height).toFloat())
        scrim.color?.let { canvas.drawRect(area, Paint().apply { color = it.toArgb() }) }
        // The same strip as `kilnAxialGradient` stretches on screen.
        axialStrip(scrim.stops, scrim.horizontal, scrim.reverse, if (scrim.horizontal) width else height)
            ?.let { canvas.drawBitmap(it.asAndroidBitmap(), null, area, Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)) }
    }
    // Drawn without blending.
    out.setHasAlpha(false)
    return out
}

/** One picture layer of a group while it is composed. */
internal class KilnPictureSlot(
    /** Covers without a picture: an opaque solid box. */
    val solid: Boolean = false,
    /** Draws something which cannot be baked: a solid box or a painter given by the host. */
    val foreign: Boolean = solid,
) {
    var key: KilnPictureKey? = null
    var picture by mutableStateOf<KilnPicture?>(null)
    var fade by mutableFloatStateOf(1f)
    var alpha: State<() -> Float>? = null

    /** Covers everything below: loaded, without alpha, and no fade or transition still running. */
    val covering by derivedStateOf {
        solid || (picture?.opaque == true && fade >= 1f && (alpha?.value?.invoke() ?: 1f) >= 1f)
    }
}

/** The picture layers of one place and what lies over them. */
@Stable
class KilnPaintGroup internal constructor(
    layers: Int,
    val cull: Boolean,
    val width: Double,
    val height: Double,
    val scrims: List<KilnScrim>,
    internal val observer: ((String) -> Unit)?,
) {
    internal val slots = List(layers) { mutableStateOf<KilnPictureSlot?>(null) }

    /** The highest layer which covers the whole picture, or -1. */
    internal val topCover by derivedStateOf { slots.indexOfLast { it.value?.covering == true } }

    /**
     * Whether the baked copies are shown and the scrims are not drawn. It takes a baked picture
     * which covers everything, and nothing above it which lacks the scrims.
     */
    internal val baked by derivedStateOf {
        val cover = topCover
        scrims.isNotEmpty() && cover >= 0 && slots[cover].value?.picture?.baked != null &&
            slots.drop(cover + 1).all { state ->
                val slot = state.value
                slot == null || (!slot.foreign && slot.picture.let { it == null || it.baked != null })
            }
    }

    /** Scrims in pixels, or none when the element was not given the size the compiler assumed. */
    internal fun scrimsAt(size: IntSize, density: Density): List<KilnScrimPx> = with(density) {
        if (size.width != width.dp.roundToPx() || size.height != height.dp.roundToPx()) emptyList()
        else scrims.map {
            KilnScrimPx(listOf(it.left.dp.roundToPx(), it.top.dp.roundToPx(), it.width.dp.roundToPx(),
                it.height.dp.roundToPx()), it.color, it.stops, it.horizontal, it.reverse)
        }
    }
}

@Composable
fun rememberKilnPaintGroup(
    layers: Int,
    cull: Boolean,
    width: Double,
    height: Double,
    scrims: List<KilnScrim>,
): KilnPaintGroup {
    val observer = LocalKilnPaintObserver.current
    return remember(layers, cull, width, height, scrims) {
        KilnPaintGroup(layers, cull, width, height, scrims, observer)
    }
}

@Composable
private fun Register(group: KilnPaintGroup, layer: Int, slot: KilnPictureSlot) {
    DisposableEffect(group, layer, slot) {
        group.slots[layer].value = slot
        onDispose { if (group.slots[layer].value === slot) group.slots[layer].value = null }
    }
}

/** An opaque solid box as a layer: the pictures below it are not drawn. */
@Composable
fun KilnPaintSolid(group: KilnPaintGroup, layer: Int) {
    Register(group, layer, remember(group) { KilnPictureSlot(solid = true) })
}

/** An `object-fit: cover` image which takes part in a [KilnPaintGroup]. */
@Composable
fun KilnPictureImage(
    src: String,
    alt: String?,
    group: KilnPaintGroup,
    layer: Int,
    alpha: () -> Float,
    modifier: Modifier = Modifier,
    onLoad: (() -> Unit)? = null,
    onError: (() -> Unit)? = null,
) {
    if (LocalKilnImage.current(src) != null) {
        Register(group, layer, remember(group) { KilnPictureSlot(foreign = true) })
        KilnImageContent(src, alt, ContentScale.Crop, modifier, onLoad, onError)
        return
    }
    LocalKilnRecompositionObserver.current?.invoke("img:${alt ?: src}")
    if (src.isEmpty()) return
    val pipeline = LocalKilnPictures.current ?: defaultPictures
    val context = LocalContext.current
    val density = LocalDensity.current
    val measured = remember { mutableStateOf(IntSize.Zero) }
    val alphaState = rememberUpdatedState(alpha)
    val loaded = rememberUpdatedState(onLoad)
    val failed = rememberUpdatedState(onError)

    fun keyAt(at: IntSize) = KilnPictureKey(src, at.width, at.height, group.scrimsAt(at, density))

    /** Takes the picture for a size from the cache, in time for the frame being built. */
    fun KilnPictureSlot.resize(at: IntSize) {
        if (at.width <= 0 || at.height <= 0) return
        val wanted = keyAt(at)
        if (wanted == key) return
        key = wanted
        picture = pipeline.cached(wanted)
        fade = 1f
    }

    val slot = remember(group, src, pipeline, density) {
        KilnPictureSlot().also { slot ->
            slot.alpha = alphaState
            Snapshot.withoutReadObservation { slot.resize(measured.value) }
        }
    }
    Register(group, layer, slot)

    // Read in composition: the effect body runs later and must not see a newer size than its key.
    val at = measured.value
    LaunchedEffect(slot, at) {
        // Before the first layout there is no size; the effect starts again with it.
        if (at == IntSize.Zero) return@LaunchedEffect
        val key = slot.key ?: return@LaunchedEffect
        if (slot.picture != null) {
            // A cache hit at layout, or a restart which interrupted the fade.
            slot.fade = 1f
            loaded.value?.invoke()
            return@LaunchedEffect
        }
        var cached = true
        val picture = try {
            pipeline.cached(key) ?: pipeline.loader.load(context, src, at.width, at.height)?.let {
                cached = it.cached
                pipeline.prepare(key, it.bitmap)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
        if (picture == null) {
            failed.value?.invoke()
            return@LaunchedEffect
        }
        // The fade of the stock pipeline (`crossfade(150)`), skipped for a picture from memory.
        if (!cached) slot.fade = 0f
        slot.picture = picture
        loaded.value?.invoke()
        if (!cached) Animatable(0f).animateTo(1f, tween(150, easing = LinearEasing)) { slot.fade = value }
    }

    var drawn = modifier.onSizeChanged {
        measured.value = it
        slot.resize(it)
    }
    if (alt != null) drawn = drawn.semantics {
        contentDescription = alt
        role = Role.Image
    }
    Box(drawn.drawBehind {
        if (group.cull && group.topCover > layer) {
            group.observer?.invoke("skip:$layer")
            return@drawBehind
        }
        val picture = slot.picture ?: return@drawBehind
        val baked = if (group.baked) picture.baked else null
        val bitmap = baked ?: picture.original
        group.observer?.invoke(if (baked != null) "baked:$layer" else "original:$layer")
        val image = bitmap.asImageBitmap()
        val target = if (baked != null) Rect(0, 0, baked.width, baked.height)
        else coverRect(bitmap.width, bitmap.height, size.width.roundToInt(), size.height.roundToInt())
        // The same call as `BitmapPainter` of `Image`, so that the pixels are the same.
        clipRect {
            drawImage(
                image,
                dstOffset = IntOffset(target.left, target.top),
                dstSize = IntSize(target.width(), target.height()),
                alpha = slot.fade,
                filterQuality = if (baked != null) FilterQuality.None else FilterQuality.Low,
            )
        }
    })
}

/** A scrim which is not drawn while the pictures below carry it. */
fun Modifier.kilnBakedScrim(group: KilnPaintGroup): Modifier = drawWithContent {
    if (group.baked) group.observer?.invoke("scrim-skip")
    else {
        group.observer?.invoke("scrim")
        drawContent()
    }
}

/** A solid background under the pictures: not drawn while one of them covers it. */
fun Modifier.kilnCoveredFill(group: KilnPaintGroup, color: Color): Modifier = drawBehind {
    if (group.cull && group.topCover >= 0) group.observer?.invoke("fill-skip")
    else {
        group.observer?.invoke("fill")
        drawRect(color)
    }
}
