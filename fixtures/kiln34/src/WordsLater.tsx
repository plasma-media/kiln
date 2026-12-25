import { createSignal, Show } from "@plasma-media/kiln";
import s from "./Words.module.css";

const w = { open: "open", zero: "zero", more: "more", change: "change", inner: "inner", deep: "deep" };

/** A dialog opened by a signal, a text which changes in it, and a dialog over it. */
export function WordsLater() {
  const [open, setOpen] = createSignal(false);
  const [more, setMore] = createSignal(false);
  const [inner, setInner] = createSignal(false);
  return <div>
    <button id="open" class={s.line} onClick={() => setOpen(true)}><span>{w.open}</span></button>
    <Show when={open()}>
      <dialog class={s.dlg} aria-label={w.open}>
        <span class={s.line}>{more() ? w.more : w.zero}</span>
        <button id="change" class={s.line} onClick={() => setMore(true)}><span>{w.change}</span></button>
        <button id="inner" class={s.line} onClick={() => setInner(true)}><span>{w.inner}</span></button>
        <Show when={inner()}>
          <dialog class={s.dlg} aria-label={w.deep}><span class={s.line}>{w.deep}</span></dialog>
        </Show>
      </dialog>
    </Show>
  </div>;
}
