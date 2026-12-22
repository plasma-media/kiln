package app.kiln.bench.flex

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import kiln.generated.m_screens.m_Settings_2e_tsx.Screen_Settings

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { Screen_Settings() }
    }
}
