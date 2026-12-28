package app.kiln.runtime

import android.os.Looper
import java.time.Duration
import org.junit.rules.ExternalResource
import org.robolectric.Shadows.shadowOf

/**
 * Runs what the closed composition of a test left on the main looper: a frame still pending there
 * stalls later tests of the same process (`FocusPaintTest`; KILN-22, KILN-52, KILN-74). It has to be
 * outside the Compose rule: `order = 0`, and `order = 1` for the Compose one.
 */
class DrainMainLooper : ExternalResource() {
    override fun after() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
}
