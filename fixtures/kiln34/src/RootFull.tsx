import s from "./RootFull.module.css";

const w = { left: "left", right: "right" };

/** A screen whose root takes its size from the screen. */
export function RootFull() {
  return <div class={s.root}><span class={s.a}>{w.left}</span><div class={s.layer}><span class={s.a}>{w.right}</span></div></div>;
}
