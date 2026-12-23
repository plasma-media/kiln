import type { FocusController } from "./focus.ts";
import { kilnInstantly } from "./scroll-snap.ts";
import { clearDomNestedFocus, getDomNestedFocus, restoreDomVirtualRowBack } from "./virtual-list.ts";

export type SearchValue = string | number | boolean;
export interface RouteSpec {
  path: string;
  parent: string | null;
  params: readonly string[];
  search: Readonly<Record<string, { kind: "string" | "number" | "boolean"; optional: boolean }>>;
  history: boolean;
}

export interface Destination {
  to: string;
  params?: Readonly<Record<string, string>>;
  search?: Readonly<Record<string, SearchValue>>;
  replace?: boolean;
}

export interface PageContext {
  scrollAnchor?: string;
  focusKey?: string;
  input?: Readonly<Record<string, string>>;
}

export interface RouteEntry {
  readonly id: string;
  readonly destination: Destination;
  readonly context: PageContext;
}

type Handler = () => boolean;
type Layer = { onBack?: Handler; close: () => void };
type Marker = { owner: string; index: number; id: string };

const DECIMAL_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function validField(value: unknown, kind: string): value is SearchValue {
  return typeof value === kind && (typeof value !== "number" || Number.isFinite(value));
}

function encodeSegment(value: string) {
  if (!value || value === "." || value === "..") throw new RangeError("Invalid path parameter");
  return encodeURIComponent(value);
}

export function routeHref(routes: readonly RouteSpec[], destination: Destination): string {
  const route = routes.find(spec => spec.path === destination.to);
  if (!route) throw new RangeError("Unknown route");
  const params = destination.params ?? {};
  const search = destination.search ?? {};
  if (Object.keys(params).length !== route.params.length ||
      route.params.some(key => !Object.hasOwn(params, key) || typeof params[key] !== "string") ||
      Object.keys(search).some(key => !Object.hasOwn(route.search, key))) throw new RangeError("Invalid route fields");
  const url = route.path.split("/").map(segment => segment.startsWith("$") ? encodeSegment(params[segment.slice(1)]) : segment).join("/");
  const query = new URLSearchParams();
  for (const [key, field] of Object.entries(route.search)) {
    const value = Object.hasOwn(search, key) ? search[key] : undefined;
    if (value === undefined && field.optional) continue;
    if (!validField(value, field.kind)) throw new RangeError("Invalid search field");
    query.set(key, String(value));
  }
  return query.size ? url + "?" + query.toString() : url;
}

export function matchRoute(routes: readonly RouteSpec[], url: URL): Destination | undefined {
  const path = url.pathname.split("/");
  let parts: string[];
  try {
    parts = path.map(decodeURIComponent);
  } catch {
    return;
  }
  // Static segments win at the first position where two matching patterns differ.
  const ordered = [...routes].sort((a, b) => {
    const left = a.path.split("/");
    const right = b.path.split("/");
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const delta = Number(left[i].startsWith("$")) - Number(right[i].startsWith("$"));
      if (delta) return delta;
    }
    return left.length - right.length;
  });
  for (const route of ordered) {
    const pattern = route.path.split("/");
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = Object.create(null);
    if (!pattern.every((chunk, index) => {
      if (!chunk.startsWith("$")) return chunk === parts[index];
      const value = parts[index];
      if (!value || value === "." || value === "..") return false;
      params[chunk.slice(1)] = value;
      return true;
    })) continue;
    const search: Record<string, SearchValue> = Object.create(null);
    for (const [key, field] of Object.entries(route.search)) {
      const values = url.searchParams.getAll(key);
      if (!values.length && field.optional) continue;
      const raw = values[0];
      if (values.length !== 1) return;
      const trimmed = raw.trim();
      const value = field.kind === "number" ? (DECIMAL_NUMBER.test(trimmed) ? Number(trimmed) : NaN)
        : field.kind === "boolean" ? raw === "true" ? true : raw === "false" ? false : undefined : raw;
      if (!validField(value, field.kind)) return;
      search[key] = value;
    }
    return { to: route.path, params, search };
  }
}

export function restoreRouteFocus(
  focus: Pick<FocusController, "switchRoute">,
  entry: RouteEntry,
  restoreScroll: (anchor: string) => void,
  initialFocus?: string,
) {
  const nested = getDomNestedFocus(entry.id);
  if (nested) {
    void restoreDomVirtualRowBack(nested.outerListId, nested.rowKey, nested.innerListId, nested.itemKey);
  }
  // What Back gives back does not move: these scrolls are instant.
  kilnInstantly(() => {
    if (entry.context.scrollAnchor !== undefined) restoreScroll(entry.context.scrollAnchor);
    focus.switchRoute(entry.id, entry.context.focusKey ?? initialFocus);
  });
}

interface RouterOptions {
  systemBack?: Handler;
  onExit?: Handler;
}

export function createBrowserRouter(routes: readonly RouteSpec[], browser: Window, options: RouterOptions = {}) {
  const { history } = browser;
  // Session-local markers distinguish a direct load or reload from a traversal in this router.
  const owner = Array.from(browser.crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16)).join("-");
  let sequence = 0;
  const marker = (index: number): Marker => ({ owner, index, id: `route-${++sequence}` });
  const listeners = new Set<(entry: RouteEntry) => void>();
  const entries = new Map<number, RouteEntry>();
  const layers: Layer[] = [];
  const screens: { id: string; depth: number; handle: Handler }[] = [];
  const initial = matchRoute(routes, new URL(browser.location.href));
  if (!initial) throw new RangeError("URL does not match a Kiln route");
  let active = marker(0);
  let current: RouteEntry = { id: active.id, destination: initial, context: {} };
  let traversal: { kind: "review" | "move" | "return"; index: number } | undefined;
  let upper = 0;
  const isTransient = (entry: RouteEntry) => routes.find(route => route.path === entry.destination.to)?.history === false;
  history.replaceState({ kiln: active }, "", browser.location.href);
  entries.set(active.index, current);

  function publish(next: Marker, entry: RouteEntry) {
    const returning = next.index < active.index;
    closeLayers();
    screens.length = 0;
    active = next;
    current = entry;
    listeners.forEach(listener => listener(entry));
    if (returning) {
      const nested = getDomNestedFocus(entry.id);
      if (nested) {
        queueMicrotask(() => {
          if (current.id !== entry.id) return;
          void restoreDomVirtualRowBack(nested.outerListId, nested.rowKey, nested.innerListId, nested.itemKey);
        });
      }
    }
  }

  function closeLayers() {
    while (layers.length) layers.pop()!.close();
  }

  function handleBack() {
    if (options.systemBack?.()) return true;
    const top = layers.at(-1);
    if (top) {
      if (!top.onBack?.()) {
        layers.pop();
        top.close();
      }
      return true;
    }
    return [...screens].sort((a, b) => b.depth - a.depth).some(screen => screen.id === current.id && screen.handle());
  }

  function go(index: number, kind: NonNullable<typeof traversal>["kind"] = "move", from = active.index) {
    traversal = { kind, index };
    history.go(index - from);
  }

  function onPop(event: PopStateEvent) {
    const next: Marker | undefined = event.state?.kiln;
    if (next?.owner !== owner) {
      // A reload starts a clean routing session. Older entries still resolve from their URL.
      const destination = matchRoute(routes, new URL(browser.location.href));
      if (!destination) return;
      const fresh = marker(0);
      history.replaceState({ kiln: fresh }, "", browser.location.href);
      traversal = undefined;
      upper = 0;
      entries.clear();
      const entry = { id: fresh.id, destination, context: {} };
      entries.set(fresh.index, entry);
      publish(fresh, entry);
      return;
    }
    const action = traversal;
    traversal = undefined;
    if (action?.kind === "return") return;
    if (action?.kind === "review") {
      if (!handleBack()) go(action.index);
      return;
    }
    const entry = entries.get(next.index);
    if (!entry || entry.id !== next.id) return;
    if (next.index < active.index && !action) {
      // Run handlers while both the page and the URL still belong to the current entry.
      traversal = { kind: "review", index: next.index };
      history.go(active.index - next.index);
      return;
    }
    if (isTransient(entry)) {
      const step = next.index < active.index ? -1 : 1;
      const target = next.index + step;
      if (target >= 0 && target <= upper) go(target, "move", next.index);
      else go(active.index, "return", next.index);
      return;
    }
    publish(next, entry);
  }
  browser.addEventListener("popstate", onPop);

  return {
    get current() { return current; },
    href(destination: Destination) { return routeHref(routes, destination); },
    subscribe(listener: (entry: RouteEntry) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    saveContext(context: PageContext) {
      current = { ...current, context: { ...context, input: context.input && { ...context.input } } };
      entries.set(active.index, current);
    },
    navigate(destination: Destination) {
      const url = routeHref(routes, destination);
      const resolved = matchRoute(routes, new URL(url, browser.location.href));
      if (resolved?.to !== destination.to) throw new RangeError("Ambiguous route URL");
      if (traversal) throw new Error("Browser history traversal in progress");
      const replace = destination.replace || isTransient(current);
      const next = marker(active.index + (replace ? 0 : 1));
      const entry: RouteEntry = { id: next.id, destination: resolved, context: {} };
      if (replace) {
        history.replaceState({ kiln: next }, "", url);
      } else {
        history.pushState({ kiln: next }, "", url);
        for (const [index, stale] of entries.entries()) {
          if (index >= next.index) {
            clearDomNestedFocus(stale.id);
            entries.delete(index);
          }
        }
        upper = next.index;
      }
      entries.set(next.index, entry);
      publish(next, entry);
    },
    useBackHandler(handle: Handler, depth = 0) {
      const screen = { id: current.id, depth, handle };
      screens.push(screen);
      return () => {
        const index = screens.indexOf(screen);
        if (index !== -1) screens.splice(index, 1);
      };
    },
    openLayer(close: () => void, onBack?: Handler) {
      const layer = { close, onBack };
      layers.push(layer);
      return () => {
        const index = layers.indexOf(layer);
        if (index !== -1) {
          layers.splice(index, 1);
          close();
        }
      };
    },
    back() {
      if (traversal || handleBack()) return true;
      for (let target = active.index - 1; target >= 0; target--) {
        const entry = entries.get(target);
        if (entry && !isTransient(entry)) {
          go(target);
          return true;
        }
      }
      return options.onExit?.() ?? false;
    },
    dispose() {
      closeLayers();
      screens.length = 0;
      listeners.clear();
      for (const entry of entries.values()) clearDomNestedFocus(entry.id);
      browser.removeEventListener("popstate", onPop);
    },
  };
}
