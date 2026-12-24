package app.kiln.runtime

import app.kiln.logic.KilnHost

/** The host of logic modules in an application with an interface; found by `ServiceLoader`. */
class KilnUiHost : KilnHost {
    override fun <T> untrack(compute: () -> T): T = kilnUi_untrack(compute)
    override fun flush() = kilnUi_flush()
    override fun logFrame(tag: String, message: String) = kilnUi_logFrame(tag, message)
}
