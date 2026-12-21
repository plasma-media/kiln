import { delay } from "@kiln/logic";

export async function pending(signal: AbortSignal): Promise<void> {
  await delay(30000, signal);
}
