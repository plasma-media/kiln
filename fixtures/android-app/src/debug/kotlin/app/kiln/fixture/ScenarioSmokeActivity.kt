package app.kiln.fixture

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import app.kiln.runtime.KilnNavDisplay
import app.kiln.runtime.LocalKilnQueryClient
import app.kiln.runtime.rememberKilnRouter
import app.kiln.runtime.rememberQueryClient
import kiln.generated.m_screens.m_Catalog_2e_tsx.Screen_Catalog
import kiln.generated.m_screens.m_Details_2e_tsx.Screen_Details
import kiln.generated.scenario.Routes as ScenarioRoutes
import kiln.generated.scenario.routes as scenarioRoutes
import kiln.generated.scenario.setLocale as setScenarioLocale

class ScenarioSmokeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val base = intent.getStringExtra("base") ?: "http://10.0.2.2:18088"
        intent.getStringExtra("locale")?.let(::setScenarioLocale)
        setContent {
            val client = rememberQueryClient()
            val router = rememberKilnRouter(scenarioRoutes, ScenarioRoutes.root(), onExit = { finish(); true })
            CompositionLocalProvider(LocalKilnQueryClient provides client) {
                KilnNavDisplay(router) { entry ->
                    when (entry.destination.to) {
                        "/" -> Screen_Catalog(apiBase = base)
                        "/details/\$id" -> Screen_Details()
                    }
                }
            }
        }
    }
}
