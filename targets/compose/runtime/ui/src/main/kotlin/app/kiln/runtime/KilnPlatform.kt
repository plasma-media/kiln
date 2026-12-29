package app.kiln.runtime

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.flow.drop

/** `setTvMode` of the application: one value for all screens, not kept between runs. */
private val tvOverride = mutableStateOf<Boolean?>(null)

fun kilnUi_setTvMode(value: Boolean?) {
    if (tvOverride.value == value) return
    tvOverride.value = value
    kilnUiNotifyDep(tvOverride)
}

internal fun kilnIsTvDevice(context: Context): Boolean =
    context.getSystemService(UiModeManager::class.java)?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

/** The state is read by the returned function, so only the place which calls it is subscribed. */
@Composable
fun kilnUi_useTvMode(): () -> Boolean {
    val context = LocalContext.current
    val detected = remember(context) { kilnIsTvDevice(context) }
    val latestDetected = rememberUpdatedState(detected)
    return remember {
        {
            kilnUiTrackDep(tvOverride) { tvOverride.value } ?: latestDetected.value
        }
    }
}

/** The window of `@media`: the same thresholds in dp. A reader is told of a new class only. */
@Composable
fun kilnUi_useWindowClass(): () -> String {
    val viewport = rememberKilnViewport()
    val viewportState = remember { mutableStateOf(viewport) }
    viewportState.value = viewport
    val windowClass = remember {
        derivedStateOf {
            val width = viewportState.value.width
            if (width >= 840) "expanded" else if (width >= 600) "medium" else "compact"
        }
    }
    // An effect which reads the class re-runs although its component does not recompose.
    LaunchedEffect(windowClass) {
        snapshotFlow { windowClass.value }.drop(1).collect { kilnUiNotifyDep(windowClass) }
    }
    return remember {
        {
            kilnUiTrackDep(windowClass) { windowClass.value }
        }
    }
}
