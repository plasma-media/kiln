package app.kiln.logic

import java.util.ServiceLoader

/**
 * What `untrack`, `flush` and `logFrame` of a logic module do depends on who runs it. The runtime of the interface
 * registers its own host as a service; without it there are no signals to track and no frames to wait for.
 * The logic runtime does not depend on the interface, and an application which calls none of the three keeps none
 * of this after shrinking.
 */
interface KilnHost {
    fun <T> untrack(compute: () -> T): T
    fun flush()
    fun logFrame(tag: String, message: String)
}

private object PlainHost : KilnHost {
    override fun <T> untrack(compute: () -> T): T = compute()
    override fun flush() {}
    override fun logFrame(tag: String, message: String) = println("[$tag] $message")
}

private val host: KilnHost by lazy {
    ServiceLoader.load(KilnHost::class.java, KilnHost::class.java.classLoader).firstOrNull() ?: PlainHost
}

fun <T> kilnUntrack(compute: () -> T): T = host.untrack(compute)

fun kilnFlush() = host.flush()

fun kilnLogFrame(tag: String, message: String) = host.logFrame(tag, message)
