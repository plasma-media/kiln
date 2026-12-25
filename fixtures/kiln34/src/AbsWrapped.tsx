import type { Children } from "@plasma-media/kiln";
import s from "./AbsWrapped.module.css";

const w = { a: "wrap" };

export function AbsLayout(props: { children?: Children }) {
  return <div class={s.layout}>{props.children}</div>;
}
export function AbsPage() {
  return <main class={s.page}><span>{w.a}</span></main>;
}
export function AbsWrapped() {
  return <AbsLayout><AbsPage /></AbsLayout>;
}
