import { isKilnBackKey } from "./back.ts";
import { kilnCancelMenuKeyPress } from "./context-menu.ts";

type KeyTable = Readonly<Record<string, readonly [readonly number[], number, ("editor" | "media")?]>>;
type Handler = (event: { key: string; repeat: boolean; preventDefault(): void }) => unknown;
type Scope = { dialog: () => Element | undefined; live: () => boolean };
type Hook = Scope & { handler: Handler; depth: number };
type Button = { down: () => Handler | undefined; up: () => Handler | undefined };
type TvInput = { registerKey(key: string): void; unregisterKey(key: string): void };

/** Capture comes before the button, its hold detector, and the focus controller. */
export function createKilnKeyBindings(table: KeyTable, platform: string) {
  const hooks: Hook[] = [];
  const buttons = new Map<Element, Button>();
  const taken = new Map<string, Hook | null>();
  // Presses which are down: true for one which began as a combination with Ctrl, Alt or Meta.
  const presses = new Map<string, boolean>();
  const legacy = new Map(Object.entries(table).filter(([, row]) => row[1]).map(([name, row]) => [row[1], name]));
  const registrations = new Map<string, number>();
  let listeners: AbortController | undefined;

  function disconnect() {
    if (hooks.length || buttons.size || taken.size || [...presses.values()].includes(true)) return;
    listeners?.abort();
    listeners = undefined;
    presses.clear();
  }

  /** A combination belongs to the browser or the system. Media keys, and characters typed by AltGr, do not. */
  function isShortcut(native: KeyboardEvent, key: string) {
    if (!(native.ctrlKey || native.altKey || native.metaKey) || table[key]?.[2] === "media") return false;
    return !(key.length === 1 && !native.metaKey && native.getModifierState("AltGraph"));
  }

  function dispatch(native: KeyboardEvent) {
    if (isKilnBackKey(native)) return;
    let key = native.key;
    const code = native.code && native.code !== "Unidentified" ? native.code : native.keyCode || key;
    const physical = String(code);
    if (platform !== "web" && key === "Home" && native.code !== "Home" && native.keyCode !== 36) return;
    const known = (name: string) => Object.prototype.hasOwnProperty.call(table, name);
    if (platform !== "web" && !known(key)) key = legacy.get(native.keyCode) ?? key;
    const down = native.type === "keydown";
    const repeat = down && native.repeat;
    const owner = repeat || !down ? taken.get(physical) : undefined;
    if (!repeat) taken.delete(physical);
    // Decided when the key goes down: a modifier pressed or released later changes nothing.
    const shortcut = (repeat || !down ? presses.get(physical) : undefined) ?? isShortcut(native, key);
    if (down) presses.set(physical, shortcut);
    else presses.delete(physical);
    if (shortcut) {
      disconnect();
      return;
    }
    const stop = () => {
      native.preventDefault();
      native.stopImmediatePropagation();
    };
    let prevented = false;
    const event = { key, repeat, preventDefault: () => { prevented = true; } };
    const dialog = Array.from(document.querySelectorAll("dialog[open]")).reverse()
      .find(element => !element.closest("[inert],[data-kiln-leaving]") && element.getClientRects().length > 0);
    if (owner) {
      if (down && owner.live() && owner.dialog() === dialog && known(key)) owner.handler(event);
      stop();
      disconnect();
      return;
    }
    if (!known(key) || native.isComposing || native.defaultPrevented) {
      if (owner === null) stop();
      disconnect();
      return;
    }
    const active = document.activeElement;
    const editing = active?.matches("input,textarea,[contenteditable]:not([contenteditable=false])");
    const editorKey = editing && table[key][2] === "editor";
    if (down && !editorKey) {
      for (const hook of [...hooks].reverse().sort((a, b) => b.depth - a.depth)) {
        if (!hook.live() || hook.dialog() !== dialog) continue;
        if (hook.handler(event) !== true) {
          prevented = false;
          continue;
        }
        taken.set(physical, hook);
        if (key === "Enter" || key === " ") kilnCancelMenuKeyPress(active);
        stop();
        return;
      }
    }
    const button = active && (!dialog || dialog.contains(active))
      && !active.closest("[inert],[data-kiln-leaving],:disabled") ? buttons.get(active) : undefined;
    (down ? button?.down() : button?.up())?.(event);
    if (prevented || owner === null) {
      // Still deliver keyup to the element while suppressing the browser's activation on release.
      if (down && (key === "Enter" || key === " ")) {
        taken.set(physical, null);
        kilnCancelMenuKeyPress(active);
      }
      stop();
    }
    disconnect();
  }

  function connect() {
    if (listeners) return;
    listeners = new AbortController();
    const capture = { capture: true, signal: listeners.signal };
    document.addEventListener("keydown", dispatch, capture);
    document.addEventListener("keyup", dispatch, capture);
    window.addEventListener("blur", () => { taken.clear(); presses.clear(); disconnect(); }, { signal: listeners.signal });
  }

  function registerRemoteKeys(names: readonly string[]) {
    const input = platform === "tizen" ? (globalThis as typeof globalThis & { tizen?: { tvinputdevice?: TvInput } })
      .tizen?.tvinputdevice : undefined;
    if (!input) return () => {};
    const acquired: string[] = [];
    for (const name of names) {
      const count = registrations.get(name) ?? 0;
      try { if (!count) input.registerKey(name); } catch { continue; }
      registrations.set(name, count + 1);
      acquired.push(name);
    }
    return () => {
      for (const name of acquired) {
        const count = registrations.get(name)! - 1;
        if (count) registrations.set(name, count);
        else {
          registrations.delete(name);
          try { input.unregisterKey(name); } catch { /* The device may have been disconnected. */ }
        }
      }
    };
  }

  return {
    hook(handler: Handler, depth: number, scope: Scope, names: readonly string[]) {
      const entry: Hook = { ...scope, handler, depth };
      hooks.push(entry);
      connect();
      const releaseRemoteKeys = registerRemoteKeys(names);
      return () => {
        hooks.splice(hooks.indexOf(entry), 1);
        entry.live = () => false;
        releaseRemoteKeys();
        disconnect();
      };
    },
    button(element: Element, button: Button, names: readonly string[]) {
      buttons.set(element, button);
      connect();
      const releaseRemoteKeys = registerRemoteKeys(names);
      return () => {
        buttons.delete(element);
        releaseRemoteKeys();
        disconnect();
      };
    },
  };
}
