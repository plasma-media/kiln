package app.kiln.runtime

import android.util.Log
import android.view.Choreographer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.referentialEqualityPolicy
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import app.kiln.logic.KilnInfiniteData
import app.kiln.logic.KilnInfiniteOptions
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryFilter
import app.kiln.logic.KilnQueryOptions
import app.kiln.logic.KilnQueryState
import app.kiln.logic.KilnUiInfiniteQueryOptions
import app.kiln.logic.KilnUiQueryOptions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

val LocalKilnQueryClient = compositionLocalOf<KilnQueryClient?> { null }
val LocalKilnRouter = compositionLocalOf<KilnRouter?> { null }
val LocalKilnRouteEntry = compositionLocalOf<RouteEntry?> { null }

data class KilnUiQueryResult<T>(
    val status: String,
    val data: T?,
    val error: String?,
    val isLoading: Boolean,
    val isFetching: Boolean,
    val refetch: () -> Unit,
)

data class KilnUiInfiniteQueryResult<T, P>(
    val status: String,
    val pages: MutableList<T>,
    val pageParams: MutableList<P>,
    val error: String?,
    val isLoading: Boolean,
    val isFetching: Boolean,
    val isFetchingNextPage: Boolean,
    val hasNextPage: Boolean,
    val fetchNextPage: () -> Unit,
    val refetch: () -> Unit,
)

data class KilnUiRouteContext(
    val scrollAnchor: () -> String?,
    val focusKey: () -> String?,
    val save: (scrollAnchor: String?, focusKey: String?) -> Unit,
)

private fun sameValue(left: Any?, right: Any?): Boolean = when {
    left === right -> true
    left == null || right == null -> false
    left is String && right is String -> left == right
    left is Boolean && right is Boolean -> left == right
    left is Number && right is Number -> left.toDouble() == right.toDouble()
    else -> false
}

private class UiQueryHolder<T>(private val scope: CoroutineScope) {
    var activeClient: KilnQueryClient? = null
    var activeKey: List<Any?> = emptyList()
    var latestQueryFn: suspend () -> T = { error("Unbound queryFn") }
    var needsDrain = false

    val refetch: () -> Unit = {
        val client = activeClient
        val key = activeKey
        if (client != null) {
            scope.launch { client.invalidateQueries(KilnQueryFilter(queryKey = key, exact = true)) }
        }
    }

    private var currentResult: KilnUiQueryResult<T> = buildResult(KilnQueryState())
    private val resultState = mutableStateOf(currentResult, referentialEqualityPolicy())

    val accessor: () -> KilnUiQueryResult<T> = {
        kilnUiTrackDep(this) { resultState.value }
    }

    val subscription = QuerySubscription<T>(scope) { next, inComposition ->
        val built = buildResult(next)
        if (sameQueryResult(currentResult, built)) return@QuerySubscription
        currentResult = built
        resultState.value = built
        if (inComposition) {
            kilnUiMarkDepChanged(this)
            needsDrain = true
        } else {
            kilnUiNotifyDep(this)
        }
    }

    private fun buildResult(state: KilnQueryState<T>): KilnUiQueryResult<T> = KilnUiQueryResult(
        status = state.status,
        data = state.data,
        error = state.error?.message ?: state.error?.toString(),
        isLoading = state.status == "pending" && state.isFetching,
        isFetching = state.isFetching,
        refetch = refetch,
    )

    private fun sameQueryResult(a: KilnUiQueryResult<T>, b: KilnUiQueryResult<T>): Boolean =
        a.status == b.status &&
            sameValue(a.data, b.data) &&
            a.error == b.error &&
            a.isLoading == b.isLoading &&
            a.isFetching == b.isFetching
}

private class UiInfiniteQueryHolder<T, P>(private val scope: CoroutineScope) {
    var activeClient: KilnQueryClient? = null
    var activeKey: List<Any?> = emptyList()
    var activeInitialPageParam: Any? = null
    var activeStaleTime: Double? = null
    var activeGcTime: Double? = null
    var activeEnabled: Boolean? = null
    var activeRetry: Double? = null
    var activeRetryDelay: Double? = null
    var latestQueryFn: suspend (P) -> T = { error("Unbound infinite queryFn") }
    var latestGetNextPageParam: (T, MutableList<T>, P, MutableList<P>) -> P? = { _, _, _, _ -> null }
    var needsDrain = false

    val refetch: () -> Unit = {
        val client = activeClient
        val key = activeKey
        if (client != null) {
            scope.launch { client.invalidateQueries(KilnQueryFilter(queryKey = key, exact = true)) }
        }
    }

    val fetchNextPage: () -> Unit = {
        val current = currentResult
        val client = activeClient
        if (client != null && current.hasNextPage && !current.isFetchingNextPage) {
            @Suppress("UNCHECKED_CAST")
            val options = KilnInfiniteOptions<T, P>(
                queryKey = activeKey,
                queryFn = { ctx -> latestQueryFn(ctx.pageParam) },
                initialPageParam = activeInitialPageParam as P,
                getNextPageParam = { last, pages, param, params -> latestGetNextPageParam(last, pages, param, params) },
                staleTime = activeStaleTime,
                gcTime = activeGcTime,
                enabled = activeEnabled,
                retry = activeRetry ?: 0.0,
                retryDelay = activeRetryDelay,
            )
            scope.launch { runCatching { client.fetchNextPage(options) } }
        }
    }

    private var currentResult: KilnUiInfiniteQueryResult<T, P> = buildResult(KilnQueryState())
    private val resultState = mutableStateOf(currentResult, referentialEqualityPolicy())

    val accessor: () -> KilnUiInfiniteQueryResult<T, P> = {
        kilnUiTrackDep(this) { resultState.value }
    }

    val subscription = QuerySubscription<KilnInfiniteData<T, P>>(scope) { next, inComposition ->
        val built = buildResult(next)
        if (sameInfiniteResult(currentResult, built)) return@QuerySubscription
        currentResult = built
        resultState.value = built
        if (inComposition) {
            kilnUiMarkDepChanged(this)
            needsDrain = true
        } else {
            kilnUiNotifyDep(this)
        }
    }

    private fun buildResult(state: KilnQueryState<KilnInfiniteData<T, P>>): KilnUiInfiniteQueryResult<T, P> {
        val data = state.data
        val pages = data?.pages ?: mutableListOf()
        val pageParams = data?.pageParams ?: mutableListOf()
        val nextParam = if (pages.isNotEmpty() && pageParams.isNotEmpty()) {
            latestGetNextPageParam(pages.last(), pages, pageParams.last(), pageParams)
        } else null
        val hasNext = nextParam != null
        val isFetchingNext = state.isFetching && pages.isNotEmpty()
        return KilnUiInfiniteQueryResult(
            status = state.status,
            pages = pages,
            pageParams = pageParams,
            error = state.error?.message ?: state.error?.toString(),
            isLoading = state.status == "pending" && state.isFetching,
            isFetching = state.isFetching,
            isFetchingNextPage = isFetchingNext,
            hasNextPage = hasNext,
            fetchNextPage = fetchNextPage,
            refetch = refetch,
        )
    }

    private fun sameInfiniteResult(
        a: KilnUiInfiniteQueryResult<T, P>,
        b: KilnUiInfiniteQueryResult<T, P>,
    ): Boolean =
        a.status == b.status &&
            (a.pages === b.pages || (a.pages.isEmpty() && b.pages.isEmpty())) &&
            (a.pageParams === b.pageParams || (a.pageParams.isEmpty() && b.pageParams.isEmpty())) &&
            a.error == b.error &&
            a.isLoading == b.isLoading &&
            a.isFetching == b.isFetching &&
            a.isFetchingNextPage == b.isFetchingNextPage &&
            a.hasNextPage == b.hasNextPage
}

@Composable
fun <T> kilnUi_useQuery(
    queryKey: List<Any?>,
    queryFn: suspend () -> T,
    staleTime: Double? = null,
    gcTime: Double? = null,
    enabled: Boolean? = null,
    retry: Double? = null,
    retryDelay: Double? = null,
): () -> KilnUiQueryResult<T> {
    val client = kilnUi_useQueryClient()
    val scope = rememberCoroutineScope()
    val holder = remember { UiQueryHolder<T>(scope) }
    val normalizedKey = kilnNormalizeQueryKey(queryKey)
    val effectiveRetry = retry ?: 0.0
    holder.activeClient = client
    holder.activeKey = normalizedKey
    holder.latestQueryFn = queryFn
    holder.subscription.syncSource(client, normalizedKey)
    val config = QuerySubscriptionKey(
        client = client,
        queryKey = normalizedKey,
        enabled = enabled,
        staleTime = staleTime,
        gcTime = gcTime,
        retry = effectiveRetry,
        retryDelay = retryDelay,
    )
    holder.subscription.Bind(config) {
        client.observe(
            KilnQueryOptions(
                queryKey = normalizedKey,
                queryFn = { holder.latestQueryFn() },
                staleTime = staleTime,
                gcTime = gcTime,
                enabled = enabled,
                retry = effectiveRetry,
                retryDelay = retryDelay,
            ),
        )
    }
    SideEffect {
        if (holder.needsDrain) {
            holder.needsDrain = false
            kilnUiDrainDeps()
        }
    }
    return holder.accessor
}

@Composable
fun <T, P> kilnUi_useInfiniteQuery(
    queryKey: List<Any?>,
    initialPageParam: P,
    queryFn: suspend (P) -> T,
    getNextPageParam: (T, MutableList<T>, P, MutableList<P>) -> P?,
    staleTime: Double? = null,
    gcTime: Double? = null,
    enabled: Boolean? = null,
    retry: Double? = null,
    retryDelay: Double? = null,
): () -> KilnUiInfiniteQueryResult<T, P> {
    val client = kilnUi_useQueryClient()
    val scope = rememberCoroutineScope()
    val holder = remember { UiInfiniteQueryHolder<T, P>(scope) }
    val normalizedKey = kilnNormalizeQueryKey(queryKey)
    val effectiveRetry = retry ?: 0.0
    holder.activeClient = client
    holder.activeKey = normalizedKey
    holder.activeInitialPageParam = initialPageParam
    holder.activeStaleTime = staleTime
    holder.activeGcTime = gcTime
    holder.activeEnabled = enabled
    holder.activeRetry = effectiveRetry
    holder.activeRetryDelay = retryDelay
    holder.latestQueryFn = queryFn
    holder.latestGetNextPageParam = getNextPageParam
    holder.subscription.syncSource(client, normalizedKey)
    val config = QuerySubscriptionKey(
        client = client,
        queryKey = normalizedKey,
        enabled = enabled,
        staleTime = staleTime,
        gcTime = gcTime,
        retry = effectiveRetry,
        retryDelay = retryDelay,
        initialPageParam = initialPageParam,
    )
    holder.subscription.Bind(config) {
        client.observeInfinite(
            KilnInfiniteOptions(
                queryKey = normalizedKey,
                queryFn = { ctx -> holder.latestQueryFn(ctx.pageParam) },
                initialPageParam = initialPageParam,
                getNextPageParam = { last, pages, param, params ->
                    holder.latestGetNextPageParam(last, pages, param, params)
                },
                staleTime = staleTime,
                gcTime = gcTime,
                enabled = enabled,
                retry = effectiveRetry,
                retryDelay = retryDelay,
            ),
        )
    }
    SideEffect {
        if (holder.needsDrain) {
            holder.needsDrain = false
            kilnUiDrainDeps()
        }
    }
    return holder.accessor
}

@Composable
fun <T> kilnUi_useQuery(options: KilnUiQueryOptions<T>): () -> KilnUiQueryResult<T> = kilnUi_useQuery(
    options.queryKey, options.queryFn, options.staleTime, options.gcTime, options.enabled, options.retry, options.retryDelay,
)

@Composable
fun <T, P> kilnUi_useInfiniteQuery(options: KilnUiInfiniteQueryOptions<T, P>): () -> KilnUiInfiniteQueryResult<T, P> =
    kilnUi_useInfiniteQuery(
        queryKey = options.queryKey,
        initialPageParam = options.initialPageParam,
        queryFn = options.queryFn,
        getNextPageParam = options.getNextPageParam,
        staleTime = options.staleTime,
        gcTime = options.gcTime,
        enabled = options.enabled,
        retry = options.retry,
        retryDelay = options.retryDelay,
    )

class KilnUiNavigator internal constructor(
    private val call: (String, Map<String, String>, Map<String, Any>, Boolean) -> Unit,
) {
    operator fun invoke(
        to: String,
        params: Map<String, String> = emptyMap(),
        search: Map<String, Any> = emptyMap(),
        replace: Boolean = false,
    ) = call(to, params, search, replace)
}

@Composable
fun <T, P> kilnUi_useInfiniteQuery(
    queryKey: List<Any?>,
    initialPageParam: P,
    queryFn: suspend (P) -> T,
    getNextPageParam: (T) -> P?,
    staleTime: Double? = null,
    gcTime: Double? = null,
    enabled: Boolean? = null,
    retry: Double? = null,
    retryDelay: Double? = null,
): () -> KilnUiInfiniteQueryResult<T, P> = kilnUi_useInfiniteQuery(
    queryKey = queryKey,
    initialPageParam = initialPageParam,
    queryFn = queryFn,
    getNextPageParam = { last, _, _, _ -> getNextPageParam(last) },
    staleTime = staleTime,
    gcTime = gcTime,
    enabled = enabled,
    retry = retry,
    retryDelay = retryDelay,
)

@Composable
fun kilnUi_useNavigate(): KilnUiNavigator {
    val router = rememberUpdatedState(LocalKilnRouter.current)
    return remember {
        KilnUiNavigator { to, params, search, replace ->
            router.value?.navigate(Destination(to, params, search), replace = replace)
        }
    }
}

@Composable
fun kilnUi_useGoBack(): () -> Unit {
    val router = rememberUpdatedState(LocalKilnRouter.current)
    return remember { { router.value?.back() } }
}

@Composable
fun kilnUi_useBackHandler(handler: () -> Boolean, depth: Double = 0.0) {
    val router = LocalKilnRouter.current
    if (router == null) {
        val host = LocalKilnUiFocus.current ?: return
        val latest by rememberUpdatedState(handler)
        DisposableEffect(host, depth) {
            val remove = host.addBackHandler(depth.toInt()) { latest() }
            onDispose(remove)
        }
        return
    }
    val entry = LocalKilnRouteEntry.current ?: router.current
    useBackHandler(router, entry, depth.toInt(), handler)
}

/** The entry of the page, which never changes; outside a page, the current one, read when asked for. */
private fun readRouteEntry(page: RouteEntry?, router: KilnRouter?): RouteEntry? =
    page ?: router?.let { currentRouter -> kilnUiTrackDep(currentRouter) { currentRouter.current } }

private class RouteParamsHolder {
    var router: KilnRouter? = null
    var page: RouteEntry? = null
    private var hasCached = false
    private var cachedEntry: RouteEntry? = null
    private var cachedValue: LinkedHashMap<String, String> = LinkedHashMap()

    val accessor: () -> LinkedHashMap<String, String> = {
        val currentEntry = readRouteEntry(page, router)
        if (hasCached && cachedEntry === currentEntry) {
            cachedValue
        } else {
            LinkedHashMap(currentEntry?.destination?.params ?: emptyMap()).also {
                cachedEntry = currentEntry
                cachedValue = it
                hasCached = true
            }
        }
    }
}

@Composable
fun kilnUi_useRouteParams(): () -> LinkedHashMap<String, String> {
    val router = LocalKilnRouter.current
    val page = LocalKilnRouteEntry.current
    val holder = remember { RouteParamsHolder() }
    holder.router = router
    holder.page = page
    return holder.accessor
}

private class SearchHolder<T>(var read: (LinkedHashMap<String, Any?>) -> T) {
    var router: KilnRouter? = null
    var page: RouteEntry? = null
    private var hasCached = false
    private var cachedEntry: RouteEntry? = null
    private var cachedValue: Any? = null

    @Suppress("UNCHECKED_CAST")
    val accessor: () -> T = {
        val currentEntry = readRouteEntry(page, router)
        if (hasCached && cachedEntry === currentEntry) {
            cachedValue as T
        } else {
            read(LinkedHashMap<String, Any?>(currentEntry?.destination?.search ?: emptyMap())).also {
                cachedEntry = currentEntry
                cachedValue = it
                hasCached = true
            }
        }
    }
}

/** `read` builds the type of the call from the search; its required fields are empty without a router. */
@Composable
fun <T> kilnUi_useSearch(read: (LinkedHashMap<String, Any?>) -> T): () -> T {
    val router = LocalKilnRouter.current
    val page = LocalKilnRouteEntry.current
    val holder = remember { SearchHolder(read) }
    holder.router = router
    holder.page = page
    holder.read = read
    return holder.accessor
}

/** The search of `navigate`: names and values in turns; a `null` value is an absent field. */
fun kilnSearchOf(vararg pairs: Any?): Map<String, Any> = buildMap {
    for (i in pairs.indices step 2) pairs[i + 1]?.let { put(pairs[i] as String, it) }
}

fun kilnSearchString(search: Map<String, Any?>, name: String): String? = search[name] as? String
fun kilnSearchNumber(search: Map<String, Any?>, name: String): Double? = search[name] as? Double
fun kilnSearchBoolean(search: Map<String, Any?>, name: String): Boolean? = search[name] as? Boolean
fun kilnSearchRequiredString(search: Map<String, Any?>, name: String): String = kilnSearchString(search, name) ?: ""
fun kilnSearchRequiredNumber(search: Map<String, Any?>, name: String): Double = kilnSearchNumber(search, name) ?: 0.0
fun kilnSearchRequiredBoolean(search: Map<String, Any?>, name: String): Boolean = kilnSearchBoolean(search, name) ?: false

private class RouteContextHolder {
    var router: KilnRouter? = null
    var page: RouteEntry? = null

    val handle = KilnUiRouteContext(
        scrollAnchor = {
            val currentRouter = router
            val currentEntry = readRouteEntry(page, currentRouter)
            if (currentRouter != null && currentEntry != null) currentRouter.context(currentEntry).scrollAnchor else null
        },
        focusKey = {
            val currentRouter = router
            val currentEntry = readRouteEntry(page, currentRouter)
            if (currentRouter != null && currentEntry != null) currentRouter.context(currentEntry).focusKey else null
        },
        save = { scrollAnchor, focusKey ->
            router?.saveContext(PageContext(scrollAnchor = scrollAnchor, focusKey = focusKey))
        },
    )
}

@Composable
fun kilnUi_useRouteContext(): KilnUiRouteContext {
    val router = LocalKilnRouter.current
    val page = LocalKilnRouteEntry.current
    val holder = remember { RouteContextHolder() }
    holder.router = router
    holder.page = page
    return holder.handle
}

fun kilnUi_logFrame(tag: String, message: String) {
    Choreographer.getInstance().postFrameCallback {
        Log.i(tag, message)
    }
}
