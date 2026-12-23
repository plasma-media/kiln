import { createSignal } from "@plasma-media/kiln";

export function useToggle(initial: boolean) {
  const [on, setOn] = createSignal(initial);
  return [on, () => setOn(value => !value)] as const;
}
