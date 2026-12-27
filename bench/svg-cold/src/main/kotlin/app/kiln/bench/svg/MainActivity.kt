package app.kiln.bench.svg

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.kiln.runtime.KilnSvg

private val Ink = Color(0xFFF2F2F7)
private val Muted = Color(0xFF8E8E99)
private val Accent = Color(0xFFFFB224)
private val Labels = listOf("Home", "Search", "Films", "Favourites", "History", "Liked", "Live", "Settings")

/** `--es anim color|scale` keeps the icons changing for the frame measurements. */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val anim = intent.getStringExtra("anim")
        setContent { Screen(anim) }
    }
}

@Composable
private fun Screen(anim: String?) {
    val phase: State<Float> = if (anim == null) {
        remember { mutableFloatStateOf(0f) }
    } else {
        rememberInfiniteTransition(label = "bench").animateFloat(
            0f, 1f, infiniteRepeatable(tween(600, easing = LinearEasing), RepeatMode.Reverse), label = "phase",
        )
    }
    val color: () -> Color = { if (anim == "color") lerp(Muted, Accent, phase.value) else Muted }
    val scale = if (anim == "scale") {
        Modifier.graphicsLayer { val s = 1f + phase.value; scaleX = s; scaleY = s }
    } else {
        Modifier
    }
    Row(Modifier.fillMaxSize().background(Color(0xFF101014)).padding(32.dp), Arrangement.spacedBy(32.dp)) {
        Column(Modifier.width(200.dp), Arrangement.spacedBy(8.dp)) {
            Labels.forEachIndexed { index, label ->
                Row(
                    Modifier.width(200.dp).background(Color(0xFF1C1C22), RoundedCornerShape(10.dp)).padding(12.dp),
                    Arrangement.spacedBy(12.dp),
                    Alignment.CenterVertically,
                ) {
                    // The box keeps the layout identical when a variant has no icon.
                    Box(Modifier.size(24.dp)) {
                        if (index < BuildConfig.ICONS.coerceAtMost(Icons.size)) {
                            KilnSvg(Icons[index], Modifier.size(24.dp).then(scale), color)
                        }
                    }
                    BasicText(label, style = TextStyle(color = Ink, fontSize = 16.sp))
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(24.dp)) {
            Box(Modifier.size(180.dp, 48.dp)) {
                if (BuildConfig.ICONS > 1) KilnSvg(Logo, Modifier.size(180.dp, 48.dp).then(scale), color)
            }
            repeat(2) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    repeat(3) { column ->
                        Box(
                            Modifier.size(190.dp, 120.dp).background(Color(0xFF26262E), RoundedCornerShape(14.dp)).padding(12.dp),
                            Alignment.BottomStart,
                        ) {
                            BasicText("Title ${row * 3 + column + 1}", style = TextStyle(color = Ink, fontSize = 14.sp))
                        }
                    }
                }
            }
        }
    }
}
