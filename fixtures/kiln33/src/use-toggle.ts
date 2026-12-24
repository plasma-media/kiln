import { createSignal } from "@plasma-media/kiln";

export function useToggle() {
  const flip = () => write();
  const write = () => setOn(value => !value);
  const [on, setOn] = createSignal(false);
  return { on, flip };
}
