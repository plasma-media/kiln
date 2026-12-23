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
