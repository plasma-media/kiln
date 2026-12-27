/**
 * `<button onContextMenu>`: one handler for OK/Enter held, a long touch, the right mouse button, the menu
 * key and Shift+F10. It is called once, when the hold time passes and not at the release, and that press
 * gives no click — neither on this button nor on whatever the handler put in front of the user.
 * Inside `createDomFocus` the presses belong to its controller, which calls `kilnHoldMenu`.
 */
import { isKilnBackKey } from "./back.ts";

export const kilnHoldMs = 500;
const moveLimit = 8;
const menus = new WeakMap<Element, { call: () => void; cancel: () => void }>();

const activationKey = (key: string) => key === "Enter" || key === " ";
const menuKey = (event: KeyboardEvent) => event.key === "ContextMenu" || event.key === "F10" && event.shiftKey;
const cancels = (event: KeyboardEvent) =>
  event.key.startsWith("Arrow") || event.key === "Tab" || isKilnBackKey(event) || event.key === "Escape";

function stop(event: Event) {
  event.preventDefault();
  event.stopImmediatePropagation();
}

/**
 * The rest of a press which opened the menu: the repeats and the release of its key, the click of a
 * lifted finger. The focus or the finger may be over a button of the opened layer by then.
 */
function swallow(view: Window, key: string | null) {
  const events = new AbortController();
  const capture = { capture: true, signal: events.signal };
  if (key === null) {
    view.addEventListener("click", event => { if ((event as MouseEvent).detail > 0) stop(event); }, capture);
    view.addEventListener("contextmenu", stop, capture);
    view.addEventListener("touchend", event => { event.preventDefault(); }, { ...capture, passive: false });
    view.addEventListener("pointerdown", () => events.abort(), capture);
    view.addEventListener("keydown", () => events.abort(), capture);
    return;
  }
  view.addEventListener("keydown", event => {
    if (event.key === key && event.repeat) stop(event);
    else if (event.key === key) events.abort();
  }, capture);
  view.addEventListener("keyup", event => {
    if (event.key !== key) return;
    stop(event);
    // The browser may still send `contextmenu` for this release of the menu key.
    view.setTimeout(() => events.abort(), 0);
  }, capture);
  view.addEventListener("contextmenu", stop, capture);
  view.addEventListener("blur", event => { if (event.target === view) events.abort(); }, capture);
}

interface Press {
  key: string | null;
  x: number;
  y: number;
  started: number;
  done: boolean;
  timer: ReturnType<typeof setTimeout>;
}

/** The menu of a button, called for a press which a focus controller measured. */
export function kilnHoldMenu(element: Element): boolean {
  const menu = menus.get(element);
  menu?.call();
  return !!menu;
}

export function kilnCancelMenuKeyPress(element: Element | null) {
  if (element) menus.get(element)?.cancel();
}

export function installKilnContextMenu(element: HTMLElement, handler: () => (() => void) | undefined): () => void {
  const view = element.ownerDocument.defaultView ?? globalThis.window;
  const events = new AbortController();
  const listen = { signal: events.signal };
  let press: Press | null = null;

  const blocked = () => !handler() || !element.isConnected || (element as HTMLButtonElement).disabled
    || element.closest("[inert],[data-kiln-leaving]") !== null;
  const hosted = () => element.closest("[data-kiln-focus-host]") !== null;
  const call = () => {
    if (!blocked()) handler()!();
  };
  menus.set(element, { call, cancel: () => { if (press?.key != null) cancel(); } });
  element.setAttribute("data-kiln-context-menu", "");
  // A long touch on such a button is its own action, not a selection of its text.
  element.style.userSelect = "none";
  element.style.setProperty("-webkit-user-select", "none");
  element.style.setProperty("-webkit-touch-callout", "none");

  function cancel() {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
    element.removeAttribute("data-kiln-active");
  }
  /** The end of the hold time, or an event of the browser which says the same. */
  function fire(key: string | null) {
    if (blocked()) return cancel();
    if (press) {
      clearTimeout(press.timer);
      press.done = true;
    }
    swallow(view, key);
    call();
  }
  function start(key: string | null, x = 0, y = 0) {
    cancel();
    press = { key, x, y, started: performance.now(), done: false, timer: setTimeout(() => fire(key), kilnHoldMs) };
    if (key !== null) element.setAttribute("data-kiln-active", "");
  }

  element.addEventListener("keydown", event => {
    if (event.isComposing || !handler()) return;
    if (menuKey(event)) {
      stop(event);
      if (event.repeat) return;
      cancel();
      if (!blocked()) {
        swallow(view, event.key);
        call();
      }
    } else if (activationKey(event.key)) {
      if (hosted()) return;
      // Enter would click at once: the click of this button waits for the release.
      event.preventDefault();
      if (!event.repeat) start(event.key);
      // A device whose timers wait for the release still repeats the key.
      else if (press && !press.done && press.key === event.key && performance.now() - press.started >= kilnHoldMs) fire(event.key);
    } else if (cancels(event)) cancel();
  }, listen);
  element.addEventListener("keyup", event => {
    if (!press || press.key !== event.key) return;
    event.preventDefault();
    const { done, started } = press;
    if (!done && performance.now() - started >= kilnHoldMs) fire(null);
    else if (!done) {
      cancel();
      element.click();
      return;
    }
    cancel();
  }, listen);
  element.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch" || !event.isPrimary || hosted() || blocked()) return;
    start(null, event.clientX, event.clientY);
  }, listen);
  element.addEventListener("pointermove", event => {
    if (press?.key === null && Math.hypot(event.clientX - press.x, event.clientY - press.y) > moveLimit) cancel();
  }, listen);
  for (const type of ["pointerup", "pointercancel"]) element.addEventListener(type, () => {
    if (press?.key === null) cancel();
  }, listen);
  view.addEventListener("scroll", () => { if (press?.key === null) cancel(); }, { ...listen, capture: true });
  element.addEventListener("contextmenu", event => {
    if (!handler()) return;
    // Here the browser menu gives way, also on a disabled button.
    stop(event);
    // Chrome on Android sends it for the long touch itself. One which comes after the timer never gets
    // here: `swallow` takes it.
    fire(null);
  }, listen);
  element.addEventListener("blur", cancel, listen);
  view.addEventListener("blur", cancel, listen);

  return () => {
    cancel();
    events.abort();
    menus.delete(element);
  };
}
