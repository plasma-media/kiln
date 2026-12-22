import { delay } from "@plasma-media/kiln";

export async function pending(signal: AbortSignal): Promise<void> {
  await delay(30000, signal);
}
