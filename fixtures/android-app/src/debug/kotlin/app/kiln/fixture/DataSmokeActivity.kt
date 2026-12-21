package app.kiln.fixture

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.kiln.logic.KilnQueryOptions
import app.kiln.logic.kilnFetch
import app.kiln.runtime.rememberQuery
import app.kiln.runtime.rememberQueryClient
import kotlinx.coroutines.CompletableDeferred

class DataSmokeActivity : ComponentActivity() {
    val checked = CompletableDeferred<String>()
    val published = CompletableDeferred<String>()
    var showSlow by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val base = requireNotNull(intent.getStringExtra("base"))
        setContent {
            val client = rememberQueryClient()
            val options = KilnQueryOptions(
                queryKey = listOf("catalog", "trending"),
                staleTime = 60_000.0,
                queryFn = { kilnFetch("$base/row").text() },
            )
            LaunchedEffect(client) {
                try {
                    val first = client.fetchQuery(options)
                    val cached = client.fetchQuery(options)
                    client.invalidateQueries(app.kiln.logic.KilnQueryFilter(listOf("catalog")))
                    val refreshed = client.fetchQuery(options)
                    checked.complete("$first|$cached|$refreshed")
                } catch (error: Exception) {
                    checked.completeExceptionally(error)
                    if (error is kotlinx.coroutines.CancellationException) throw error
                }
            }
            Column {
                if (showSlow) {
                    val request = androidx.compose.runtime.remember(base) {
                        KilnQueryOptions(
                            queryKey = listOf("catalog", "slow"),
                            queryFn = { kilnFetch("$base/slow").text() },
                        )
                    }
                    val result by rememberQuery(client, request)
                    LaunchedEffect(result.data) {
                        result.data?.let { published.complete(it) }
                    }
                    Text(result.status)
                }
            }
        }
    }
}
