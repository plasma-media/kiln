import styles from "./Main.module.css";
import { createSignal, delay } from "@plasma-media/kiln";
import { lateState } from "./Late";

function save(): number { return 1; }
function sink(): void {}
const g: () => void = () => { save(); };

function Row(props: { onPick: (v: number) => void; onPair: (k: string, v: number) => void; onNone?: () => void }) {
  return <button onClick={props.onNone}>{String(1)}</button>;
}

export function Main() {
  const [n, setN] = createSignal(0);
  const [items] = createSignal<number[]>([1]);
  const pick = (): number => { const v = items()[n()]; if (v === undefined) return -1; return v + 1; };
  return (
    <div class={styles.row}>
      <span>{lateState()}</span>
      <button onClick={() => { const at = Date.now(); console.log("at", at, n() > 0, null); console.error(); setN(structuredClone([n()]).length); }}>{String(4)}</button>
      <span>{String(Date.now() > 0)}</span>
      <button onClick={() => { const first = items()[9]; setN(first ?? pick()); }}>{String(pick())}</button>
      <Row onPick={g} onPair={() => save()} onNone={save} />
      <Row onPick={() => save()} onPair={(k: string) => { setN(k.length); }} onNone={sink} />
      <Row onPick={save} onPair={g} />
      <input value="" onInput={() => save()} onSubmit={save} />
      <input value="" onInput={g} onSubmit={(v: string) => { setN(v.length); }} />
      <button onClick={g}>{String(n())}</button>
      <button onClick={save} onFocus={save}>{String(2)}</button>
      <button onClick={n() > 0 ? async () => { await delay(1); } : async (s: AbortSignal) => { await delay(1, s); }}>{String(3)}</button>
    </div>
  );
}

export default Main;
