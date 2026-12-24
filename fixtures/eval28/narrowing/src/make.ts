import type { Out, State, Duo } from "./types";
export function makeOut(ok: boolean): Out {
  if (ok) return { ok: true, id: "1" };
  return { ok: false, message: "no" };
}
export function makeState(n: number): State {
  if (n > 0) return { kind: "ready", title: "t" };
  if (n < 0) return { kind: "failed", reason: "r" };
  return { kind: "idle" };
}
export function makePair(n: number): Duo {
  return n > 0 ? { kind: "a", left: "l" } : { kind: "b", right: "r" };
}
