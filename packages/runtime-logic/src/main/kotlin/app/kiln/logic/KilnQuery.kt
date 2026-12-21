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
import kotlin.time.Duration.Companion.milliseconds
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
class KilnQueryClient : AutoCloseable {
    private val monitor = Any()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val epoch = TimeSource.Monotonic.markNow()
    private val active = mutableMapOf<List<Any?>, Entry>()
    private val idle = QueryCache()
    private var closed = false

    private class Entry {
        val state = MutableStateFlow(KilnQueryState<Any?>())
        var updatedAt = Double.NEGATIVE_INFINITY
        var invalidated = false
        var visitors = 0
        var retention = -1.0
        var task: Deferred<Any?>? = null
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

    private fun idleEntry(key: List<Any?>): Entry? =
        idle[id(key)]?.reply?.getOrNull() as? Entry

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
            idle.set(id(key), QueryState.success(entry), entry.retention.milliseconds)
        }
    }

    private fun cancelFetch(entry: Entry) {
        val task = entry.task ?: return
        entry.task = null
        entry.restore?.let { entry.state.value = it }
        entry.restore = null
        task.cancel()
    }

    private fun isFresh(entry: Entry, request: Request): Boolean =
        entry.updatedAt != Double.NEGATIVE_INFINITY && !entry.invalidated &&
            now() - entry.updatedAt < (request.staleTime ?: 0.0)

    private fun start(entry: Entry, request: Request, force: Boolean, defaultRetry: Int): Deferred<Any?>? {
        entry.task?.let { return it }
        val previous = entry.state.value
        if (!force && isFresh(entry, request)) return null
        entry.restore = previous
        entry.state.value = previous.copy(
            status = if (entry.updatedAt == Double.NEGATIVE_INFINITY) "pending" else previous.status,
            error = if (entry.updatedAt == Double.NEGATIVE_INFINITY) null else previous.error,
            isFetching = true,
        )
        lateinit var task: Deferred<Any?>
        task = scope.async(start = CoroutineStart.LAZY) {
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
        entry.task = task
        task.start()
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
            return if (task == null) current else task.await()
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
                if (entry.updatedAt != Double.NEGATIVE_INFINITY) cancelFetch(entry)
                start(entry, observed, force = true, defaultRetry = 3)
            }
        }
        for (task in tasks) ignoreQueryError { task.await() }
    }

    private fun matches(key: List<*>, prefix: List<Any?>, exact: Boolean): Boolean =
        if (exact) key == prefix else key.take(prefix.size) == prefix

    @Suppress("UNCHECKED_CAST")
    fun <T> getQueryData(queryKey: List<Any?>): T? = synchronized(monitor) {
        val key = normalize(queryKey)
        (active[key] ?: idleEntry(key))?.state?.value?.data as T?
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

    fun trimMemory() = synchronized(monitor) { idle.clear() }

    override fun close() {
        synchronized(monitor) {
            closed = true
            active.values.forEach(::cancelFetch)
            active.clear()
            idle.clear()
            scope.cancel()
        }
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
