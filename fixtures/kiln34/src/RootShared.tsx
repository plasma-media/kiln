import s from "./RootShared.module.css";

const w = { a: "shared" };

export function RootShared() {
  return <div class={s.leaf}><span>{w.a}</span></div>;
}
