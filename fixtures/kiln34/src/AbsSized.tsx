import s from "./AbsSized.module.css";

const w = { a: "abssized" };

export function AbsSized() {
  return <div class={s.root}><span>{w.a}</span></div>;
}
