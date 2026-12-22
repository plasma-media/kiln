import type { RouteEntry, RouteSpec, createBrowserRouter } from "@plasma-media/kiln-runtime-web";
export const routes: readonly (RouteSpec & { component: { file: string; name: string } })[];
export type RouteDestination =
  | { to: "/"; replace?: boolean; params?: never; search?: never }
  | { to: "/player"; replace?: boolean; params?: never; search?: never }
  | { to: "/search"; replace?: boolean; params?: never; search?: { "q"?: string } }
  | { to: "/settings"; replace?: boolean; params?: never; search?: never }
  | { to: "/title/$id"; replace?: boolean; params: { "id": string }; search?: { "from"?: string; "page"?: number; "preview"?: boolean } }
;
export type Router = Omit<ReturnType<typeof createBrowserRouter>, 'navigate' | 'href' | 'useBackHandler'> & {
  navigate(destination: RouteDestination): void;
  href(destination: RouteDestination): string;
  entry(): RouteEntry;
  useBackHandler(handler: () => boolean, depth?: number): void;
};
export function href(destination: RouteDestination): string;
export function createRouter(browser?: Window, options?: Parameters<typeof createBrowserRouter>[2]): Router;
