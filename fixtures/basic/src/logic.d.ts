declare module "@kiln/logic" {
  export function delay(ms: number, signal?: AbortSignal): Promise<void>;
}
