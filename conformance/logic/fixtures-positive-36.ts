// KILN-36: `untrack`, `flush` and `logFrame` in a logic module, and `let` of a `for` as a scope of its own.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

export const POSITIVE_FIXTURES_36: Positive34Fixture[] = [
  { id: "36_api_calls", source: `
import { flush, logFrame, untrack } from "@plasma-media/kiln";
const top = untrack(() => 40);
export function run(): string {
  logFrame("kiln36", "run");
  flush();
  const inner = () => {
    flush();
    return untrack(() => {
      const two = 2;
      return top + two;
    });
  };
  untrack(() => logFrame("kiln36", "inside"));
  return String(inner());
}`, expected: "42" },
  { id: "36_api_renamed", source: `
import { flush as f, logFrame as log, untrack as u } from "@plasma-media/kiln";
export function untrack(): string { return "own"; }
export function flush(x: number): number { return x + 1; }
export async function run(): Promise<string> {
  f();
  log("kiln36", "async");
  const read = (n: number) => u(() => flush(n));
  return untrack() + String(read(1));
}`, expected: "own2" },
];
