import { createMemo, createSignal, delay } from "@plasma-media/kiln";

export const [visits, setVisits] = createSignal(0);
const [name, setName] = createSignal("guest");
export const greeting = createMemo(() => name() + " " + String(visits()));

export function visit(): void {
  setVisits(value => value + 1);
}

export async function rename(next: string): Promise<void> {
  await delay(10);
  setName(next);
  visit();
}

export const [saved, setSaved] = createSignal(0);

export async function save(): Promise<void> {
  await delay(10);
  setSaved(value => value + 1);
}

/** A function which is not async starts one and does not wait. */
export function kick(): void {
  save();
}

// A plain module calls these with the optional parameter left out: the hidden signal must not take it.
export async function labelled(id: string, extra?: string): Promise<string> {
  await delay(1);
  return id + " " + (extra ?? "none");
}

export async function defaulted(id: string, extra = "default"): Promise<string> {
  await delay(1);
  return id + " " + extra;
}

export async function all(...ids: string[]): Promise<string> {
  await delay(1);
  return ids.join(" ");
}

export const [setups, setSetups] = createSignal(0);

/** A write from the setup of a component: repeating it would render it again, forever. */
export function bumpSetups(): void {
  setTimeout(() => setSetups(value => value + 1), 0);
}
