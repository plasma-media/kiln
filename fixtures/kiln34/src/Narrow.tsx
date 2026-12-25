import { createMemo, createSignal, delay } from "@plasma-media/kiln";
import { episode, marked, type Episode, type Holder, type Step } from "./narrow";
import { row } from "./frame";
import s from "./P.module.css";

function Label(props: { item: Episode | null; step: Step }) {
  // KILN-37: a field of the props is narrowed in place, a variant of a union through a `const`.
  const text = createMemo(() => {
    const step = props.step;
    return (props.item !== null ? props.item.episode : "-") +
      (step.kind === "mark" && step.marked !== null ? step.marked.episode : "-");
  });
  return <span class={s.line}>{text()}</span>;
}

export function Narrow() {
  const [step, setStep] = createSignal<Step>({ kind: "mark", marked: episode("e1") });
  const [out, setOut] = createSignal("-");
  const [holder, setHolder] = createSignal<Holder>({ f: null });
  const held: Holder = { f: episode("h") };
  const list: (Episode | null)[] = [episode("a"), null];
  let last: Episode | null = null;
  const memo = createMemo(() => {
    const now = step();
    if (now.kind !== "mark") return "idle";
    return now.marked === null ? "none" : now.marked.episode + String(now.marked.n ?? 0);
  });
  const shown = createMemo(() => {
    const h = holder();
    return h.f !== null ? h.f.episode : "empty";
  });
  const fixed = createMemo(() => held.f !== null ? held.f.episode : "-");
  const first = createMemo(() => list[0] !== null ? list[0].episode : "-");
  return <div class={s.col}>
    <button id="pick" class={s.line} onClick={() => {
      last = episode("p");
      const h = holder();
      if (h.f === null) setHolder({ f: last });
      if (last !== null) setOut(last.episode + marked(step()));
      setStep({ kind: "mark", marked: episode("e2") });
    }}><span>{row("press", "pick")}</span></button>
    <button id="wait" class={s.line} onClick={async () => {
      const now = step();
      if (held.f === null || now.kind !== "mark" || now.marked === null) return;
      await delay(0);
      const after = now.marked.episode;
      setOut(value => value + " " + after);
      if (last !== null) { await delay(0); setOut(value => value + " " + (last === null ? "" : last.episode)); }
      if (held.f !== null) {
        const tail = held.f.episode;
        setOut(value => value + tail);
      }
    }}><span>{row("press", "wait")}</span></button>
    <span class={s.line}>{memo()}</span>
    <span class={s.line}>{shown()}</span>
    <span class={s.line}>{fixed()}</span>
    <span class={s.line}>{first()}</span>
    <Label item={held.f} step={step()} />
    <span class={s.line}>{out()}</span>
  </div>;
}
