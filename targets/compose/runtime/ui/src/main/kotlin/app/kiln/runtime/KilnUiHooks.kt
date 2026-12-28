package app.kiln.runtime

import android.util.Log
import android.view.Choreographer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import app.kiln.logic.KilnInfiniteData
import app.kiln.logic.KilnInfiniteOptions
import app.kiln.logic.KilnQueryClient
import app.kiln.logic.KilnQueryFilter
import app.kiln.logic.KilnQueryOptions
import app.kiln.logic.KilnUiInfiniteQueryOptions
import app.kiln.logic.KilnUiQueryOptions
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
    val options = remember(queryKey, staleTime, gcTime, enabled, retry, retryDelay) {
        KilnQueryOptions(
            queryKey = queryKey,
            queryFn = { queryFn() },
            staleTime = staleTime,
            gcTime = gcTime,
            enabled = enabled,
            retry = retry ?: 0.0,
            retryDelay = retryDelay,
        )
    }
    val state = rememberQuery(client, options)
    LaunchedEffect(state.value) { kilnUiNotifyDep(state) }
    return {
        val current = kilnUiTrackDep(state) { state.value }
        KilnUiQueryResult(
            status = current.status,
            data = current.data,
            error = current.error?.message ?: current.error?.toString(),
            isLoading = current.status == "pending" && current.isFetching,
            isFetching = current.isFetching,
            refetch = { scope.launch { client.invalidateQueries(KilnQueryFilter(queryKey = queryKey, exact = true)) } },
        )
    }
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
    val options = remember(queryKey, initialPageParam, staleTime, gcTime, enabled, retry, retryDelay) {
        KilnInfiniteOptions(
            queryKey = queryKey,
            queryFn = { ctx -> queryFn(ctx.pageParam) },
            initialPageParam = initialPageParam,
            getNextPageParam = getNextPageParam,
            staleTime = staleTime,
            gcTime = gcTime,
            enabled = enabled,
            retry = retry ?: 0.0,
            retryDelay = retryDelay,
        )
    }
    val state = rememberInfiniteQuery(client, options)
    LaunchedEffect(state.value) { kilnUiNotifyDep(state) }
    return {
        val current = kilnUiTrackDep(state) { state.value }
        val data: KilnInfiniteData<T, P>? = current.data
        val pages = data?.pages ?: mutableListOf()
        val pageParams = data?.pageParams ?: mutableListOf()
        val nextParam = if (pages.isNotEmpty() && pageParams.isNotEmpty()) {
            getNextPageParam(pages.last(), pages, pageParams.last(), pageParams)
        } else null
        val hasNext = nextParam != null
        val isFetchingNext = current.isFetching && pages.isNotEmpty()
        KilnUiInfiniteQueryResult(
            status = current.status,
            pages = pages,
            pageParams = pageParams,
            error = current.error?.message ?: current.error?.toString(),
            isLoading = current.status == "pending" && current.isFetching,
            isFetching = current.isFetching,
            isFetchingNextPage = isFetchingNext,
            hasNextPage = hasNext,
            fetchNextPage = {
                if (hasNext && !isFetchingNext) {
                    scope.launch { runCatching { client.fetchNextPage(options) } }
                }
            },
            refetch = { scope.launch { client.invalidateQueries(KilnQueryFilter(queryKey = queryKey, exact = true)) } },
        )
    }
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
    val router = LocalKilnRouter.current
    return remember(router) {
        KilnUiNavigator { to, params, search, replace ->
            router?.navigate(Destination(to, params, search), replace = replace)
        }
    }
}

@Composable
fun kilnUi_useGoBack(): () -> Unit {
    val router = LocalKilnRouter.current
    return remember(router) { { router?.back() } }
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

@Composable
fun kilnUi_useRouteParams(): () -> LinkedHashMap<String, String> {
    val entry = kilnRouteEntry()
    return { LinkedHashMap(entry()?.destination?.params ?: emptyMap()) }
}

/** The entry of the page, which never changes; outside a page, the current one, read when asked for. */
@Composable
private fun kilnRouteEntry(): () -> RouteEntry? {
    val router = LocalKilnRouter.current
    val page = LocalKilnRouteEntry.current
    return { page ?: router?.current }
}

/** `read` builds the type of the call from the search; its required fields are empty without a router. */
@Composable
fun <T> kilnUi_useSearch(read: (LinkedHashMap<String, Any?>) -> T): () -> T {
    val entry = kilnRouteEntry()
    return { read(LinkedHashMap<String, Any?>(entry()?.destination?.search ?: emptyMap())) }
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

@Composable
fun kilnUi_useRouteContext(): KilnUiRouteContext {
    val router = LocalKilnRouter.current
    val entry = LocalKilnRouteEntry.current ?: router?.current
    return KilnUiRouteContext(
        scrollAnchor = { if (router != null && entry != null) router.context(entry).scrollAnchor else null },
        focusKey = { if (router != null && entry != null) router.context(entry).focusKey else null },
        save = { scrollAnchor, focusKey ->
            router?.saveContext(PageContext(scrollAnchor = scrollAnchor, focusKey = focusKey))
        },
    )
}

fun kilnUi_logFrame(tag: String, message: String) {
    Choreographer.getInstance().postFrameCallback {
        Log.i(tag, message)
    }
}
