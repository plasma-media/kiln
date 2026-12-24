import { createMemo, createSignal } from "@plasma-media/kiln";
import { commit, peek, row } from "./frame";
import s from "./P.module.css";

export function Frame() {
  const [n, setN] = createSignal(1);
  const [m, setM] = createSignal(10);
  // The memo follows `m` only: `peek` reads `n` without subscribing to it.
  const seen = createMemo(() => String(m()) + ":" + String(peek(n)));
  const [read, setRead] = createSignal("-");
  return <div class={s.col}>
    <button id="bump" class={s.line} onClick={() => setN(v => v + 1)}><span>{row("press", "bump")}</span></button>
    <button id="commit" class={s.line} onClick={() => setRead(commit(() => setM(v => v + 1), m))}><span>{row("press", "commit")}</span></button>
    <span class={s.line}>{seen()}</span>
    <span class={s.line}>{row("n", String(n()))}</span>
    <span class={s.line}>{row("read", read())}</span>
  </div>;
}
