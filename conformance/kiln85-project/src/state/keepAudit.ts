import { mark } from "./audit85";

const seen = new Map<string, () => string>();

export function resetKeepAudit(): void { seen.clear(); }

/** The first call for a kind keeps the function; a later one says whether it is still that function. */
export function keep(kind: string, value: () => string): void {
  const first = seen.get(kind);
  if (first === undefined) seen.set(kind, value);
  else mark("keep." + kind + "." + String(first === value) + "=" + first());
}

const steps = new Map<string, number>();
let broken = true;

export function resetLifeAudit(): void {
  steps.clear();
  broken = true;
}

/** An event of one instance with its number in that instance's life: the order is part of the name. */
export function step(id: string, what: string): void {
  const next = (steps.get(id) ?? 0) + 1;
  steps.set(id, next);
  mark("life." + id + "." + String(next) + "." + what);
}

/** Fails the first time after a reset of the audit. */
export function failsOnce(): boolean {
  const now = broken;
  broken = false;
  return now;
}
