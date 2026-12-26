// KILN-41: types named like Kotlin, Compose and Kiln ones. Compiled by kotlinc with TypeNames.tsx.
export interface Color { size: number }
export type Box = { kind: "full"; v: number } | { kind: "none" };
export interface Pair<T> { first: T }
export type Alignment = { kind: "left" } | { kind: "right" };
export interface KilnContext { name: string }
export interface List { v: number[] }
export interface Unit { u: number }
export function paint(n: number): Color { return { size: n }; }
