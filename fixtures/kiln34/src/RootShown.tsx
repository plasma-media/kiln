import { createSignal, Show } from "@plasma-media/kiln";
import s from "./RootShown.module.css";

const w = { a: "shown", b: "second" };

export function RootShown() {
  const [on] = createSignal(true);
  return <Show when={on()}>
    <div class={s.leaf}><span>{w.a}</span></div>
    <div class={s.leaf}><span>{w.b}</span></div>
  </Show>;
}
