package app.kiln.runtime

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import app.kiln.logic.KilnInfiniteData
import app.kiln.logic.KilnInfiniteOptions
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryOptions
import app.kiln.logic.KilnQueryState
import java.lang.ref.WeakReference

private var application: KilnQueryClient? = null
private var trimmedBy: WeakReference<Context>? = null

/**
 * The client of screens whose host gives none in [LocalKilnQueryClient]: one for the process, as on the
 * web. It holds answers, never an activity; inactive ones leave by their `gcTime` and on memory pressure.
 */
@Synchronized
fun kilnApplicationQueryClient(context: Context): KilnQueryClient {
    val client = application ?: KilnQueryClient(shared = true).also { application = it }
    val app = context.applicationContext
    if (trimmedBy?.get() !== app) {
        app.registerComponentCallbacks(trimming(client))
        trimmedBy = WeakReference(app)
    }
    return client
}

/** For tests: the next screen gets an application client with an empty cache. */
@Synchronized
fun kilnResetApplicationQueryClient() {
    application = null
    trimmedBy = null
}

/** The client which `useQuery` uses here. */
@Composable
fun kilnUi_useQueryClient(): KilnQueryClient =
    LocalKilnQueryClient.current ?: kilnApplicationQueryClient(LocalContext.current)

private fun trimming(client: KilnQueryClient) = object : ComponentCallbacks2 {
    @Suppress("DEPRECATION")
    override fun onTrimMemory(level: Int) {
        val critical = level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
            level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE
        client.trimMemory(critical = critical)
    }

    @Deprecated("Legacy memory callback")
    override fun onLowMemory() = client.trimMemory(critical = true)

    override fun onConfigurationChanged(newConfig: Configuration) = Unit
}

/** Host-owned clients can call [KilnQueryClient.trimMemory] directly from onTrimMemory. */
@Composable
fun rememberQueryClient(idleCapacity: Int = KilnQueryClient.DEFAULT_IDLE_CAPACITY): KilnQueryClient {
    val client = remember(idleCapacity) { KilnQueryClient(idleCapacity) }
    val context: Context = LocalContext.current.applicationContext
    DisposableEffect(client, context) {
        val callbacks = trimming(client)
        context.registerComponentCallbacks(callbacks)
        onDispose {
            context.unregisterComponentCallbacks(callbacks)
            client.close()
        }
    }
    return client
}

@Composable
fun <T> rememberQuery(client: KilnQueryClient, options: KilnQueryOptions<T>): State<KilnQueryState<T>> =
    key(client, options.queryKey) {
        val queryFn = rememberUpdatedState(options.queryFn)
        val initial = remember(client, options.queryKey) { client.peekState<T>(options.queryKey) }
        val flow = remember(client, options.enabled, options.staleTime, options.gcTime, options.retry, options.retryDelay) {
            client.observe(options.copy(queryFn = { queryFn.value(it) }))
        }
        flow.collectAsState(initial)
    }

@Composable
fun <T, P> rememberInfiniteQuery(
    client: KilnQueryClient,
    options: KilnInfiniteOptions<T, P>,
): State<KilnQueryState<KilnInfiniteData<T, P>>> = key(client, options.queryKey) {
    val queryFn = rememberUpdatedState(options.queryFn)
    val nextPage = rememberUpdatedState(options.getNextPageParam)
    val initial = remember(client, options.queryKey) { client.peekState<KilnInfiniteData<T, P>>(options.queryKey) }
    val flow = remember(
        client, options.enabled, options.staleTime, options.gcTime, options.retry, options.retryDelay,
        options.initialPageParam,
    ) {
        client.observeInfinite(options.copy(
            queryFn = { queryFn.value(it) },
            getNextPageParam = { last, pages, param, params -> nextPage.value(last, pages, param, params) },
        ))
    }
    flow.collectAsState(initial)
}
