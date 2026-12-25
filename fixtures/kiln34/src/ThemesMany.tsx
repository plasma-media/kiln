import { createSignal, For } from "@plasma-media/kiln";
import s from "./ThemesMany.module.css";

const w = { on: "toggle", t: "M" };
const cells = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16",
  "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "30", "31", "32",
  "33", "34", "35", "36", "37", "38", "39", "40"];

export function ThemesMany() {
  const [mode, setMode] = createSignal<"paper" | undefined>(undefined);
  return <main id="many" class={s.page} data-theme={mode()}>
    <button id="toggle" class={s.toggle} onClick={() => setMode(value => value === "paper" ? undefined : "paper")}><span>{w.on}</span></button>
    <div class={s.rows}>
      <For each={cells}>{cell => <div class={s.cell}>
        <span>{cell}</span>
        <div class={s.line} />
        <div class={s.fade} />
        <span class={s.own}>{w.t}</span>
      </div>}</For>
    </div>
  </main>;
}
