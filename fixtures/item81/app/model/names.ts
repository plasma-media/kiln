// KILN-81: имена, которые генераторы пишут сами.
let last = 0;

export function now(): number { return 1; }
export function kilnNow(): number { return 2; }
export function listOf(): number { return 3; }
export function error(): string { return "e"; }
export const kilnInt = 49;
export const run = (): string => "r";

export function pressedSoon(): boolean {
  const now = Date.now();
  const soon = now - last < 150;
  last = now;
  return soon;
}

export { kilnNow as remember };
