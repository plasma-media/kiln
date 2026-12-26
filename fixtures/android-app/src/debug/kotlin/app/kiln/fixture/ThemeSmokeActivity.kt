package app.kiln.fixture

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import kiln.generated.kiln34.m_Themes_2e_tsx.Screen_Themes

/** The themed screen of the fixtures, to look at a switch of `data-theme` on a device. */
class ThemeSmokeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { Screen_Themes() }
    }
}
