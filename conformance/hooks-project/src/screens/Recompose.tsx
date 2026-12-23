import styles from "./Recompose.module.css";
import { Show, createMemo, createSignal } from "@plasma-media/kiln";
import { useCounter, useDoubled } from "../state/counter";
import { note, tick } from "../state/log";

export function Inline() {
  note("body");
  const [count, setCount] = createSignal(1);
  const doubled = createMemo(() => count() * 2);
  return <div class={styles.row}>
    <div class={styles.row}><span id="value">{`${tick("value")}${count()} ${doubled()}`}</span></div>
    <div class={styles.row}><span id="other">{`${tick("other")}`}</span></div>
    <button id="add" onClick={() => setCount(value => value + 1)} />
  </div>;
}

export function ViaHook() {
  note("body");
  const chain = useDoubled(1);
  return <div class={styles.row}>
    <div class={styles.row}><span id="value">{`${tick("value")}${chain.count()} ${chain.doubled()}`}</span></div>
    <div class={styles.row}><span id="other">{`${tick("other")}`}</span></div>
    <button id="add" onClick={() => chain.add()} />
  </div>;
}
