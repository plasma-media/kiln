import type { HomeSearch } from "./searchTypes";

export function orDash(value: string | undefined): string {
  return value ?? "-";
}

export function shownNumber(value: number | undefined): string {
  const known = value ?? null;
  return known === null ? "absent" : `${known}`;
}

export function shownFlag(value: boolean | undefined): string {
  const known = value ?? null;
  return known === null ? "absent" : known ? "yes" : "no";
}

export function odd(value: HomeSearch): string {
  return orDash(value["a-b"]) + "|" + orDash(value.class) + "|" + orDash(value.object) + "|" + orDash(value.__proto__);
}

export function describe(value: HomeSearch): string {
  return value.from === undefined ? "absent" : "[" + value.from + "]";
}

export function withLength(value: string): string {
  return `${value.length}:${value}`;
}

export function pair(from: string | undefined, page: number | undefined): string {
  return (from ?? "?") + "/" + shownNumber(page);
}

export function badge(tag: string | undefined): string {
  return "badge-" + (tag ?? "one");
}
