import { greeting, setVisits, visits } from "./session";

export function summary(): string {
  return greeting() + "/" + String(visits());
}

export function reset(): void {
  setVisits(0);
}
