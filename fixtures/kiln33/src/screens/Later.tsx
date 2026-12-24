import { createMemo, createSignal } from "@plasma-media/kiln";
import { useLater } from "../use-later";

export default function Later() {
  const later = useLater(2);
  const bump = () => { count += 1; label += "!"; note = "set"; point = { x: point.x + 1 }; later.bump(); };
  const read = () => `${count} ${label} ${note ?? "-"} ${point.x} ${fixed.title} ${limit} ${name} ${flag()} ${twice()} ${list.length} ${seen.size} ${made} ${seed}`;
  const grow = () => { list = [...list, 1]; seen.add("x"); };
  const show = () => { bump(); grow(); later.grow(); setFlag(!flag()); setShown(read()); };
  let count = 0;
  let label = "screen";
  let note: string | null = null;
  let point = { x: 1 };
  const fixed = { title: "fixed" };
  const limit = 3;
  const name: string | null = null;
  let list: number[] = [];
  const seen = new Set<string>();
  const made = String(3);
  let seed = String(4);
  const [flag, setFlag] = createSignal(false);
  const twice = createMemo(() => (flag() ? 2 : 1));
  const [shown, setShown] = createSignal("");
  return <div>
    <button id="show" onClick={show}><span>{shown()}</span></button>
    <button id="hook" onClick={later.toggle}><span>{later.read()}</span></button>
  </div>;
}
