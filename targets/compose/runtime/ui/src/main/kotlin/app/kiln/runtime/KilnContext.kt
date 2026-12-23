package app.kiln.runtime

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisallowComposableCalls
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf

private val Unprovided = Any()

/** A context of Solid 2.0. Its value never changes under one provider, hence a static local. */
class KilnContext<T> internal constructor(internal val hasDefault: Boolean, internal val default: T?) {
    internal val local = staticCompositionLocalOf<Any?> { Unprovided }
}

/** The message of the `ContextNotFoundError` of Solid. */
private const val NOT_FOUND = "Context has no provider above this read and no default value. Mount a provider above " +
    "this read, or create the context with a default."

class ContextNotFoundError : IllegalStateException(NOT_FOUND)

fun <T> kilnUi_createContext(): KilnContext<T> = KilnContext(false, null)

fun <T> kilnUi_createContext(default: T): KilnContext<T> = KilnContext(true, default)

/** `<Context value={…}>`: as in Solid, the value is read once, when the provider appears. */
@Composable
fun <T> KilnProvide(context: KilnContext<T>, value: @DisallowComposableCalls () -> T, content: @Composable () -> Unit) {
    CompositionLocalProvider(context.local provides remember(context) { value() }, content = content)
}

@Suppress("UNCHECKED_CAST")
@Composable
fun <T> kilnUi_useContext(context: KilnContext<T>): T {
    val value = context.local.current
    if (value !== Unprovided) return value as T
    if (context.hasDefault) return context.default as T
    throw ContextNotFoundError()
}

/**
 * Asked by a component before it runs, for the contexts without a default which it and its hooks read.
 * A missing provider goes to the nearest `<Errored>`, and the component renders nothing: an exception
 * cannot be caught during composition. Without a boundary it is thrown, as in Solid.
 */
@Composable
fun kilnUiHasContexts(vararg contexts: KilnContext<*>): Boolean {
    var found = true
    for (context in contexts) if (context.local.current === Unprovided) found = false
    if (found) return true
    val boundary = LocalKilnErrorBoundary.current ?: throw ContextNotFoundError()
    SideEffect { boundary.report(NOT_FOUND) }
    return false
}
