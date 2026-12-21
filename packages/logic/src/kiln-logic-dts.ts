export const KILN_LOGIC_DTS = `declare module "@kiln/logic" {
  export type Int = number & { readonly __kilnBrand: "Int" };
  export function int(value: number): Int;
  export function intAdd(a: Int, b: Int): Int;
  export function intSub(a: Int, b: Int): Int;
  export function intMul(a: Int, b: Int): Int;
  export function intDiv(a: Int, b: Int): Int;
  export function intMod(a: Int, b: Int): Int;
  export function intNeg(a: Int): Int;
  export function intToNumber(a: Int): number;
  export interface KilnClock {
    now(): number;
    monotonicNow(): number;
  }
  export function now(): number;
  export function monotonicNow(): number;
  export function delay(ms: number, signal?: AbortSignal): Promise<void>;
  export function withAbort<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T>;
  export function withScopeAbort<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T>;
  export function errorMessage(value: unknown): string;
  export type JsonResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: string };
  export function jsonDecode<T>(text: string): JsonResult<T>;
  export function jsonEncode<T>(value: T): string;
}
`;
