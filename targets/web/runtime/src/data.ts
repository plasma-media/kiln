import { kilnCheckAbort, kilnJsonDecode, kilnJsonEncode, isKilnAbortError, withAbort, type JsonResult } from "./logic.ts";

interface FetchInit {
  method?: string | null;
  headers?: Record<string, string> | null;
  body?: string | null;
}

export interface KilnFetchResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Pick<Headers, "get" | "has">;
  text(): Promise<string>;
}

const activeSignals: (AbortSignal | null)[] = [];
let resumedSignal: AbortSignal | null = null;

function scheduleClearResumed(signal: AbortSignal | null) {
  if (!signal) return;
  resumedSignal = signal;
  Promise.resolve().then(() => {
    queueMicrotask(() => {
      if (resumedSignal === signal) resumedSignal = null;
    });
  });
}

export function getActiveKilnSignal(): AbortSignal | null {
  return resumedSignal ?? activeSignals.at(-1) ?? null;
}

export function withActiveKilnSignal<T>(signal: AbortSignal | null | undefined, fn: () => T): T {
  const entry = signal ?? null;
  activeSignals.push(entry);
  const remove = () => {
    const idx = activeSignals.lastIndexOf(entry);
    if (idx !== -1) activeSignals.splice(idx, 1);
    if (resumedSignal === entry) resumedSignal = null;
  };
  let isAsync = false;
  try {
    const result = fn();
    const maybePromise = result as unknown as PromiseLike<unknown> | null;
    if (maybePromise && (typeof maybePromise === "object" || typeof maybePromise === "function") && typeof maybePromise.then === "function") {
      isAsync = true;
      maybePromise.then(remove, remove);
    }
    return result;
  } finally {
    if (!isAsync) remove();
  }
}

export async function kilnFetch(
  url: string,
  init: FetchInit | null,
  signal?: AbortSignal | null,
): Promise<KilnFetchResponse> {
  const effectiveSignal = signal ?? getActiveKilnSignal();
  let response: Response;
  let text: string;
  try {
    response = await globalThis.fetch(url, {
      method: init?.method ?? undefined,
      headers: init?.headers ?? undefined,
      body: init?.body ?? undefined,
      signal: effectiveSignal,
    });
    text = await response.text();
  } catch {
    kilnCheckAbort(null, effectiveSignal);
    throw new Error("Fetch failed");
  }
  kilnCheckAbort(null, effectiveSignal);
  let consumed = false;
  scheduleClearResumed(effectiveSignal);
  return {
    status: response.status,
    ok: response.ok,
    headers: {
      get: name => /^(set-cookie|set-cookie2)$/i.test(name) ? null : response.headers.get(name),
      has: name => !/^(set-cookie|set-cookie2)$/i.test(name) && response.headers.has(name),
    },
    async text() {
      if (consumed) throw new Error("Response body has already been consumed");
      consumed = true;
      scheduleClearResumed(effectiveSignal);
      return text;
    },
  };
}

export async function kilnFetchJson<T>(
  response: KilnFetchResponse,
  validate: (raw: unknown) => T,
): Promise<JsonResult<T>> {
  return kilnJsonDecode(await response.text(), validate);
}

export interface KilnInvokeBridgeError {
  code: string;
  message: string;
}

export type KilnInvokeResult<T, E> =
  | { tag: "ok"; value: T }
  | { tag: "error"; error: E }
  | { tag: "bridge-error"; error: KilnInvokeBridgeError };

type CommandHandler = (
  args: unknown,
  signal: AbortSignal | null,
) => Promise<{ tag: "ok"; value: unknown } | { tag: "error"; error: unknown }>;

const commands = new Map<string, CommandHandler>();

export function registerKilnCommand(command: string, handler: CommandHandler): () => void {
  if (commands.has(command)) throw new Error("Command is already registered");
  commands.set(command, handler);
  return () => {
    if (commands.get(command) === handler) commands.delete(command);
  };
}

const bridgeError = (code: string, message: string): KilnInvokeResult<never, never> => ({
  tag: "bridge-error", error: { code, message },
});

export async function kilnInvoke<T, E>(
  command: string,
  encodeArgs: () => string,
  decodeValue: (value: unknown) => T,
  decodeError: (error: unknown) => E,
  signal: AbortSignal | null,
): Promise<KilnInvokeResult<T, E>> {
  const effectiveSignal = signal ?? getActiveKilnSignal();
  kilnCheckAbort(null, effectiveSignal);
  const handler = commands.get(command);
  if (!handler) return bridgeError("unsupported", "Command is not registered");
  let args: unknown;
  try {
    args = JSON.parse(encodeArgs());
  } catch {
    return bridgeError("invalid_arguments", "Command arguments are invalid");
  }
  let reply;
  try {
    reply = effectiveSignal
      ? await withAbort(effectiveSignal, () => handler(args, effectiveSignal))
      : await handler(args, effectiveSignal);
  } catch (error) {
    kilnCheckAbort(null, effectiveSignal);
    if (isKilnAbortError(error)) throw error;
    return bridgeError("handler_failed", "Command handler failed");
  }
  kilnCheckAbort(null, effectiveSignal);
  scheduleClearResumed(effectiveSignal);
  try {
    if (reply.tag === "ok") {
      return { tag: "ok", value: decodeValue(JSON.parse(kilnJsonEncode(reply.value))) };
    }
    if (reply.tag === "error") {
      return { tag: "error", error: decodeError(JSON.parse(kilnJsonEncode(reply.error))) };
    }
  } catch {
    // Invalid JS payloads and failed schema checks use the same bridge error.
  }
  return bridgeError("invalid_result", "Command reply is invalid");
}
