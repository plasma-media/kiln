package app.kiln.fixture

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.os.Bundle
import app.kiln.logic.kilnFetch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

class DataSmokeRunner : Instrumentation() {
    private var port: String? = null

    override fun onCreate(arguments: Bundle) {
        super.onCreate(arguments)
        port = arguments.getString("port")
        start()
    }

    override fun onStart() {
        val result = Bundle()
        var activity: DataSmokeActivity? = null
        try {
            val base = "http://10.0.2.2:" + requireNotNull(port).toInt()
            val intent = Intent(targetContext, DataSmokeActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra("base", base)
            val screen = startActivitySync(intent) as DataSmokeActivity
            activity = screen
            runBlocking {
                withTimeout(15_000) {
                    val checked = screen.checked.await()
                    check(checked == "row-1|row-1|row-2") { checked }
                    runOnMainSync { screen.showSlow = true }
                    check(kilnFetch("$base/started").text() == "started")
                    runOnMainSync { screen.showSlow = false }
                    check(kilnFetch("$base/disconnected").text() == "disconnected")
                    check(!screen.published.isCompleted)
                }
            }
            result.putString("stream", "\nKILN_DATA_SMOKE_OK\n")
            finish(Activity.RESULT_OK, result)
        } catch (error: Throwable) {
            result.putString("stream", "\nKILN_DATA_SMOKE_FAILED: ${error.message}\n")
            finish(Activity.RESULT_CANCELED, result)
        } finally {
            activity?.let { runOnMainSync { it.finish() } }
        }
    }
}
