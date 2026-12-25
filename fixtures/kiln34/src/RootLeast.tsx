import s from "./RootLeast.module.css";

const w = { a: "least" };

export function RootLeast() {
  return <div class={s.leaf}><span>{w.a}</span></div>;
}
