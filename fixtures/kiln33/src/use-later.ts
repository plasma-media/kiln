import { createSignal } from "@plasma-media/kiln";

/** KILN-33: every kind of a name a hook uses above the line which gives it a value. */
export function useLater(step: number) {
  const bump = () => { count += step; label += "!"; note = "set"; point = { x: point.x + 1 }; };
  const read = () => `${count} ${label} ${note ?? "-"} ${point.x} ${fixed.title} ${limit} ${name} ${flag()} ${list.length} ${seen.size} ${made} ${seed}`;
  const grow = () => { list = [...list, 1]; seen.add("x"); };
  const toggle = () => setFlag(!flag());
  let count = 0;
  let label = "hook";
  let note: string | null = null;
  let point = { x: 1 };
  const fixed = { title: "fixed" };
  const limit = 3;
  const name: string | null = null;
  let list: number[] = [];
  const seen = new Set<string>();
  const made = String(step);
  let seed = String(step);
  const [flag, setFlag] = createSignal(false);
  return { bump, grow, read, toggle };
}
