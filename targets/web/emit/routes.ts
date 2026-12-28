import type { RouteDefinition } from "@plasma-media/kiln-core/parse";
import { serialize } from "@plasma-media/kiln-core/ir";
import { domPage } from "./ui.ts";

export function emitDomRoutes(routes: RouteDefinition[], outputs: Map<string, string>) {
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
  outputs.set("dom/ui-page.mjs", domPage);
  outputs.set("route-components.tsx", `import { Show, onCleanup } from "solid-js";
import { setKilnActiveRouter } from "@plasma-media/kiln-runtime-web";
import { screens } from "./index.tsx";
import { KilnPage } from "./dom/ui-page.mjs";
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
    return Screen ? <KilnPage value={entry}><Screen /></KilnPage> : null;
  }}</Show>;
}
`);
}