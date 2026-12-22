package kiln.generated.contracts

import androidx.compose.runtime.Composable
import app.kiln.runtime.Destination
import app.kiln.runtime.KilnNavDisplay
import app.kiln.runtime.KilnRouter
import app.kiln.runtime.RouteEntry
import app.kiln.runtime.RouteSpec
import app.kiln.runtime.SearchField
import app.kiln.runtime.SearchKind

val routes: List<RouteSpec> = listOf(
    RouteSpec("/", null,
        listOf(), mapOf(), true),
    RouteSpec("/player", "/",
        listOf(), mapOf(), false),
    RouteSpec("/search", "/",
        listOf(), mapOf("q" to SearchField(SearchKind.String, true)), true),
    RouteSpec("/settings", "/",
        listOf(), mapOf(), true),
    RouteSpec("/title/\$id", "/",
        listOf("id"), mapOf("from" to SearchField(SearchKind.String, true), "page" to SearchField(SearchKind.Number, true), "preview" to SearchField(SearchKind.Boolean, true)), true),
)

object Routes {
    fun root(): Destination = Destination(
        "/", mapOf(),
        buildMap<String, Any> {  },
    )
    fun to_player(): Destination = Destination(
        "/player", mapOf(),
        buildMap<String, Any> {  },
    )
    fun to_search(search_q: String? = null): Destination = Destination(
        "/search", mapOf(),
        buildMap<String, Any> { if (search_q != null) put("q", search_q) },
    )
    fun to_settings(): Destination = Destination(
        "/settings", mapOf(),
        buildMap<String, Any> {  },
    )
    fun to_title_2f__24_id(param_id: String, search_from: String? = null, search_page: Number? = null, search_preview: Boolean? = null): Destination = Destination(
        "/title/\$id", mapOf("id" to param_id),
        buildMap<String, Any> { if (search_from != null) put("from", search_from)
            if (search_page != null) put("page", search_page)
            if (search_preview != null) put("preview", search_preview) },
    )
}

@Composable
fun AppNavigation(router: KilnRouter, content: @Composable (RouteEntry) -> Unit = { RenderRoute(it) }) = KilnNavDisplay(router, content)

@Composable private fun RenderRoute(entry: RouteEntry) {
    when (entry.destination.to) {
        "/" -> kiln.generated.m_domain.m_Screens_2e_tsx.Screen_Home()
        "/player" -> kiln.generated.m_domain.m_Screens_2e_tsx.Screen_Player()
        "/search" -> kiln.generated.m_domain.m_Screens_2e_tsx.Screen_Search()
        "/settings" -> kiln.generated.m_domain.m_Screens_2e_tsx.Screen_Settings()
        "/title/\$id" -> kiln.generated.m_domain.m_Screens_2e_tsx.Screen_Details()
    }
}
