package app.kiln.runtime

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.referentialEqualityPolicy
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import app.kiln.logic.KilnInfiniteData
import app.kiln.logic.KilnInfiniteOptions
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryOptions
import app.kiln.logic.KilnQueryState
import java.lang.ref.WeakReference
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch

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

internal fun kilnNormalizeQueryKey(key: List<Any?>): List<Any?> = key.map { value ->
    when (value) {
        is Number -> value.toDouble().let { if (!it.isFinite()) null else if (it == 0.0) 0.0 else it }
        else -> value
    }
}

internal data class QuerySubscriptionKey(
    val client: KilnQueryClient,
    val queryKey: List<Any?>,
    val enabled: Boolean?,
    val staleTime: Double?,
    val gcTime: Double?,
    val retry: Double?,
    val retryDelay: Double?,
    val initialPageParam: Any? = null,
)

internal class QuerySubscription<T>(
    private val scope: CoroutineScope,
    private val onState: (KilnQueryState<T>, inComposition: Boolean) -> Unit,
) {
    private var initialized = false
    private var sourceClient: KilnQueryClient? = null
    private var sourceKey: List<Any?>? = null
    private var activeToken: Any? = null

    fun syncSource(client: KilnQueryClient, normalizedKey: List<Any?>) {
        if (!initialized || sourceClient !== client || sourceKey != normalizedKey) {
            sourceClient = client
            sourceKey = normalizedKey
            initialized = true
            onState(client.peekState(normalizedKey), true)
        }
    }

    @Composable
    fun Bind(config: QuerySubscriptionKey, observe: () -> Flow<KilnQueryState<T>>) {
        DisposableEffect(config) {
            val token = Any()
            activeToken = token
            val job = scope.launch(start = CoroutineStart.UNDISPATCHED) {
                observe().collect { next ->
                    if (activeToken === token) {
                        onState(next, false)
                    }
                }
            }
            onDispose {
                if (activeToken === token) activeToken = null
                job.cancel()
            }
        }
    }
}

private class RawQueryHolder<T>(scope: CoroutineScope) {
    val state: MutableState<KilnQueryState<T>> = mutableStateOf(KilnQueryState(), referentialEqualityPolicy())
    private var current: KilnQueryState<T> = state.value
    var latestFn: Any? = null
    var latestNextPage: Any? = null

    val subscription = QuerySubscription<T>(scope) { next, _ ->
        if (current != next) {
            current = next
            state.value = next
        }
    }
}

@Composable
fun <T> rememberQuery(client: KilnQueryClient, options: KilnQueryOptions<T>): State<KilnQueryState<T>> {
    val scope = rememberCoroutineScope()
    val holder = remember { RawQueryHolder<T>(scope) }
    val rawKey = options.queryKey.toList()
    val normalizedKey = kilnNormalizeQueryKey(rawKey)
    holder.latestFn = options.queryFn
    holder.subscription.syncSource(client, normalizedKey)
    val config = QuerySubscriptionKey(
        client = client,
        queryKey = normalizedKey,
        enabled = options.enabled,
        staleTime = options.staleTime,
        gcTime = options.gcTime,
        retry = options.retry,
        retryDelay = options.retryDelay,
    )
    holder.subscription.Bind(config) {
        client.observe(
            KilnQueryOptions(
                queryKey = rawKey,
                queryFn = { ctx ->
                    @Suppress("UNCHECKED_CAST")
                    (holder.latestFn as suspend (app.kiln.logic.KilnQueryContext) -> T)(ctx)
                },
                staleTime = options.staleTime,
                gcTime = options.gcTime,
                enabled = options.enabled,
                retry = options.retry,
                retryDelay = options.retryDelay,
            ),
        )
    }
    return holder.state
}

@Composable
fun <T, P> rememberInfiniteQuery(
    client: KilnQueryClient,
    options: KilnInfiniteOptions<T, P>,
): State<KilnQueryState<KilnInfiniteData<T, P>>> {
    val scope = rememberCoroutineScope()
    val holder = remember { RawQueryHolder<KilnInfiniteData<T, P>>(scope) }
    val rawKey = options.queryKey.toList()
    val normalizedKey = kilnNormalizeQueryKey(rawKey)
    holder.latestFn = options.queryFn
    holder.latestNextPage = options.getNextPageParam
    holder.subscription.syncSource(client, normalizedKey)
    val config = QuerySubscriptionKey(
        client = client,
        queryKey = normalizedKey,
        enabled = options.enabled,
        staleTime = options.staleTime,
        gcTime = options.gcTime,
        retry = options.retry,
        retryDelay = options.retryDelay,
        initialPageParam = options.initialPageParam,
    )
    holder.subscription.Bind(config) {
        client.observeInfinite(
            KilnInfiniteOptions(
                queryKey = rawKey,
                queryFn = { ctx ->
                    @Suppress("UNCHECKED_CAST")
                    (holder.latestFn as suspend (app.kiln.logic.KilnPageContext<P>) -> T)(ctx)
                },
                initialPageParam = options.initialPageParam,
                getNextPageParam = { last, pages, param, params ->
                    @Suppress("UNCHECKED_CAST")
                    (holder.latestNextPage as (T, MutableList<T>, P, MutableList<P>) -> P?)(last, pages, param, params)
                },
                staleTime = options.staleTime,
                gcTime = options.gcTime,
                enabled = options.enabled,
                retry = options.retry,
                retryDelay = options.retryDelay,
            ),
        )
    }
    return holder.state
}
