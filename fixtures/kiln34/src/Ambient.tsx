import { For } from "@plasma-media/kiln";
import type { Children } from "@plasma-media/kiln";
import s from "./Ambient.module.css";

const w = { a: "a", b: "b", c: "c", d: "d", e: "e", f: "f", g: "g", h: "h" };
const one = ["x"];

export function AmbientLayout(props: { children?: Children }) {
  return <div class={s.layout}>{props.children}</div>;
}
export function Padded(props: { label: string }) {
  return <div class={s.padded}><span>{props.label}</span></div>;
}
export function Plain(props: { children?: Children }) {
  return <div class={s.plain}>{props.children}</div>;
}
export function Boxed(props: { children?: Children }) {
  return <div class={s.auto}><div class={s.auto}>{props.children}</div></div>;
}
export function Pass(props: { children?: Children }) {
  return <>{props.children}</>;
}
export function Wrapper(props: { label: string }) {
  return <Padded label={props.label} />;
}

export function Ambient() {
  return <AmbientLayout>
    <Padded label={w.a} />
    <Plain><Padded label={w.b} /></Plain>
    <div class={s.auto}><div class={s.auto}><Padded label={w.c} /></div></div>
    <div class={s.auto}><Pass><Padded label={w.d} /></Pass></div>
    <div class={s.auto}><Wrapper label={w.e} /></div>
    <Wrapper label={w.g} />
    <Boxed><Padded label={w.h} /></Boxed>
    <For each={one}>{() => <div class={s.auto}><Padded label={w.f} /></div>}</For>
  </AmbientLayout>;
}
