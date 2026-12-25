import { createSignal, Show } from "@plasma-media/kiln";
import s from "./Dialogs.module.css";

const w = { open: "open", top: "top", bottom: "bottom", next: "next", inside: "inside", outer: "outer", inner: "inner" };

/** The dialog is the root of its component, as a caller writes a modal. */
function Sheet(props: { top: string; onNext: () => void }) {
  return <dialog class={s.full} aria-label={props.top}>
    <span class={s.line}>{props.top}</span>
    <button id="n1" class={s.line} onClick={() => props.onNext()}><span>{w.next}</span></button>
  </dialog>;
}

/** Effects only, as a component which registers a Back handler. */
function Nothing() {
  return <></>;
}

/** Each step is one dialog; the text at its end shows how far it reaches. */
export function Dialogs() {
  const [step, setStep] = createSignal(1);
  const next = () => setStep(value => value + 1);
  return <div class={s.col}>
    <Show when={step() === 1}><Sheet top={w.top} onNext={next} /></Show>
    <Show when={step() === 2}>
      <div class={s.col}><dialog class={s.part} aria-label={w.top}>
        <span class={s.line}>{w.top}</span>
        <button id="n2" class={s.line} onClick={next}><span>{w.next}</span></button>
      </dialog></div>
    </Show>
    <Show when={step() === 3}>
      <dialog class={s.sides} aria-label={w.top}>
        <span class={s.line}>{w.top}</span>
        <button id="n3" class={s.line} onClick={next}><span>{w.next}</span></button>
      </dialog>
    </Show>
    <Show when={step() === 4}>
      <dialog class={s.sized} aria-label={w.top}>
        <span class={s.line}>{w.top}</span>
        <button id="n4" class={s.line} onClick={next}><span>{w.next}</span></button>
      </dialog>
    </Show>
    <Show when={step() === 5}>
      <div class={s.anchor}>
        <Show when={step() === 5}>
        <Nothing />
        <dialog class={s.full} aria-label={w.top}>
          <span class={s.line}>{w.inside}</span>
          <button id="n5" class={s.line} onClick={next}><span>{w.next}</span></button>
        </dialog>
        </Show>
      </div>
    </Show>
    <Show when={step() === 6}>
      <dialog class={s.center} aria-label={w.top}>
        <div class={s.panel}>
          <span class={s.line}>{w.outer}</span>
          <dialog class={s.full} aria-label={w.top}>
            <span class={s.line}>{w.inner}</span>
            <span class={s.line}>{w.bottom}</span>
          </dialog>
        </div>
      </dialog>
    </Show>
  </div>;
}
