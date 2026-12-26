import { createSignal, Show, VirtualList } from "@plasma-media/kiln";
import type { Children } from "@plasma-media/kiln";
import s from "./Themes.module.css";

const w = { m: "MMMMMM", on: "toggle", open: "open", hint: "MMMMMM" };
const items = ["a", "b"];

function Card(props: { id: string; children?: Children }) {
  return <section id={props.id} class={s.tall}>{props.children}</section>;
}
function Lit(props: { id: string }) {
  return <div id={props.id} class={s.inner} data-theme="light"><span>{w.m}</span></div>;
}
function Accent(props: { id: string }) {
  return <div id={props.id} class={[s.box, s.accent]}><span>{w.m}</span></div>;
}

export function Themes() {
  const [mode, setMode] = createSignal<"light" | undefined>(undefined);
  const [open, setOpen] = createSignal(false);
  return <main id="page" class={s.page} data-theme={mode()}>
    <div class={s.col}>
      <div id="plain" class={s.box}><span>{w.m}</span></div>
      <Accent id="accent" />
      <div id="frozen" class={[s.box, s.frozen]} />
      <div id="round" class={[s.box, s.round]} />
      <div id="border" class={[s.box, s.border]} />
      <div id="sides" class={[s.box, s.sides]} />
      <div id="grad" class={[s.box, s.grad]} />
      <div id="shadow" class={[s.box, s.shadow]} />
      <svg id="icon" class={s.icon} viewBox="0 0 10 10" aria-hidden="true"><rect x="0" y="0" width="10" height="10" fill="currentColor" /></svg>
      <input id="field" class={s.field} value="" placeholder={w.hint} />
      <button id="toggle" class={s.button} onClick={() => setMode(value => value === "light" ? undefined : "light")}><span>{w.on}</span></button>
    </div>
    <div class={s.col}>
      <section id="light" class={s.inner} data-theme="light">
        <span>{w.m}</span>
        <section id="dark" class={s.inner} data-theme="dark">
          <span>{w.m}</span>
          <section id="again" class={s.inner} data-theme="light"><span>{w.m}</span></section>
        </section>
        <section id="blue" class={s.inner} data-theme="blue">
          <div id="blueline" class={[s.box, s.border]} />
          <Accent id="blueaccent" />
        </section>
        <Show when={!open()}><div id="shown" class={[s.box, s.round]} /></Show>
        <Card id="card"><span>{w.m}</span></Card>
      </section>
      <span id="keeps" data-theme="light" class={s.box}>{w.m}</span>
    </div>
    <div class={s.col}>
      <Lit id="lit" />
      <section data-theme="light">
        <VirtualList id="list" class={s.list} direction="horizontal" items={items} keyed={(item: string) => item}>
          {item => <div class={s.item}><span>{item()}</span></div>}
        </VirtualList>
        <button id="open" class={s.button} onClick={() => setOpen(true)}><span>{w.open}</span></button>
        <Show when={open()}>
          <dialog class={s.sheet} aria-label={w.open}><div id="sheet" class={s.inner}><span>{w.m}</span></div></dialog>
        </Show>
      </section>
      <div id="fade" class={s.fade}><span>{w.m}</span></div>
      <div id="blink" class={s.blink} />
    </div>
  </main>;
}
