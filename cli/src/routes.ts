import type { FrontendResult } from "@plasma-media/kiln-core/parse";
import { serialize } from "@plasma-media/kiln-core/ir";
import { kotlinIdentifier, kotlinString } from "./translations.ts";

type Routes = NonNullable<FrontendResult["routes"]>;

export function emitRoutes(
  routes: Routes, target: "compose" | "dom", outputs: Map<string, string>,
  screenFor: (component: Routes[number]["component"]) => string | undefined,
  contractsPackage = "kiln.generated.contracts",
) {
  outputs.set("routes.json", serialize(routes));
  if (target === "dom") {
    outputs.set("routes.mjs", `import { createSignal, onCleanup } from "solid-js";
import { createBrowserRouter, routeHref } from "@plasma-media/kiln-runtime-web";

export const routes = JSON.parse(${JSON.stringify(serialize(routes))});

export function href(destination) {
  return routeHref(routes, destination);
}

export function createRouter(browser = window, options) {
  const router = createBrowserRouter(routes, browser, options);
  const [entry, setEntry] = createSignal(router.current);
  const unsubscribe = router.subscribe(value => setEntry(value));
  const dispose = router.dispose;
  const register = router.useBackHandler;
  return Object.assign(router, {
    entry,
    useBackHandler(handle, depth) {
      onCleanup(register(handle, depth));
    },
    dispose() {
      unsubscribe();
      dispose();
    }
  });
}
`);
    const destinations = routes.map(route => {
      const fields = Object.entries(route.search);
      const property = (key: string) => JSON.stringify(key);
      return `  | { to: ${property(route.path)}; replace?: boolean; ` +
        (route.params.length ? `params: { ${route.params.map(name => `${property(name)}: string`).join("; ")} }; ` : "params?: never; ") +
        (fields.length ? `search${fields.every(([, field]) => field.optional) ? "?" : ""}: { ${fields.map(([name, field]) =>
          `${property(name)}${field.optional ? "?" : ""}: ${field.kind}`).join("; ")} }` : "search?: never") + " }";
    });
    outputs.set("routes.d.mts", [
      'import type { RouteEntry, RouteSpec, createBrowserRouter } from "@plasma-media/kiln-runtime-web";',
      "export const routes: readonly (RouteSpec & { component: { file: string; name: string } })[];",
      "export type RouteDestination =",
      ...destinations, ";",
      "export type Router = Omit<ReturnType<typeof createBrowserRouter>, 'navigate' | 'href' | 'useBackHandler'> & {",
      "  navigate(destination: RouteDestination): void;",
      "  href(destination: RouteDestination): string;",
      "  entry(): RouteEntry;",
      "  useBackHandler(handler: () => boolean, depth?: number): void;",
      "};",
      "export function href(destination: RouteDestination): string;",
      "export function createRouter(browser?: Window, options?: Parameters<typeof createBrowserRouter>[2]): Router;", "",
    ].join("\n"));
    outputs.set("route-components.tsx", `import { Show, onCleanup } from "solid-js";
import { setKilnActiveRouter } from "@plasma-media/kiln-runtime-web";
import { screens } from "./index.tsx";
import { href, routes, type RouteDestination, type Router } from "./routes.mjs";
import type { JSX } from "@solidjs/web";

export function RouteLink(props: { destination: RouteDestination; router: Router; children?: JSX.Element }) {
  return <a href={href(props.destination)} onClick={event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    props.router.navigate(props.destination);
  }}>{props.children}</a>;
}

export function RouteOutlet(props: { router: Router }) {
  setKilnActiveRouter(props.router);
  onCleanup(() => setKilnActiveRouter(undefined));
  return <Show when={props.router.entry()} keyed>{entry => {
    const route = routes.find(candidate => candidate.path === entry.destination.to);
    if (!route) return null;
    const Screen = (screens as Record<string, () => JSX.Element>)[route.component.file + "#" + route.component.name];
    return Screen ? <Screen /> : null;
  }}</Show>;
}
`);
    return;
  }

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
    const params = route.params.map(name => [kotlinString(name), "param_" + kotlinIdentifier(name)] as const);
    const search = fields.map(([name]) => [kotlinString(name), "search_" + kotlinIdentifier(name)] as const);
    const argumentsList = [
      ...params.map(([, name]) => `${name}: String`),
      ...fields.map(([, field], index) => {
        const type = field.kind[0].toUpperCase() + field.kind.slice(1);
        return `${search[index][1]}: ${type}${field.optional ? "? = null" : ""}`;
      }),
    ];
    const constructor = route.path === "/" ? "root" : "to_" + kotlinIdentifier(route.path.slice(1));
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
