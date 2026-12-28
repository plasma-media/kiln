# Routes

A file under `routeRoot` is a route; the path of the file is the URL. A screen asks for the parameters of the path with `useRouteParams()`, for those after `?` with `useSearch<{ page?: number }>()`, and moves with `useNavigate()`; Back is `useGoBack()` and the system key. History works like the browser's: return restores the entry, and you give the list its saved position through `useRouteContext()`.

Temporary screens (player, search overlay) set `history: false`, so Back skips them. Example and all fields: [routes reference](reference/routes.md). The host creates the router: `rememberKilnRouter` with `AppNavigation` on Android, `createRouter()` with `RouteOutlet` on web.
