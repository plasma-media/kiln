import type { Children } from "@plasma-media/kiln";
import s from "./RootWrapped.module.css";

const w = { left: "left", right: "right" };

function Frame(props: { children: Children }) {
  return <div class={s.frame}>{props.children}</div>;
}

/** The root of the screen is the root of another component. */
export function RootWrapped() {
  return <Frame><span class={s.a}>{w.left}</span><span class={s.a}>{w.right}</span></Frame>;
}
