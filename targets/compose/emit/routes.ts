import type { RouteDefinition } from "@plasma-media/kiln-core/parse";
import { safeIdentifier } from "@plasma-media/kiln-core/ir";
import { kotlinString } from "./strings.ts";

export function emitComposeRoutes(
  routes: RouteDefinition[],
  outputs: Map<string, string>,
  screenFor: (component: RouteDefinition["component"]) => string | undefined,
  contractsPackage = "kiln.generated.contracts",
) {
  const specs = routes.map(route => {
    const search = Object.entries(route.search).map(([key, field]) =>
      `${kotlinString(key)} to SearchField(SearchKind.${field.kind[0].toUpperCase() + field.kind.slice(1)}, ${field.optional})`);
    return [
      `    RouteSpec(${kotlinString(route.path)}, ${route.parent === null ? "null" : kotlinString(route.parent)},`,
      `        listOf(${route.params.map(kotlinString).join(", ")}), mapOf(${search.join(", ")}), ${route.history}),`,
    ].join("\n");
  });
  const constructors = routes.map(route => {
    const fields = Object.entries(route.search);
    const params = route.params.map(name => [kotlinString(name), "param_" + safeIdentifier(name)] as const);
    const search = fields.map(([name]) => [kotlinString(name), "search_" + safeIdentifier(name)] as const);
    const argumentsList = [
      ...params.map(([, name]) => `${name}: String`),
      ...fields.map(([name, field], index) => {
        const type = field.kind[0].toUpperCase() + field.kind.slice(1);
        return `${search[index][1]}: ${type}${field.optional ? "? = null" : ""}`;
      }),
    ];
    const constructor = route.path === "/" ? "root" : "to_" + safeIdentifier(route.path.slice(1));
    return [
      `    fun ${constructor}(${argumentsList.join(", ")}): Destination = Destination(`,
      `        ${kotlinString(route.path)}, mapOf(${params.map(pair => pair.join(" to ")).join(", ")}),`,
      `        buildMap<String, Any> { ${search.map(([key, value], index) => fields[index][1].optional
        ? `if (${value} != null) put(${key}, ${value})` : `put(${key}, ${value})`).join("\n            ")} },`,
      "    )",
    ].join("\n");
  });
  const ktDir = contractsPackage === "kiln.generated.contracts" ? "compose/contracts" : `compose/${contractsPackage.replaceAll(".", "/")}`;
  outputs.set(`${ktDir}/Routes.kt`, [
    `package ${contractsPackage}`, "",
    "import androidx.compose.runtime.Composable",
    "import app.kiln.runtime.Destination",
    "import app.kiln.runtime.KilnNavDisplay",
    "import app.kiln.runtime.KilnRouter",
    "import app.kiln.runtime.RouteEntry",
    "import app.kiln.runtime.RouteSpec",
    "import app.kiln.runtime.SearchField",
    "import app.kiln.runtime.SearchKind", "",
    "val routes: List<RouteSpec> = listOf(", ...specs, ")", "",
    "object Routes {", ...constructors, "}", "",
    "@Composable",
    "fun AppNavigation(router: KilnRouter, content: @Composable (RouteEntry) -> Unit = { RenderRoute(it) }) = KilnNavDisplay(router, content)", "",
    "@Composable private fun RenderRoute(entry: RouteEntry) {",
    "    when (entry.destination.to) {",
    ...routes.flatMap(route => {
      const screen = screenFor(route.component);
      return screen ? [`        ${kotlinString(route.path)} -> ${screen}()`] : [];
    }),
    "    }",
    "}", "",
  ].join("\n"));
}