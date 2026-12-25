import s from "./AbsFill.module.css";

const w = { a: "absfill" };

export function AbsFill() {
  return <div class={s.root}><span>{w.a}</span></div>;
}
