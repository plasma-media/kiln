import s from "./RootHighHalf.module.css";

const w = { a: "highhalf" };

export function RootHighHalf() {
  return <div class={s.leaf}><span>{w.a}</span></div>;
}
