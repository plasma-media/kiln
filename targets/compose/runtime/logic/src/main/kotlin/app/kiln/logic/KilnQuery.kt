package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import soil.query.QueryCache
import soil.query.QueryId
import soil.query.QueryState
import soil.query.core.getOrNull
import kotlin.math.ceil
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

data class KilnQueryContext(val queryKey: MutableList<Any?>)
data class KilnPageContext<P>(val queryKey: MutableList<Any?>, val pageParam: P)

data class KilnQueryOptions<T>(
    val queryKey: List<Any?>,
    val queryFn: suspend (KilnQueryContext) -> T,
    val staleTime: Double? = null,
    val gcTime: Double? = null,
    val enabled: Boolean? = null,
    val retry: Double? = null,
    val retryDelay: Double? = null,
)

data class KilnInfiniteOptions<T, P>(
    val queryKey: List<Any?>,
    val queryFn: suspend (KilnPageContext<P>) -> T,
    val initialPageParam: P,
    val getNextPageParam: (T, MutableList<T>, P, MutableList<P>) -> P?,
    val staleTime: Double? = null,
    val gcTime: Double? = null,
    val enabled: Boolean? = null,
    val retry: Double? = null,
    val retryDelay: Double? = null,
)

/** Настройки `useQuery` значением: `UiQueryOptions<T>` API. Их строит и обычная функция логики. */
data class KilnUiQueryOptions<T>(
    val queryKey: List<Any?>,
    val queryFn: suspend () -> T,
    val staleTime: Double? = null,
    val gcTime: Double? = null,
    val enabled: Boolean? = null,
    val retry: Double? = null,
    val retryDelay: Double? = null,
)

data class KilnUiInfiniteQueryOptions<T, P>(
    val queryKey: List<Any?>,
    val initialPageParam: P,
    val queryFn: suspend (P) -> T,
    val getNextPageParam: (T, MutableList<T>, P, MutableList<P>) -> P?,
    val staleTime: Double? = null,
    val gcTime: Double? = null,
    val enabled: Boolean? = null,
    val retry: Double? = null,
    val retryDelay: Double? = null,
)

data class KilnInfiniteData<T, P>(val pages: MutableList<T>, val pageParams: MutableList<P>)

data class KilnQueryFilter(val queryKey: List<Any?>? = null, val exact: Boolean? = null)

data class KilnMutationOptions<V, T>(
    val mutationFn: suspend (V) -> T,
    val onSuccess: (suspend (T, V) -> Unit)? = null,
)

data class KilnQueryState<out T>(
    val status: String = "pending",
    val data: T? = null,
    val error: Exception? = null,
    val isFetching: Boolean = false,
)

fun <T> queryOptions(options: KilnQueryOptions<T>) = options
fun <T, P> infiniteQueryOptions(options: KilnInfiniteOptions<T, P>) = options
fun <V, T> mutationOptions(options: KilnMutationOptions<V, T>) = options

/** Active entries own all work for their key. Soil holds the inactive entries and their TTLs. */
class KilnQueryClient(
    idleCapacity: Int = DEFAULT_IDLE_CAPACITY,
    /** The client of the application: nobody owns it, so `close` only drops the keys nobody reads. */
    private val shared: Boolean = false,
) : AutoCloseable {
    init {
        require(idleCapacity > 0) { "idleCapacity must be positive" }
    }

    private val monitor = Any()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val epoch = TimeSource.Monotonic.markNow()
    private val active = mutableMapOf<List<Any?>, Entry>()
    private val idle = QueryCache(capacity = idleCapacity)
    private var closed = false

    private class FetchTask(
        val deferred: Deferred<Any?>,
        var supersededBy: FetchTask? = null,
    )

    private class Entry {
        val state = MutableStateFlow(KilnQueryState<Any?>())
        var updatedAt = Double.NEGATIVE_INFINITY
        var invalidated = false
        var visitors = 0
        var retention = -1.0
        var expiresAt = Double.POSITIVE_INFINITY
        var task: FetchTask? = null
        var restore: KilnQueryState<Any?>? = null
        var observers = linkedMapOf<Any, Request>()
    }

    private class Request(
        val key: List<Any?>,
        val staleTime: Double?,
        val gcTime: Double?,
        val enabled: Boolean?,
        val retry: Double?,
        val retryDelay: Double?,
        val load: suspend (previous: Any?) -> Any?,
    )

    private fun normalize(key: List<Any?>): List<Any?> = key.map { value ->
        when (value) {
            is Number -> value.toDouble().let { if (!it.isFinite()) null else if (it == 0.0) 0.0 else it }
            null, is String, is Boolean -> value
            else -> throw IllegalArgumentException("Unsupported query key part")
        }
    }

    private fun now(): Double = epoch.elapsedNow().inWholeNanoseconds / 1_000_000.0

    private fun id(key: List<Any?>) = QueryId<Entry>("kiln", key)

    private fun idleEntry(key: List<Any?>): Entry? {
        val entry = idle[id(key)]?.reply?.getOrNull() as? Entry ?: return null
        if (now() >= entry.expiresAt) {
            idle.delete(id(key))
            return null
        }
        return entry
    }

    private fun activate(key: List<Any?>): Entry {
        check(!closed) { "Query client is closed" }
        return active.getOrPut(key) {
            val entry = idleEntry(key) ?: Entry()
            idle.delete(id(key))
            entry
        }
    }

    private fun retire(key: List<Any?>, entry: Entry) {
        if (entry.visitors > 0 || entry.observers.isNotEmpty() || active[key] !== entry) return
        if (entry.task != null) cancelFetch(entry)
        active.remove(key)
        if (entry.retention > 0) {
            // Soil's TimeBasedCache truncates Duration via inWholeSeconds; round Soil's TTL up to
            // at least 1s so sub-second gcTime is not evicted immediately, and enforce exact ms expiry
            // via entry.expiresAt in idleEntry() and trimMemory(critical = false).
            entry.expiresAt = if (entry.retention.isFinite()) now() + entry.retention else Double.POSITIVE_INFINITY
            val soilTtl = if (!entry.retention.isFinite()) {
                Duration.INFINITE
            } else {
                ceil(entry.retention / 1000.0).toLong().coerceAtLeast(1L).seconds
            }
            idle.set(id(key), QueryState.success(entry), soilTtl)
        }
    }

    private fun cancelFetch(entry: Entry): FetchTask? {
        val task = entry.task ?: return null
        entry.task = null
        entry.restore?.let { entry.state.value = it }
        entry.restore = null
        task.deferred.cancel()
        return task
    }

    private fun isFresh(entry: Entry, request: Request): Boolean =
        entry.state.value.status != "error" &&
            entry.updatedAt != Double.NEGATIVE_INFINITY && !entry.invalidated &&
            now() - entry.updatedAt < (request.staleTime ?: 0.0)

    private fun start(entry: Entry, request: Request, force: Boolean, defaultRetry: Int): FetchTask? {
        entry.task?.let { return it }
        val previous = entry.state.value
        if (!force && isFresh(entry, request)) return null
        entry.restore = previous
        entry.state.value = previous.copy(
            status = if (entry.updatedAt == Double.NEGATIVE_INFINITY) "pending" else previous.status,
            error = if (entry.updatedAt == Double.NEGATIVE_INFINITY) null else previous.error,
            isFetching = true,
        )
        lateinit var task: FetchTask
        val deferred = scope.async(start = CoroutineStart.LAZY) {
            try {
                val data = attempt(request, previous.data, defaultRetry)
                currentCoroutineContext().ensureActive()
                synchronized(monitor) {
                    if (entry.task === task) {
                        entry.restore = null
                        entry.task = null
                        entry.updatedAt = now()
                        entry.invalidated = false
                        entry.state.value = KilnQueryState("success", data)
                    }
                }
                data
            } catch (error: CancellationException) {
                synchronized(monitor) {
                    if (entry.task === task) cancelFetch(entry)
                }
                throw error
            } catch (error: Exception) {
                synchronized(monitor) {
                    if (entry.task === task) {
                        entry.restore = null
                        entry.task = null
                        entry.state.value = entry.state.value.copy(status = "error", error = error, isFetching = false)
                    }
                }
                throw error
            }
        }
        task = FetchTask(deferred)
        entry.task = task
        deferred.start()
        return task
    }

    private suspend fun attempt(request: Request, previous: Any?, defaultRetry: Int): Any? {
        var remaining = request.retry?.toInt()?.coerceAtLeast(0) ?: defaultRetry
        var backoff = 1000L
        while (true) {
            try {
                return request.load(previous)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (remaining-- == 0) throw error
                delay(request.retryDelay?.toLong() ?: backoff)
                backoff = (backoff * 2).coerceAtMost(30_000)
            }
        }
    }

    private fun retain(entry: Entry, request: Request) {
        entry.retention = maxOf(entry.retention, request.gcTime ?: 300_000.0)
    }

    private suspend fun fetch(request: Request, force: Boolean = false): Any? {
        currentCoroutineContext().ensureActive()
        val (entry, task, current) = synchronized(monitor) {
            val idle = idleEntry(request.key)
            if (!force && idle != null && isFresh(idle, request)) return idle.state.value.data
            val entry = activate(request.key)
            entry.visitors++
            retain(entry, request)
            Triple(entry, start(entry, request, force, defaultRetry = 0), entry.state.value.data)
        }
        try {
            var currentTask = task
            var result = current
            while (currentTask != null) {
                try {
                    result = currentTask.deferred.await()
                    break
                } catch (error: CancellationException) {
                    currentCoroutineContext().ensureActive()
                    val next = synchronized(monitor) {
                        if (closed) null else currentTask.supersededBy
                    } ?: throw error
                    currentTask = next
                }
            }
            return result
        } finally {
            synchronized(monitor) {
                entry.visitors--
                retire(request.key, entry)
            }
        }
    }

    private fun <T> KilnQueryOptions<T>.request(): Request = Request(
        normalize(queryKey), staleTime, gcTime, enabled, retry, retryDelay,
    ) { queryFn(KilnQueryContext(queryKey.toMutableList())) }

    @Suppress("UNCHECKED_CAST")
    suspend fun <T> fetchQuery(options: KilnQueryOptions<T>): T = fetch(options.request()) as T

    suspend fun <T> prefetchQuery(options: KilnQueryOptions<T>) {
        ignoreQueryError { fetchQuery(options) }
    }

    /** `UiQueryOptions` are good for the imperative calls too, as on the web. */
    suspend fun <T> fetchQuery(options: KilnUiQueryOptions<T>): T = fetchQuery(options.imperative())

    suspend fun <T> prefetchQuery(options: KilnUiQueryOptions<T>) = prefetchQuery(options.imperative())

    private fun <T> KilnUiQueryOptions<T>.imperative() =
        KilnQueryOptions(queryKey, { queryFn() }, staleTime, gcTime, enabled, retry, retryDelay)

    @Suppress("UNCHECKED_CAST")
    private fun <T, P> KilnInfiniteOptions<T, P>.request(next: Boolean): Request = Request(
        normalize(queryKey), staleTime, gcTime, enabled, retry, retryDelay,
    ) { previous ->
        val old = previous as? KilnInfiniteData<T, P>
        val pages = if (next) old?.pages?.toMutableList() ?: mutableListOf() else mutableListOf()
        val params = if (next) old?.pageParams?.toMutableList() ?: mutableListOf() else mutableListOf()
        val count = if (next) 1 else maxOf(1, old?.pages?.size ?: 0)
        for (index in 0 until count) {
            val param = if (pages.isEmpty()) initialPageParam else {
                getNextPageParam(pages.last(), pages.toMutableList(), params.last(), params.toMutableList())
                    ?: break
            }
            pages.add(queryFn(KilnPageContext(queryKey.toMutableList(), param)))
            params.add(param)
        }
        KilnInfiniteData(pages, params)
    }

    @Suppress("UNCHECKED_CAST")
    suspend fun <T, P> fetchInfiniteQuery(options: KilnInfiniteOptions<T, P>): KilnInfiniteData<T, P> =
        fetch(options.request(next = false)) as KilnInfiniteData<T, P>

    suspend fun <T, P> prefetchInfiniteQuery(options: KilnInfiniteOptions<T, P>) {
        ignoreQueryError { fetchInfiniteQuery(options) }
    }

    @Suppress("UNCHECKED_CAST")
    suspend fun <T, P> fetchNextPage(options: KilnInfiniteOptions<T, P>): KilnInfiniteData<T, P> =
        fetch(options.request(next = true), force = true) as KilnInfiniteData<T, P>

    suspend fun invalidateQueries(filter: KilnQueryFilter = KilnQueryFilter()) {
        val prefix = normalize(filter.queryKey.orEmpty())
        val exact = filter.queryKey != null && filter.exact == true
        val tasks = synchronized(monitor) {
            idle.keys.filterIsInstance<QueryId<*>>()
                .filter { matches(it.tags.single() as List<*>, prefix, exact) }
                .forEach { key -> (idle[key]?.reply?.getOrNull() as? Entry)?.invalidated = true }
            active.mapNotNull { (key, entry) ->
                if (!matches(key, prefix, exact)) return@mapNotNull null
                entry.invalidated = true
                val observed = entry.observers.values.lastOrNull { it.enabled != false } ?: return@mapNotNull null
                val superseded = if (entry.updatedAt != Double.NEGATIVE_INFINITY) cancelFetch(entry) else null
                val started = start(entry, observed, force = true, defaultRetry = 3)
                if (superseded != null && started != null) superseded.supersededBy = started
                started
            }
        }
        for (task in tasks) ignoreQueryError { task.deferred.await() }
    }

    private fun matches(key: List<*>, prefix: List<Any?>, exact: Boolean): Boolean =
        if (exact) key == prefix else key.take(prefix.size) == prefix

    @Suppress("UNCHECKED_CAST")
    fun <T> getQueryData(queryKey: List<Any?>): T? = synchronized(monitor) {
        val key = normalize(queryKey)
        (active[key] ?: idleEntry(key))?.state?.value?.data as T?
    }

    @Suppress("UNCHECKED_CAST")
    fun <T> peekState(queryKey: List<Any?>): KilnQueryState<T> = synchronized(monitor) {
        val key = normalize(queryKey)
        (active[key] ?: idleEntry(key))?.state?.value as? KilnQueryState<T> ?: KilnQueryState()
    }

    fun <T> setQueryData(queryKey: List<Any?>, data: T): T {
        val key = normalize(queryKey)
        synchronized(monitor) {
            check(!closed) { "Query client is closed" }
            val entry = active[key] ?: idleEntry(key) ?: activate(key)
            if (entry.retention < 0) entry.retention = 300_000.0
            entry.updatedAt = now()
            entry.invalidated = false
            entry.state.value = KilnQueryState("success", data, isFetching = entry.task != null)
            if (entry.task != null) entry.restore = entry.state.value.copy(isFetching = false)
            retire(key, entry)
        }
        return data
    }

    suspend fun <V, T> executeMutation(options: KilnMutationOptions<V, T>, value: V): T {
        val result = options.mutationFn(value)
        currentCoroutineContext().ensureActive()
        options.onSuccess?.invoke(result, value)
        currentCoroutineContext().ensureActive()
        return result
    }

    @Suppress("UNCHECKED_CAST")
    private fun <T> observe(request: Request): Flow<KilnQueryState<T>> = flow {
        val owner = Any()
        val entry = synchronized(monitor) {
            activate(request.key).also {
                it.observers[owner] = request
                retain(it, request)
                if (request.enabled != false) start(it, request, force = false, defaultRetry = 3)
            }
        }
        try {
            emitAll(entry.state as Flow<KilnQueryState<T>>)
        } finally {
            synchronized(monitor) {
                entry.observers.remove(owner)
                retire(request.key, entry)
            }
        }
    }

    fun <T> observe(options: KilnQueryOptions<T>): Flow<KilnQueryState<T>> = observe(options.request())

    fun <T, P> observeInfinite(options: KilnInfiniteOptions<T, P>): Flow<KilnQueryState<KilnInfiniteData<T, P>>> =
        observe(options.request(next = false))

    /**
     * Releases inactive cache entries according to memory pressure.
     * When [critical] is false (e.g. TRIM_MEMORY_UI_HIDDEN / moderate pressure), only expired
     * inactive entries are evicted; valid cached entries remain available.
     * When [critical] is true (critical pressure or onLowMemory), all inactive entries are cleared.
     * Active observed entries are never dropped.
     */
    fun trimMemory(critical: Boolean = true) = synchronized(monitor) {
        if (critical) {
            idle.clear()
        } else {
            val current = now()
            idle.keys.toList().forEach { key ->
                val entry = idle[key]?.reply?.getOrNull() as? Entry
                if (entry != null && current >= entry.expiresAt) idle.delete(key)
            }
            idle.evict()
        }
    }

    override fun close() {
        synchronized(monitor) {
            if (shared) {
                idle.clear()
                return
            }
            closed = true
            active.values.forEach { cancelFetch(it) }
            active.clear()
            idle.clear()
            scope.cancel()
        }
    }

    companion object {
        /**
         * Default inactive cache capacity sized for Plasma TV Home + navigation:
         * 15 TMDB catalog rows (8 main + 7 genre in TmdbCatalogProvider.SECTIONS) + 4 local rows
         * (continue watching, recommendations, up next, favorites) with multi-page fetches
         * plus opened detail/season/filter queries without silent eviction.
         */
        const val DEFAULT_IDLE_CAPACITY = 256
    }

    private suspend fun ignoreQueryError(action: suspend () -> Unit) {
        try {
            action()
        } catch (error: CancellationException) {
            currentCoroutineContext().ensureActive()
        } catch (_: Exception) {
            // Failed requests publish their error in the shared query state.
        }
    }
}
