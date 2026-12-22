declare module "@kiln/logic" {
  export type JsonResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: string };
  export interface KilnFetchInit {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }
  export interface KilnFetchHeaders {
    get(name: string): string | null;
    has(name: string): boolean;
  }
  export interface KilnFetchResponse {
    readonly status: number;
    readonly ok: boolean;
    readonly headers: KilnFetchHeaders;
    text(): Promise<string>;
    json<T>(): Promise<JsonResult<T>>;
  }
  export function fetch(url: string, init?: KilnFetchInit): Promise<KilnFetchResponse>;
  export function delay(ms: number): Promise<void>;
}
