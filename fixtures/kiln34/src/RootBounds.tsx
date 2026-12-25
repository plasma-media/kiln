import s from "./RootBounds.module.css";

const w = { left: "left", right: "right" };

/** A screen whose root takes its size from the screen. */
export function RootBounds() {
  return <div class={s.root}><span class={s.a}>{w.left}</span><span class={s.a}>{w.right}</span></div>;
}
