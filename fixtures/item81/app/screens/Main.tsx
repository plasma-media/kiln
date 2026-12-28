import { createMemo, createSignal, onCleanup } from "@plasma-media/kiln";
import { error, kilnInt, kilnNow, listOf as mutableListOf, now as clock, pressedSoon, remember, run } from "../model/names";
import styles from "./Main.module.css";

function useNow(Number: number) {
  const [now, setNow] = createSignal(Number);
  const kilnDelay = createMemo(() => now() + Date.now() - Date.now());
  return { now: kilnDelay, step: () => setNow(value => value + 1) };
}

export function Main() {
  const [soon, setSoon] = createSignal(false);
  const { now, step } = useNow(3);
  const Number = createMemo(() => now() * 2);
  const Math = [1, 2].map(now => now + 1);
  const listOf = (): string => error() + run() + String(kilnInt) + String(kilnNow()) + String(remember());
  const createKilnTimers = 5;
  onCleanup(() => clearTimeout(0));
  setTimeout(() => step(), 100);
  return <div class={styles.screen} style={{ width: `${Number()}px` }}>
    <button aria-label={String("press")} onClick={() => setSoon(pressedSoon())}>
      <span>{String(soon()) + listOf() + String(clock() + mutableListOf()) + String(Math.length + createKilnTimers)}</span>
    </button>
  </div>;
}
