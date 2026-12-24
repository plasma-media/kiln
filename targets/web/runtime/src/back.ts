/**
 * `useBackHandler` of a screen which has no router: the last registered handler first, greater `depth`
 * before it. A Back which nobody takes is left to the browser.
 */

/** Back of a keyboard and of TV remotes: by name, and the Tizen and webOS key codes. */
const backKeys = new Set(["Escape", "GoBack", "BrowserBack"]);
const backCodes = new Set([10009, 461]);

export function isKilnBackKey(event: KeyboardEvent): boolean {
  return backKeys.has(event.key) || backCodes.has(event.keyCode);
}

const handlers: { depth: number; handle: () => boolean }[] = [];

function key(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.repeat || !isKilnBackKey(event)) return;
  if ([...handlers].reverse().sort((a, b) => b.depth - a.depth).some(handler => handler.handle())) event.preventDefault();
}

export function registerKilnBackHandler(handle: () => boolean, depth = 0): () => void {
  const entry = { depth, handle };
  if (!handlers.length) globalThis.document?.addEventListener("keydown", key);
  handlers.push(entry);
  return () => {
    const index = handlers.indexOf(entry);
    if (index !== -1) handlers.splice(index, 1);
    if (!handlers.length) globalThis.document?.removeEventListener("keydown", key);
  };
}
