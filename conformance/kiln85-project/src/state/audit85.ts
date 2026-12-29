import { createSignal } from "@plasma-media/kiln";

export const events: string[] = [];

export function mark(name: string): string {
  events.push(name);
  return "";
}

let watchRoot = false;
export function setRootMode(value: boolean): void { watchRoot = value; }
export function rootMode(): boolean { return watchRoot; }

export const [moduleValue, setModuleValue] = createSignal(0);
