export type Int = number & { readonly __kilnBrand: "Int" };

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;

export class KilnAbortError extends Error {
  readonly __kilnAbort = true;
  constructor(message = "Aborted") {
    super(message);
    this.name = "AbortError";
  }
}

export function isKilnAbortError(value: unknown): boolean {
  if (value instanceof KilnAbortError) return true;
  if (value && typeof value === "object") {
    const rec = value as { name?: unknown; __kilnAbort?: unknown };
    if (rec.__kilnAbort === true || rec.name === "AbortError") return true;
  }
  return false;
}

export function int(value: number): Int {
  if (!Number.isInteger(value) || value < INT32_MIN || value > INT32_MAX) {
    throw new Error(`IntOverflow: ${String(value)}`);
  }
  return (value === 0 ? 0 : value) as Int;
}

export function intAdd(a: Int, b: Int): Int {
  return int((a as number) + (b as number));
}

export function intSub(a: Int, b: Int): Int {
  return int((a as number) - (b as number));
}

export function intMul(a: Int, b: Int): Int {
  return int((a as number) * (b as number));
}

export function intDiv(a: Int, b: Int): Int {
  if ((b as number) === 0) {
    throw new Error("IntDivideByZero");
  }
  if ((a as number) === INT32_MIN && (b as number) === -1) {
    throw new Error("IntOverflow: -2147483648 / -1");
  }
  return int(Math.trunc((a as number) / (b as number)));
}

export function intMod(a: Int, b: Int): Int {
  if ((b as number) === 0) {
    throw new Error("IntDivideByZero");
  }
  const r = (a as number) % (b as number);
  return int(r === 0 ? 0 : r);
}

export function intNeg(a: Int): Int {
  if ((a as number) === INT32_MIN) {
    throw new Error("IntOverflow: -(-2147483648)");
  }
  const r = -(a as number);
  return int(r === 0 ? 0 : r);
}

export function intToNumber(a: Int): number {
  return a as number;
}

export interface KilnClock {
  now(): number;
  monotonicNow(): number;
}

let customClock: KilnClock | null = null;

export function setClock(clock: KilnClock | null): void {
  customClock = clock;
}

export function resetClock(): void {
  customClock = null;
}

export function now(): number {
  if (customClock) return customClock.now();
  return Date.now();
}

export function monotonicNow(): number {
  if (customClock) return customClock.monotonicNow();
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new KilnAbortError(typeof signal.reason === "string" ? signal.reason : "Aborted"));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new KilnAbortError(typeof signal?.reason === "string" ? signal.reason : "Aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function withAbort<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  if (signal.aborted) {
    throw new KilnAbortError(typeof signal.reason === "string" ? signal.reason : "Aborted");
  }
  return await new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(new KilnAbortError(typeof signal.reason === "string" ? signal.reason : "Aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    fn().then(
      value => {
        signal.removeEventListener("abort", onAbort);
        if (!settled) {
          settled = true;
          resolve(value);
        }
      },
      err => {
        signal.removeEventListener("abort", onAbort);
        if (!settled) {
          settled = true;
          reject(err);
        }
      },
    );
  });
}

export async function withScopeAbort<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  try {
    return await fn(controller.signal);
  } finally {
    if (!controller.signal.aborted) {
      controller.abort();
    }
  }
}

export function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (value && typeof value === "object" && "message" in value && typeof (value as { message: unknown }).message === "string") {
    return (value as { message: string }).message;
  }
  return String(value);
}

export function kilnArraySort<T>(arr: T[], cmp: (a: T, b: T) => number): T[] {
  return arr.sort((a, b) => {
    const r = cmp(a, b);
    if (Number.isNaN(r) || r === 0) return 0;
    return r < 0 ? -1 : 1;
  });
}

export function kilnThrowIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new KilnAbortError(typeof signal.reason === "string" ? signal.reason : "Aborted");
  }
}

export function kilnDeferred<T>(promise: Promise<T>): Promise<T> {
  promise.catch(err => {
    if (!isKilnAbortError(err)) {
      queueMicrotask(() => {
        throw err;
      });
    }
  });
  return promise;
}

export async function kilnPromiseAll<T>(promises: readonly Promise<T>[]): Promise<T[]> {
  for (const p of promises) {
    p.catch(() => {});
  }
  return await Promise.all(promises);
}

export async function kilnPromiseRace<T>(promises: readonly Promise<T>[]): Promise<T> {
  for (const p of promises) {
    p.catch(() => {});
  }
  return await Promise.race(promises);
}

export async function kilnPromiseAllSettled<T>(
  promises: readonly Promise<T>[],
): Promise<PromiseSettledResult<T>[]> {
  return await Promise.allSettled(promises);
}
