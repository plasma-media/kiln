import { createSignal } from "@plasma-media/kiln";

export const UNIT = 2;
export const [shared, setShared] = createSignal(20);

export function useSide(step: () => number) {
  return () => 20 + step() * 10;
}
