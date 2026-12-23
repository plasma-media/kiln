import { createSignal } from "@plasma-media/kiln";

export const [count, setCount] = createSignal(0);

export function Bad() {
  return <span>ok</span>;
}