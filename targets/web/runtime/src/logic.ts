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

/** Значение, которого здесь ждут без `undefined`. */
export function kilnNonNull<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("TypeError: value is absent");
  return value;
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

/** Timer delay normalization shared by both targets: NaN/negative → 0, fraction truncated. */
/** P1-3: общее правило задержки — не конечное число, отрицательное или > 2147483647 → 0; дробное усекается. */
export function kilnTimerMs(ms: number): number {
  if (!Number.isFinite(ms) || ms < 0 || ms > 2147483647) return 0;
  return Math.trunc(ms);
}

export interface KilnTimers {
  setTimeout(callback: () => void, ms?: number): number;
  setInterval(callback: () => void, ms?: number): number;
  /** `clearTimeout`/`clearInterval` share this: unknown, repeated and null ids are no-ops. */
  clear(id: number | null | undefined): void;
  clearAll(): void;
  /** Размер реестра ожидающих таймеров (диагностика/тесты). */
  pendingCount(): number;
}

/**
 * Component-scoped timer registry mirroring the JVM `KilnTimers`: unique ids from 1, `ms`
 * normalized (NaN/negative → 0, fraction truncated), callbacks never synchronous, `clear`
 * tolerates unknown/repeated/null ids. Callback exceptions propagate natively (other timers
 * keep running), matching browser `setTimeout`/`setInterval` semantics.
 */
/** P2-2: один счётчик id на все экземпляры, чтобы id были уникальны на весь процесс. */
let kilnTimerIdCounter = 0;

export function createKilnTimers(): KilnTimers {
  const handles = new Map<number, ReturnType<typeof setTimeout>>();
  const schedule = (callback: () => void, ms: number | undefined, repeat: boolean): number => {
    const id = ++kilnTimerIdCounter;
    const delay = kilnTimerMs(ms ?? 0);
    if (repeat) {
      // Интервал удаляется только при clear (P2-1).
      handles.set(id, setInterval(callback, delay));
    } else {
      // P2-1: сработавший таймер удаляется из реестра до вызова колбэка.
      const handle = setTimeout(() => { handles.delete(id); callback(); }, delay);
      handles.set(id, handle);
    }
    return id;
  };
  return {
    setTimeout: (callback, ms) => schedule(callback, ms, false),
    setInterval: (callback, ms) => schedule(callback, ms, true),
    clear: (id) => {
      if (id == null) return;
      const handle = handles.get(id);
      if (handle === undefined) return;
      handles.delete(id);
      clearTimeout(handle);
      clearInterval(handle);
    },
    clearAll: () => {
      for (const handle of handles.values()) { clearTimeout(handle); clearInterval(handle); }
      handles.clear();
    },
    pendingCount: () => handles.size,
  };
}

export async function withAbort<T>(
  signal: AbortSignal,
  fn: (signal: AbortSignal, __kiln_signal?: AbortSignal) => Promise<T>,
): Promise<T> {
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
    fn(signal, signal).then(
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

export async function withScopeAbort<T>(
  fn: (signal: AbortSignal, __kiln_signal?: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  try {
    return await fn(controller.signal, controller.signal);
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

/** `n.toFixed(d)` с тем же текстом ошибки, что на второй цели (`errorMessage`). */
export function kilnToFixed(value: number, digits = 0): string {
  try {
    return value.toFixed(digits);
  } catch (error) {
    if (error instanceof RangeError) throw new Error("RangeError: toFixed() digits argument must be between 0 and 100");
    throw error;
  }
}

/** `Array.from({ length }, fn)`: слишком большая длина — тот же текст ошибки, что на второй цели. */
export function kilnArrayFrom<T>(length: number, map: (value: undefined, index: number) => T): T[] {
  if (Math.trunc(length) > 4294967295) throw new Error("RangeError: Invalid array length");
  return Array.from({ length }, map as (value: unknown, index: number) => T);
}

/** `encodeURIComponent` / `decodeURIComponent` с тем же текстом ошибки, что на второй цели. */
function kilnUri(run: () => string): string {
  try {
    return run();
  } catch (error) {
    if (error instanceof URIError) throw new Error("URIError: URI malformed");
    throw error;
  }
}

export function kilnEncodeURIComponent(value: string): string {
  return kilnUri(() => encodeURIComponent(value));
}

export function kilnDecodeURIComponent(value: string): string {
  return kilnUri(() => decodeURIComponent(value));
}

export function kilnArraySort<T>(arr: T[], cmp: (a: T, b: T) => number): T[] {
  return arr.sort((a, b) => {
    const r = cmp(a, b);
    if (Number.isNaN(r) || r === 0) return 0;
    return r < 0 ? -1 : 1;
  });
}

export function kilnThrowIfAborted(signal: AbortSignal | null | undefined): void {
  if (signal?.aborted) {
    throw new KilnAbortError(typeof signal.reason === "string" ? signal.reason : "Aborted");
  }
}

export function kilnCheckAbort<T>(value: T, signal: AbortSignal | null | undefined): T {
  if (signal?.aborted) {
    throw new KilnAbortError(typeof signal.reason === "string" ? signal.reason : "Aborted");
  }
  return value;
}

const deferredControllers = new WeakMap<Promise<unknown>, AbortController>();

export function kilnLaunch<T>(
  parentSignal: AbortSignal | null | undefined,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let onParentAbort: (() => void) | null = null;
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
    } else {
      onParentAbort = () => controller.abort(parentSignal.reason);
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  const p = fn(controller.signal);
  deferredControllers.set(p, controller);
  const cleanup = () => {
    if (parentSignal && onParentAbort) {
      parentSignal.removeEventListener("abort", onParentAbort);
      onParentAbort = null;
    }
  };
  p.then(cleanup, cleanup);
  return p;
}

export function kilnDeferred<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

export async function kilnPromiseAll<T>(promises: readonly Promise<T>[]): Promise<T[]> {
  if (promises.length === 0) return [];
  return await new Promise<T[]>((resolve, reject) => {
    const results = new Array<T>(promises.length);
    let remaining = promises.length;
    let settled = false;
    promises.forEach((p, idx) => {
      p.then(
        value => {
          if (settled) return;
          results[idx] = value;
          remaining--;
          if (remaining === 0) {
            settled = true;
            resolve(results);
          }
        },
        err => {
          if (settled) return;
          settled = true;
          const others: Promise<unknown>[] = [];
          for (let i = 0; i < promises.length; i++) {
            if (i === idx) continue;
            const ctrl = deferredControllers.get(promises[i]);
            if (ctrl && !ctrl.signal.aborted) {
              ctrl.abort("AllRejected");
              others.push(promises[i].catch(() => {}));
            }
          }
          if (others.length > 0) {
            Promise.all(others).then(() => reject(err));
          } else {
            reject(err);
          }
        },
      );
    });
  });
}

export async function kilnPromiseRace<T>(promises: readonly Promise<T>[]): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    let settled = false;
    const cancelOthers = (winnerIdx: number): Promise<unknown>[] => {
      const losers: Promise<unknown>[] = [];
      for (let i = 0; i < promises.length; i++) {
        if (i === winnerIdx) continue;
        const ctrl = deferredControllers.get(promises[i]);
        if (ctrl && !ctrl.signal.aborted) {
          ctrl.abort("RaceLost");
          losers.push(promises[i].catch(() => {}));
        }
      }
      return losers;
    };
    promises.forEach((p, idx) => {
      p.then(
        value => {
          if (settled) return;
          settled = true;
          const losers = cancelOthers(idx);
          if (losers.length > 0) {
            Promise.all(losers).then(() => resolve(value));
          } else {
            resolve(value);
          }
        },
        err => {
          if (settled) return;
          settled = true;
          const losers = cancelOthers(idx);
          if (losers.length > 0) {
            Promise.all(losers).then(() => reject(err));
          } else {
            reject(err);
          }
        },
      );
    });
  });
}

export async function kilnPromiseAllSettled<T>(
  promises: readonly Promise<T>[],
): Promise<PromiseSettledResult<T>[]> {
  return await Promise.allSettled(promises);
}

export function kilnArrayToSorted<T>(arr: readonly T[], cmp: (a: T, b: T) => number): T[] {
  return kilnArraySort([...arr], cmp);
}

export function kilnLocaleCompare(a: string, b: string): number {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al < bl) return -1;
  if (al > bl) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export type JsonResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export class KilnJsonValidationError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export function kilnJsonDecode<T>(text: string, validate: (raw: unknown) => T): JsonResult<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  try {
    return { ok: true, value: validate(parsed) };
  } catch (e) {
    if (e instanceof KilnJsonValidationError) {
      return { ok: false, error: e.code };
    }
    return { ok: false, error: "validation_failed" };
  }
}

export function kilnJsonExpectString(v: unknown, path: string): string {
  if (typeof v !== "string") throw new KilnJsonValidationError(`expected_string:${path}`);
  return v;
}

export function kilnJsonExpectNumber(v: unknown, path: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new KilnJsonValidationError(`expected_number:${path}`);
  return v;
}

export function kilnJsonExpectInt(v: unknown, path: string): Int {
  if (typeof v !== "number" || !Number.isInteger(v) || v < INT32_MIN || v > INT32_MAX) {
    throw new KilnJsonValidationError(`expected_int:${path}`);
  }
  return (v === 0 ? 0 : v) as Int;
}

export function kilnJsonExpectBoolean(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") throw new KilnJsonValidationError(`expected_boolean:${path}`);
  return v;
}

export function kilnJsonExpectObject(v: unknown, path: string): Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) {
    throw new KilnJsonValidationError(`expected_object:${path}`);
  }
  return v as Record<string, unknown>;
}

export function kilnJsonExpectArray<T>(v: unknown, path: string, item: (el: unknown, p: string) => T): T[] {
  if (!Array.isArray(v)) throw new KilnJsonValidationError(`expected_array:${path}`);
  return v.map((el, i) => item(el, `${path}[${i}]`));
}

export function kilnJsonExpectDict<V>(v: unknown, path: string, item: (el: unknown, p: string) => V): Record<string, V> {
  const obj = kilnJsonExpectObject(v, path);
  const out: Record<string, V> = {};
  for (const [k, val] of Object.entries(obj)) {
    out[k] = item(val, `${path}.${k}`);
  }
  return out;
}

export function kilnJsonExpectField(obj: Record<string, unknown>, field: string, path: string): unknown {
  if (!Object.hasOwn(obj, field)) throw new KilnJsonValidationError(`missing_field:${path}`);
  return obj[field];
}

export function kilnJsonExpectLiteral<T extends string | number | boolean>(v: unknown, expected: T, path: string): T {
  if (v !== expected) throw new KilnJsonValidationError(`expected_literal:${path}`);
  return v as T;
}

export function kilnJsonEncode(value: unknown): string {
  return JSON.stringify(value);
}

/** A line of the log of the frame: written with the next frame, at once where there are no frames. */
export function logFrame(tag: string, message: string): void {
  const emit = () => console.info(`[${tag}] ${message}`);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(emit);
  else emit();
}
