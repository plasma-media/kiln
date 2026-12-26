import { createSignal } from "@plasma-media/kiln";
import s from "./Cond.module.css";

export function Cond() {
  const [roomy] = createSignal(true);
  return (
    <div class={s.screen}>
      <div id="box" class={[s.scroll, { [s.roomy]: roomy() }]}>
      <div id="r0" class={s.row} />
      <div id="r1" class={s.row} />
      <div id="r2" class={s.row} />
      <div id="r3" class={s.row} />
      <div id="r4" class={s.row} />
      <div id="r5" class={s.row} />
      <div id="r6" class={s.row} />
      <div id="r7" class={s.row} />
      </div>
    </div>
  );
}
