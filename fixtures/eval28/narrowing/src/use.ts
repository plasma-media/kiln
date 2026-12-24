import { makeOut, makeState, makePair } from "./make";
export function early(flag: boolean): string {
  const o = makeOut(flag);
  if (!o.ok) return o.message;
  return o.id;
}
export function positiveEarly(flag: boolean): string {
  const o = makeOut(flag);
  if (o.ok === true) return o.id;
  return o.message;
}
export function negated(flag: boolean): string {
  const o = makeOut(flag);
  if (!o.ok) { return o.message; } else { return o.id; }
}
export function strings(n: number): string {
  const s = makeState(n);
  if (s.kind === "ready") return s.title;
  if (s.kind !== "failed") return s.kind;
  return s.reason;
}
export function chain(n: number): string {
  const s = makeState(n);
  if (s.kind === "ready") { return s.title; } else if (s.kind === "failed") { return s.reason; } else { return "x"; }
}
export function orElse(n: number): string {
  const p = makePair(n);
  if (p.kind !== "a") return p.right;
  return p.left;
}
export function ternary(flag: boolean): string {
  const o = makeOut(flag);
  return o.ok ? o.id : o.message;
}
export function and(flag: boolean): boolean {
  const o = makeOut(flag);
  return o.ok && o.id === "1";
}
