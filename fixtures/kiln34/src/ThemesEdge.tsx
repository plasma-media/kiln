import { createContext, createSignal, Show, useContext } from "@plasma-media/kiln";
import type { Children } from "@plasma-media/kiln";
import s from "./ThemesEdge.module.css";

const w = { m: "MMMMMM", hint: "MMMMMM" };
const [skin, setSkin] = createSignal<"light" | "blue" | null>(null);
const Skin = createContext<"light" | "dark">("dark");

function Part(props: { theme?: "light" | "blue"; children?: Children }) {
  return <section data-theme={props.theme}>{props.children}</section>;
}
function Reads(props: { id: string }) {
  const theme = useContext(Skin);
  return <div id={props.id} data-theme={theme} class={s.row}><span>{w.m}</span></div>;
}

export function ThemesEdge() {
  const [on, setOn] = createSignal(false);
  return <main class={s.page} data-theme={skin()}>
    <div class={[s.row, { [s.on]: on() }]}><span class={s.text}>{w.m}</span></div>
    <button class={s.button} onClick={() => { setOn(value => !value); setSkin("light"); }}><span>{w.m}</span></button>
    <div class={s.layers} />
    <div class={s.radial} />
    <input class={s.caret} value="" placeholder={w.hint} />
    <svg class={s.icon} viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="1" width="8" height="8" /></svg>
    <svg class={s.icon} viewBox="0 0 10 10" aria-hidden="true"><rect x="1" y="1" width="8" height="8" fill="currentColor" /></svg>
    <Part theme="blue"><span class={s.text}>{w.m}</span></Part>
    <Part><div class={s.row}><span>{w.m}</span></div></Part>
    <Skin value="light"><Reads id="context" /></Skin>
    <section data-theme={undefined}><span>{w.m}</span></section>
    <div class={s.gone}><span>{w.m}</span></div>
    <Show when={on()}><div class={s.cover} /></Show>
  </main>;
}
