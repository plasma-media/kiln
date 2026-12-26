export interface Color { name: string }
export type Box = { kind: "full"; s: string } | { kind: "none" };
export interface Modifier { alpha: number }
export function tint(name: string): Color { return { name }; }
