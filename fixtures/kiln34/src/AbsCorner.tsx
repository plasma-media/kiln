import s from "./AbsCorner.module.css";

const w = { a: "abscorner" };

export function AbsCorner() {
  return <div class={s.root}><span>{w.a}</span></div>;
}
