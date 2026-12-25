import { createSignal, For, Show } from "@plasma-media/kiln";
import type { Children } from "@plasma-media/kiln";
import s from "./Slots.module.css";

const w = { a: "half", b: "margin", c: "min", d: "basis", e: "self", f: "abs", g: "deep", h: "show", i: "for", j: "direct", k: "plain" };
const one = ["x"];

export function SlotRow(props: { children?: Children }) {
  return <div class={s.row}>{props.children}</div>;
}
export function SlotColumn(props: { children?: Children }) {
  return <div class={s.column}>{props.children}</div>;
}
export function SlotBlock(props: { children?: Children }) {
  return <div class={s.block}>{props.children}</div>;
}
export function SlotAbsolute(props: { children?: Children }) {
  return <div class={s.holder}>{props.children}</div>;
}
export function SlotDeep(props: { children?: Children }) {
  return <SlotRow>{props.children}</SlotRow>;
}
export function Half(props: { label: string }) {
  return <div class={s.half}><span>{props.label}</span></div>;
}
export function Margin() {
  return <div class={s.margin}><span>{w.b}</span></div>;
}
export function Least() {
  return <div class={s.least}><span>{w.c}</span></div>;
}
export function Basis() {
  return <div class={s.basis}><span>{w.d}</span></div>;
}
export function Self() {
  return <div class={s.self}><span>{w.e}</span></div>;
}
export function Pinned() {
  return <div class={s.pinned}><span>{w.f}</span></div>;
}

export function Slots() {
  const [on] = createSignal(true);
  return <div class={s.page}>
    <SlotRow><Half label={w.a} /></SlotRow>
    <SlotColumn><Margin /></SlotColumn>
    <SlotBlock><Least /></SlotBlock>
    <SlotRow><Basis /><Self /></SlotRow>
    <SlotAbsolute><Pinned /></SlotAbsolute>
    <SlotDeep><Half label={w.g} /></SlotDeep>
    <SlotRow><Show when={on()}><Half label={w.h} /></Show></SlotRow>
    <SlotColumn><For each={one}>{() => <Half label={w.i} />}</For></SlotColumn>
    <div class={s.row}><Half label={w.j} /></div>
    <SlotRow><div class={s.half}><span>{w.k}</span></div></SlotRow>
  </div>;
}
