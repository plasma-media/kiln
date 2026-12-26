import { kilnHoldMenu, kilnHoldMs } from "./context-menu.ts";
import { FocusController } from "./focus.ts";
import type { Direction, FocusGroup, FocusHost, FocusTarget } from "./focus.ts";

export interface DomFocusOptions extends Pick<FocusHost, "materialize" | "changed" | "activate"> {
  back?: () => boolean;
  ownsKey?: (event: KeyboardEvent) => boolean;
  longOk?: (id: string) => boolean;
  /** Targets with a hold action besides the buttons with `onContextMenu`; it arrives as `activate(id, true)`. */
  holds?: (id: string) => boolean;
}

const directions: Readonly<Partial<Record<string, Direction>>> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
};

export function createDomFocus(
  root: HTMLElement,
  groups: Readonly<Record<string, FocusGroup>>,
  targets: readonly FocusTarget[],
  route: string,
  options: DomFocusOptions = {},
) {
  const document = root.ownerDocument;
  const elements = new Map<string, HTMLElement>();
  const ids = new Map<HTMLElement, string>();
  // The screen's own remote stands down inside: this application drives the focus itself.
  root.setAttribute("data-kiln-focus-host", "");
  const events = new AbortController();
  const listeners = { signal: events.signal };
  let pointer: { id: number; x: number; y: number; source: "pointer" | "touch" } | null = null;
  let previousMouse: readonly [number, number] | null = null;
  function sync() {
    const focus = controller.focus;
    const entry = focus && controller.usable(focus, true) ? focus :
      [...elements.keys()].find(id => controller.usable(id, true));
    for (const [id, element] of elements) {
      const leaving = controller.isLeaving(id);
      element.tabIndex = id === entry ? 0 : -1;
      element.toggleAttribute("data-kiln-focus-visible", id === focus && controller.focusVisible);
      element.toggleAttribute("data-kiln-hover", id === controller.hover);
      element.toggleAttribute("data-kiln-active", id === controller.active);
      // A screen leaving by `<Show>` is inert: its mark is not the controller's to remove.
      element.toggleAttribute("data-kiln-leaving", leaving || !!element.closest("[inert]"));
      element.style.pointerEvents = leaving ? "none" : "";
    }
    options.changed?.();
  }
  const controller = new FocusController(groups, targets, route, {
    request(id) {
      const element = elements.get(id);
      if (!element) return;
      element.focus({ preventScroll: true });
      if (document.activeElement === element && controller.focus !== id) controller.confirm(id);
    },
    clear() {
      (document.activeElement as HTMLElement | null)?.blur();
    },
    activate(id, long) {
      const element = elements.get(id);
      if (!(long && element && kilnHoldMenu(element))) options.activate?.(id, long);
    },
    holds: id => !!elements.get(id)?.hasAttribute("data-kiln-context-menu") || !!options.holds?.(id),
    materialize: options.materialize,
    changed: sync,
  });

  // The hold time of the press in progress.
  let held: { timer: ReturnType<typeof setTimeout>; started: number } | null = null;
  function release() {
    if (held) clearTimeout(held.timer);
    held = null;
  }
  function measure() {
    release();
    held = { started: performance.now(), timer: setTimeout(() => controller.hold(), kilnHoldMs) };
  }
  /** A repeat or a release after the hold time, where the timer had no chance to run. */
  function overdue() {
    if (held && performance.now() - held.started >= kilnHoldMs) controller.hold();
  }

  function idFor(target: EventTarget | null): string | null {
    let element = target as HTMLElement | null;
    while (element && element !== root) {
      const id = ids.get(element);
      if (id) return id;
      element = element.parentElement;
    }
    return null;
  }

  function nativeEditor(target: EventTarget | null) {
    return !!(target as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable=true]");
  }

  root.addEventListener("focusin", event => {
    const id = idFor(event.target);
    if (id && !controller.usable(id, true)) {
      const restore = controller.focus;
      if (restore && controller.usable(restore, true)) controller.request(restore);
      else (event.target as HTMLElement).blur();
    } else if (id && document.activeElement === event.target) controller.confirm(id);
  }, listeners);
  root.addEventListener("focusout", event => {
    if (!idFor(event.relatedTarget)) controller.confirm(null);
  }, listeners);

  function key(event: KeyboardEvent, down: boolean) {
    if (event.defaultPrevented || event.isComposing || options.ownsKey?.(event)) return;
    if (event.key === "Tab" && down) controller.setModality("dpad");
    const direction = directions[event.key];
    if (direction && !nativeEditor(event.target)) {
      if (down) controller.arrow(direction, event.repeat);
      else controller.arrowUp(direction);
      event.preventDefault();
    } else if ((event.key === "Enter" || event.key === " ") && !nativeEditor(event.target)) {
      if (down) {
        if (event.repeat) overdue();
        controller.okDown(event.repeat, !!controller.focus && options.longOk?.(controller.focus));
        if (!event.repeat) measure();
      } else {
        overdue();
        release();
        controller.okUp();
      }
      event.preventDefault();
    } else if (event.key === "Escape" && down) {
      // Whoever takes Back, it ends a hold.
      controller.dropHold();
      if (options.back?.() ?? controller.back()) event.preventDefault();
    }
  }
  root.addEventListener("keydown", event => key(event, true), listeners);
  root.addEventListener("keyup", event => key(event, false), listeners);
  root.addEventListener("pointermove", event => {
    if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) {
      cancel();
    }
    if (event.pointerType !== "mouse") return;
    const next = [event.clientX, event.clientY] as const;
    if (!previousMouse || next[0] !== previousMouse[0] || next[1] !== previousMouse[1]) {
      previousMouse = next;
      controller.pointerMove(idFor(event.target));
    }
  }, listeners);
  root.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const source = event.pointerType === "touch" ? "touch" : "pointer";
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, source };
    controller.press(idFor(event.target), source);
    if (source === "touch") measure();
    if (!nativeEditor(event.target) && source === "pointer") event.preventDefault();
  }, listeners);
  // Prevent native mouse focus after a touch activation while preserving touch scrolling.
  root.addEventListener("mousedown", event => {
    if (idFor(event.target) && !nativeEditor(event.target)) event.preventDefault();
  }, listeners);
  root.addEventListener("pointerup", event => {
    if (pointer?.id !== event.pointerId) return;
    const { source } = pointer;
    pointer = null;
    release();
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    controller.release(idFor(hit), source);
  }, listeners);
  root.addEventListener("click", event => {
    const id = idFor(event.target);
    if (!id || nativeEditor(event.target)) return;
    event.preventDefault();
    if (event.detail === 0 && controller.usable(id, true)) options.activate?.(id, false);
  }, listeners);
  // Chrome on Android sends it for the long touch: the same hold, not a second one.
  root.addEventListener("contextmenu", event => {
    if (pointer?.source !== "touch" || !controller.active) return;
    event.preventDefault();
    event.stopPropagation();
    controller.hold();
  }, { ...listeners, capture: true });
  function cancel() {
    release();
    pointer = null;
    controller.cancelPress();
    sync();
  }
  root.addEventListener("pointercancel", cancel, listeners);
  root.addEventListener("lostpointercapture", event => {
    if (pointer?.id === event.pointerId) cancel();
  }, listeners);
  document.defaultView?.addEventListener("blur", () => {
    controller.resetInput();
    cancel();
  }, listeners);

  return {
    controller,
    register(id: string, element: HTMLElement) {
      const unmount = controller.mount(id);
      elements.set(id, element);
      ids.set(element, id);
      element.setAttribute("data-kiln-focus-target", "");
      sync();
      return () => {
        ids.delete(element);
        elements.delete(id);
        unmount();
        for (const name of ["focus-target", "focus-visible", "hover", "active", "leaving"]) element.removeAttribute("data-kiln-" + name);
        element.style.pointerEvents = "";
        element.removeAttribute("tabindex");
        sync();
      };
    },
    dispose() {
      root.removeAttribute("data-kiln-focus-host");
      events.abort();
      cancel();
    },
  };
}
