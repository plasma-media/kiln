package app.kiln.fixture

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import app.kiln.runtime.KILN_RUNTIME_VERSION
import kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = "Kiln $KILN_RUNTIME_VERSION"
        setContent { MaterialTheme { Screen_Home(label = "Kiln") } }
    }
}
