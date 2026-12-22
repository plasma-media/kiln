package app.kiln.logic

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Cache
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.coroutines.executeAsync
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class KilnFetchInit(
    val method: String? = null,
    val headers: Map<String, String>? = null,
    val body: String? = null,
)

class KilnFetchHeaders internal constructor(private val values: Map<String, String>) {
    fun get(name: String): String? = values[name.lowercase(Locale.ROOT)]
    fun has(name: String): Boolean = get(name) != null
}

class KilnFetchResponse internal constructor(
    val status: Double,
    val headers: KilnFetchHeaders,
    private val body: String,
) {
    val ok: Boolean get() = status >= 200 && status < 300
    private val consumed = AtomicBoolean()

    suspend fun text(): String {
        currentCoroutineContext().ensureActive()
        check(consumed.compareAndSet(false, true)) { "Response body has already been consumed" }
        return body
    }
}

@Volatile
private var fetchClient: OkHttpClient = OkHttpClient.Builder().retryOnConnectionFailure(false).build()

/**
 * Configures an optional OkHttp disk HTTP cache for [kilnFetch].
 * Off by default; pass a non-null [directory] and positive [maxSizeBytes] to enable,
 * or `null` to disable and close any previously configured cache.
 */
fun configureKilnFetchCache(directory: File?, maxSizeBytes: Long = 20L * 1024 * 1024) {
    val previous = fetchClient
    val builder = OkHttpClient.Builder().retryOnConnectionFailure(false)
    if (directory != null && maxSizeBytes > 0L) {
        builder.cache(Cache(directory, maxSizeBytes))
    }
    fetchClient = builder.build()
    runCatching { previous.cache?.close() }
}

suspend fun kilnFetch(url: String, init: KilnFetchInit? = null): KilnFetchResponse =
    fetchClient.fetch(url, init)

internal suspend fun OkHttpClient.fetch(url: String, init: KilnFetchInit? = null): KilnFetchResponse {
    val call = try {
        newCall(fetchRequest(url, init))
    } catch (_: IllegalArgumentException) {
        throw IllegalStateException("Fetch failed")
    }
    return try {
        call.executeAsync().use { response ->
            val headers = response.headers.names()
                .filterNot { it.equals("set-cookie", true) || it.equals("set-cookie2", true) }
                .associate { it.lowercase(Locale.ROOT) to response.headers.values(it).joinToString(", ") }
            val text = withContext(Dispatchers.IO) {
                suspendCancellableCoroutine { continuation ->
                    continuation.invokeOnCancellation { call.cancel() }
                    try {
                        // Fetch decodes text as UTF-8 irrespective of the Content-Type charset.
                        val bytes = response.body.bytes()
                        continuation.resume(bytes.toString(Charsets.UTF_8).removePrefix("\uFEFF"))
                    } catch (error: IOException) {
                        continuation.resumeWithException(error)
                    }
                }
            }
            KilnFetchResponse(response.code.toDouble(), KilnFetchHeaders(headers), text)
        }
    } catch (_: IOException) {
        currentCoroutineContext().ensureActive()
        throw IllegalStateException("Fetch failed")
    }
}

private fun fetchRequest(url: String, init: KilnFetchInit?): Request {
    val inputMethod = init?.method ?: "GET"
    val upperMethod = inputMethod.uppercase(Locale.ROOT)
    require(upperMethod !in setOf("CONNECT", "TRACE", "TRACK")) { "Forbidden HTTP method" }
    val method = if (upperMethod in setOf("DELETE", "GET", "HEAD", "OPTIONS", "POST", "PUT")) {
        upperMethod
    } else inputMethod
    require(init?.body == null || (method != "GET" && method != "HEAD")) { "HTTP method does not allow a body" }
    val request = Request.Builder().url(url)
    init?.headers?.forEach { (name, value) -> request.addHeader(name, value) }
    val body = init?.body?.toRequestBody(
        if (init.headers.orEmpty().keys.any { it.equals("content-type", ignoreCase = true) }) null
        else "text/plain;charset=UTF-8".toMediaType()
    ) ?: if (method in setOf("POST", "PUT", "PATCH", "PROPPATCH", "REPORT")) {
        ByteArray(0).toRequestBody()
    } else null
    return request.method(method, body).build()
}

suspend fun <T> kilnFetchJson(
    response: KilnFetchResponse,
    validate: (KilnJsonValue) -> T,
): KilnJsonResult<T> = kilnJsonDecode(response.text(), validate)
