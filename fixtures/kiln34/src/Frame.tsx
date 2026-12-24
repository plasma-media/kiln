import { createMemo, createSignal, delay } from "@plasma-media/kiln";
import { commit, peek, row } from "./frame";
import s from "./P.module.css";

export function Frame() {
  const [n, setN] = createSignal(1);
  const [m, setM] = createSignal(10);
  // The memo follows `m` only: `peek` reads `n` without subscribing to it.
  const seen = createMemo(() => String(m()) + ":" + String(peek(n)));
  const [read, setRead] = createSignal("-");
  const [loops, setLoops] = createSignal("-");
  // KILN-36: `let` of a `for` is a scope of its own, in a setup, a handler and an `async` handler.
  const counted = () => {
    const i = "s";
    let o = "";
    for (let i = 0; i < 2; i += 1) o += String(i);
    for (let i = 0; i < 2; i += 1) o += String(i);
    return o + i;
  };
  let setup = "";
  for (let i = 0; i < 2; i += 1) setup += String(i);
  for (let i = 0; i < 3; i += 1) setup += String(i);
  // Several names in the header, each a scope of its own.
  for (let i = 0, j = 3; i < j; i += 1, j -= 1) setup += String(j);
  const later = async () => {
    const i = 9;
    let o = "";
    for (let i = 0; i < 2; i += 1) { await delay(0); o += String(i); }
    for (let i = 0, j = 5; i < 2; i += 1, j += 1) { await delay(0); o += String(j); }
    setLoops(value => value + " " + o + String(i));
  };
  return <div class={s.col}>
    <button id="bump" class={s.line} onClick={() => setN(v => v + 1)}><span>{row("press", "bump")}</span></button>
    <button id="commit" class={s.line} onClick={() => setRead(commit(() => setM(v => v + 1), m))}><span>{row("press", "commit")}</span></button>
    <button id="loop" class={s.line} onClick={() => {
      let o = "";
      const i = 7;
      for (let i = 0; i < 2; i += 1) o += String(i);
      const reads: (() => number)[] = [];
      for (let i = 0, j = 8; i < 2; i += 1, j -= 1) reads.push(() => j);
      for (const read of reads) o += String(read());
      setLoops(o + String(i));
    }}><span>{row("press", "loop")}</span></button>
    <button id="later" class={s.line} onClick={later}><span>{row("press", "later")}</span></button>
    <span class={s.line}>{row(setup, counted())}</span>
    <span class={s.line}>{row("loops", loops())}</span>
    <span class={s.line}>{seen()}</span>
    <span class={s.line}>{row("n", String(n()))}</span>
    <span class={s.line}>{row("read", read())}</span>
  </div>;
}
