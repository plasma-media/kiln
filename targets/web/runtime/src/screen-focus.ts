/**
 * The remote on a compiled screen: every `FocusGroup` of the document reports here, and one controller
 * moves the focus with the arrows, gives the initial focus, keeps it inside an open dialog and gives it
 * back. Nothing here animates or takes over what the browser does itself: Tab, the mouse, a button
 * activated by Enter, the caret of a text field, a page without a single group.
 */
import { FocusController } from "./focus.ts";
import type { Direction, FocusGroup, FocusRequest, FocusTarget, Rect } from "./focus.ts";
import { getDomVirtualList } from "./virtual-list.ts";
import type { DomVirtualListHandle } from "./virtual-list.ts";
import { getKilnActiveRouter } from "./ui-hooks.ts";
import { isKilnBackKey } from "./back.ts";
import { revealKilnFocus, revealKilnOutside } from "./scroll-snap.ts";

export interface KilnFocusGroupProps {
  id?: string;
  kind?: string;
  targets?: readonly string[];
  left?: string;
  right?: string;
  up?: string;
  down?: string;
  entry?: string;
  initialFocus?: string;
  listId?: string;
  outerListId?: string;
  outerKey?: string;
}

const directions: Readonly<Partial<Record<string, Direction>>> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
};
/**
 * The border box of a target for a spatial group: the centre where it is drawn, the size without the
 * `scale` of the element itself, so that growing on focus does not change which targets are in its
 * row. Edges to 1/64 px, the unit of Chromium.
 */
function layoutRect(element: HTMLElement): Rect {
  const box = element.getBoundingClientRect();
  const matrix = /^matrix\(([^,]+), 0, 0, ([^,]+),/.exec(element.ownerDocument.defaultView!.getComputedStyle(element).transform);
  const width = box.width / (Math.abs(Number(matrix?.[1])) || 1);
  const height = box.height / (Math.abs(Number(matrix?.[2])) || 1);
  const snap = (value: number) => Math.round(value * 64) / 64;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const left = snap(x - width / 2), top = snap(y - height / 2);
  return [left, top, snap(x + width / 2) - left, snap(y + height / 2) - top];
}

const kinds = new Set(["shelf", "grid", "rail", "modal", "anchor", "spatial"]);
/** Inputs where up and down have no meaning of their own: a remote leaves them that way. */
const lineInputs = new Set(["", "text", "email", "password", "search", "tel", "url"]);
const pressedInputs = new Set(["button", "submit", "reset", "checkbox"]);
const route = "screen";
const page = "page";

class ScreenFocus {
  private readonly document: Document;
  private readonly groups = new Map<HTMLElement, KilnFocusGroupProps>();
  private readonly controller: FocusController;
  private readonly events = new AbortController();
  private readonly observer: MutationObserver;
  /** Groups as the controller holds them, by group id. */
  private readonly registered = new Map<string, { signature: string; element: HTMLElement; props: KilnFocusGroupProps }>();
  private readonly mounted = new Map<string, () => void>();
  private readonly elements = new Map<string, HTMLElement>();
  private readonly dialogs: { element: Element; scope: string }[] = [];
  /** Layers which have had their initial focus, with the groups of that time. */
  private readonly claimed = new Map<string, HTMLElement[]>();
  /** The initial focus which waits for its list to render the target. */
  private asked: { layer: string; id: string } | null = null;
  private layers = 0;
  private queued = false;
  private syncing = false;

  constructor(document: Document) {
    this.document = document;
    this.controller = new FocusController({}, [], route, {
      request: id => {
        const element = this.elements.get(id);
        if (!element) return;
        element.focus({ preventScroll: true });
        // Where it is scrolled to, and how, is declared by the screen's CSS. A focus after a click
        // has not scrolled the Kiln containers yet.
        revealKilnFocus(element);
        revealKilnOutside(element);
        if (document.activeElement === element) this.controller.confirm(id);
      },
      clear: () => {
        const active = document.activeElement as HTMLElement | null;
        if (active && this.targetId(active)) active.blur();
      },
      materialize: request => this.materialize(request),
    });
    const listen = { signal: this.events.signal };
    document.addEventListener("keydown", event => this.key(event, true), listen);
    document.addEventListener("keyup", event => this.key(event, false), listen);
    document.addEventListener("focusin", event => {
      const id = this.targetId(event.target);
      if (id && this.controller.usable(id, true)) this.controller.confirm(id);
    }, listen);
    // The arrows after a click start from where the remote was.
    document.addEventListener("pointerdown", () => this.controller.setModality("pointer"), listen);
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(document.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["id", "disabled", "inert", "hidden"],
    });
  }

  set(element: HTMLElement, props: KilnFocusGroupProps) {
    this.groups.set(element, props);
    this.schedule();
  }

  /** True when the last group has left and the listeners with it. */
  remove(element: HTMLElement): boolean {
    this.groups.delete(element);
    if (this.groups.size) {
      this.schedule();
      return false;
    }
    this.events.abort();
    this.observer.disconnect();
    for (const unmount of this.mounted.values()) unmount();
    return true;
  }

  private schedule() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (!this.events.signal.aborted) this.sync();
    });
  }

  private targetId(target: EventTarget | null): string | null {
    const id = (target as HTMLElement | null)?.id;
    return id && this.elements.get(id) === target ? id : null;
  }

  /** Brings the controller up to date with the document. */
  private sync() {
    if (this.syncing) return;
    this.syncing = true;
    try {
      this.reconcile();
    } finally {
      this.syncing = false;
    }
  }

  private reconcile() {
    const controller = this.controller;
    // Groups of an application which runs `createDomFocus` itself are its own, as are leaving screens.
    const live = [...this.groups].filter(([element, props]) => element.isConnected && !!props.id && !!props.targets
      && !element.closest("[data-kiln-focus-host],[inert]"))
      .sort(([a], [b]) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    const dialogOf = (element: HTMLElement) => element.closest('[aria-modal="true"]');
    const open = new Set(live.map(([element]) => dialogOf(element)).filter(dialog => dialog !== null));
    // Closed dialogs first: their groups go, then the focus returns to what opened them.
    while (this.dialogs.length && !open.has(this.dialogs.at(-1)!.element)) {
      const { scope } = this.dialogs.pop()!;
      for (const [id, group] of this.registered) if (controller.groups[id]?.scope === scope) this.unregister(id, group);
      this.claimed.delete(scope);
      if (this.asked?.layer === scope) this.asked = null;
      controller.back();
    }
    for (const dialog of open) {
      if (this.dialogs.some(item => item.element === dialog)) continue;
      const scope = "dialog-" + ++this.layers;
      this.dialogs.push({ element: dialog, scope });
      controller.open(scope);
    }
    const ids = new Set<string>();
    for (const [element, props] of live) {
      const id = props.id!;
      if (ids.has(id)) continue;
      ids.add(id);
      const dialog = dialogOf(element);
      const scope = this.dialogs.find(item => item.element === dialog)?.scope ?? page;
      const signature = JSON.stringify([scope, props.kind, props.targets, props.left, props.right, props.up, props.down, props.entry]);
      const before = this.registered.get(id);
      this.registered.set(id, { signature, element, props });
      if (before?.signature === signature) continue;
      const edges: FocusGroup["edges"] = {};
      for (const side of ["left", "right", "up", "down"] as const) if (props[side]) edges[side] = props[side];
      // The same group in the same layer is updated in place.
      if (before && controller.groups[id]?.scope !== scope) controller.unregisterGroup(id);
      controller.registerGroup(id, {
        route, scope, edges, entry: props.entry,
        kind: (kinds.has(props.kind ?? "") ? props.kind : "shelf") as FocusGroup["kind"],
        targets: [...props.targets!],
      });
    }
    for (const [id, group] of this.registered) if (!ids.has(id)) this.unregister(id, group);
    this.mountTargets();
    this.claim(live);
  }

  private unregister(id: string, group: { element: HTMLElement }) {
    this.registered.delete(id);
    this.controller.unregisterGroup(id);
  }

  private mountTargets() {
    const controller = this.controller;
    const wanted = new Map<string, { element: HTMLElement; zone: string }>();
    for (const [zone, group] of this.registered) {
      for (const id of group.props.targets!) {
        const element = this.document.getElementById(id);
        if (element && !element.closest("[inert]")) wanted.set(id, { element, zone });
      }
    }
    for (const [id, unmount] of this.mounted) {
      if (wanted.get(id)?.element === this.elements.get(id)) continue;
      this.mounted.delete(id);
      this.elements.delete(id);
      unmount();
    }
    for (const [id, { element, zone }] of wanted) {
      const change: Partial<FocusTarget> = {
        disabled: element.matches(":disabled,[aria-disabled=true]"),
        hidden: !element.getClientRects().length,
      };
      if (controller.groups[zone]?.kind === "spatial") {
        change.rect = layoutRect(element);
      }
      controller.updateTarget(id, change);
      if (!this.mounted.has(id)) {
        this.elements.set(id, element);
        this.mounted.set(id, controller.mount(id));
      }
    }
    const active = this.document.activeElement;
    const focused = this.targetId(active);
    if (focused && controller.usable(focused, true)) controller.confirm(focused);
    else if (controller.focus && this.elements.get(controller.focus) !== active) controller.confirm(null);
    const pending = controller.pending;
    if (pending) controller.placed(pending);
  }

  private claim(live: [HTMLElement, KilnFocusGroupProps][]) {
    const controller = this.controller;
    const layer = controller.scope ?? page;
    const before = this.claimed.get(layer);
    // Every group of that time is gone: this is another screen.
    if (before && before.some(element => this.groups.has(element))) return;
    const active = this.document.activeElement;
    if (active && active !== this.document.body && !this.targetId(active)) return;
    for (const [, props] of live) {
      const id = props.initialFocus;
      if (!id) continue;
      const asked = this.asked?.layer === layer && this.asked.id === id;
      if (asked && controller.pending?.target === id) continue;
      // Once asked for, a focus which went elsewhere instead is not taken back.
      if (!asked) {
        if (!controller.usable(id, true)) {
          // An item which the list has not rendered: the list scrolls to it, as for a move.
          if (controller.usable(id) && live.some(([, group]) => group.listId && group.targets!.includes(id))) {
            this.asked = { layer, id };
            controller.request(id);
          }
          continue;
        }
        controller.request(id);
        if (controller.focus !== id) continue;
      }
      this.claimed.set(layer, live.map(([element]) => element));
      return;
    }
  }

  /** Scrolls the lists of the group to a target which has no element yet. */
  private materialize(request: FocusRequest) {
    const zone = [...this.registered].find(([, group]) => group.props.targets!.includes(request.target));
    if (!zone) return;
    const { listId, outerListId, outerKey } = zone[1].props;
    const view = this.document.defaultView!;
    let frame = 0;
    let attempts = 0;
    const revealed = new Set<DomVirtualListHandle>();
    const reveal = (list: DomVirtualListHandle | undefined, key: string) => {
      if (list?.revealKey(key)) revealed.add(list);
    };
    const step = () => {
      if (this.controller.pending !== request || attempts++ > 40) return;
      const list = listId ? getDomVirtualList(listId) : undefined;
      if (!list && outerListId && outerKey) reveal(getDomVirtualList(outerListId), outerKey);
      reveal(list, request.target);
      this.mountTargets();
      if (this.controller.pending === request) frame = view.requestAnimationFrame(step);
    };
    // Not now: the controller is in the middle of the request.
    frame = view.requestAnimationFrame(step);
    return () => {
      view.cancelAnimationFrame(frame);
      // After the focus has scrolled; a newer move keeps what it has revealed.
      queueMicrotask(() => {
        if (!this.controller.pending) for (const list of revealed) list.settle();
      });
    };
  }

  private key(event: KeyboardEvent, down: boolean) {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("[data-kiln-focus-host]")) return;
    // Without a router the handlers of the screen take Back themselves.
    if (isKilnBackKey(event)) {
      if (down && getKilnActiveRouter()?.back?.()) event.preventDefault();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      // The button activates itself; a held key does not press it again.
      if (event.repeat && this.targetId(target) && !(target as HTMLInputElement).matches("input,textarea")) event.preventDefault();
      return;
    }
    const direction = directions[event.key];
    if (!direction) return;
    if (!down) {
      this.controller.arrowUp(direction);
      return;
    }
    if (target?.closest?.("textarea,select,[contenteditable]:not([contenteditable=false])")) return;
    if (target?.tagName === "INPUT") {
      const type = (target.getAttribute("type") ?? "").toLowerCase();
      if (lineInputs.has(type)) {
        if (direction === "left" || direction === "right" || !this.targetId(target)) return;
      } else if (!pressedInputs.has(type)) return;
    }
    this.sync();
    const usable = [...this.mounted.keys()].some(id => this.controller.usable(id, true));
    if (!usable && !this.controller.pending) return;
    this.controller.arrow(direction, event.repeat);
    event.preventDefault();
  }
}

const screens = new WeakMap<Document, ScreenFocus>();

/** A `FocusGroup` of a compiled screen. `set` takes its props, `dispose` is called when it leaves. */
export function registerKilnFocusGroup(element: HTMLElement) {
  let owner: ScreenFocus | undefined;
  let disposed = false;
  return {
    set(props: KilnFocusGroupProps) {
      if (disposed) return;
      // Not element.ownerDocument: a cloned template still belongs to the inert document here.
      const target = globalThis.document;
      owner = screens.get(target);
      if (!owner) screens.set(target, owner = new ScreenFocus(target));
      owner.set(element, props);
    },
    dispose() {
      disposed = true;
      if (owner?.remove(element)) screens.delete(globalThis.document);
    },
  };
}
