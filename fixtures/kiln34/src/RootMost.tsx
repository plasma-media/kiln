import s from "./RootMost.module.css";

const w = { a: "most" };

export function RootMost() {
  return <div class={s.leaf}><span>{w.a}</span></div>;
}
