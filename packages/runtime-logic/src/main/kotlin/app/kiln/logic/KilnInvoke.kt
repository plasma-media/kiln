package app.kiln.logic

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.util.concurrent.ConcurrentHashMap

sealed interface KilnInvokeResult<out T, out E> {
    val tag: String
}

data class KilnInvokeResult_ok<T>(val value: T) : KilnInvokeResult<T, Nothing> {
    override val tag: String = "ok"
}

data class KilnInvokeResult_error<E>(val error: E) : KilnInvokeResult<Nothing, E> {
    override val tag: String = "error"
}

data class KilnInvokeBridgeError(val code: String, val message: String)

data class KilnInvokeResult_bridge_error(val error: KilnInvokeBridgeError) : KilnInvokeResult<Nothing, Nothing> {
    override val tag: String = "bridge-error"
}

typealias KilnCommandHandler = suspend (KilnJsonValue) -> KilnInvokeResult<KilnJsonValue, KilnJsonValue>

object KilnCommands {
    private val handlers = ConcurrentHashMap<String, KilnCommandHandler>()

    fun register(command: String, handler: KilnCommandHandler): AutoCloseable {
        require(handlers.putIfAbsent(command, handler) == null) { "Command is already registered" }
        return AutoCloseable { handlers.remove(command, handler) }
    }

    internal operator fun get(command: String): KilnCommandHandler? = handlers[command]
}

private fun bridgeError(code: String, message: String) =
    KilnInvokeResult_bridge_error(KilnInvokeBridgeError(code, message))

suspend fun <T, E> kilnInvoke(
    command: String,
    encodeArgs: () -> String,
    decodeValue: (KilnJsonValue) -> T,
    decodeError: (KilnJsonValue) -> E,
): KilnInvokeResult<T, E> {
    currentCoroutineContext().ensureActive()
    val handler = KilnCommands[command] ?: return bridgeError("unsupported", "Command is not registered")
    val args = when (val parsed = kilnJsonDecode(encodeArgs()) { it }) {
        is KilnJsonOk -> parsed.value
        is KilnJsonErr -> return bridgeError("invalid_arguments", "Command arguments are invalid")
    }
    val result = try {
        handler(args)
    } catch (error: CancellationException) {
        throw error
    } catch (_: Exception) {
        currentCoroutineContext().ensureActive()
        return bridgeError("handler_failed", "Command handler failed")
    }
    currentCoroutineContext().ensureActive()
    return try {
        when (result) {
            is KilnInvokeResult_ok -> KilnInvokeResult_ok(decodeValue(result.value))
            is KilnInvokeResult_error -> KilnInvokeResult_error(decodeError(result.error))
            is KilnInvokeResult_bridge_error -> result
        }
    } catch (_: KilnJsonValidationException) {
        bridgeError("invalid_result", "Command reply is invalid")
    }
}
