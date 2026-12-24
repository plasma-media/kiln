// KILN-36: `untrack`, `flush` and `logFrame` in a module of logic, run over the signals of the screen.
import { flush, logFrame, untrack } from "@plasma-media/kiln";

export function peek(read: () => number): number {
  logFrame("kiln36", "peek");
  return untrack(read);
}

export function commit(write: () => void, read: () => number): string {
  write();
  flush();
  return String(read());
}

export function row(name: string, value: string): string {
  return name + " " + value;
}
