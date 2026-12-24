import styles from "./Once.module.css";
import { For, createSignal, untrack, useTvMode } from "@plasma-media/kiln";
import { useCounter, useStable } from "../state/counter";
import { note, tick } from "../state/log";
import { bumpSetups, setups } from "../state/session";

/** The body of a component runs once, as in Solid: what it read stays, what it did is not repeated. */
function Body(props: { id: string }) {
  note("body log " + untrack(() => props.id));
  const first = untrack(() => props.id);
  bumpSetups();
  let taps = 0;
  const seen: string[] = [];
  let picked: string | null = null;
  const [other, setOther] = createSignal(0);
  const counter = useCounter(10);
  const read = untrack(() => counter.count());
  const derived = () => `${props.id} ${counter.count()}`;
  const stable = useStable(props.id);
  const mode = useTvMode();
  const tv = untrack(() => mode());
  if (untrack(() => props.id) !== "") seen.push("if " + untrack(() => props.id));
  return <div class={styles.row}>
    <span id="frozen">{`${tick("body text")}${first} ${read} ${stable.name} ${stable.upper()} ${String(tv)}`}</span>
    <span id="live">{`${derived()} ${other()}`}</span>
    <span id="kept">{seen.join(", ")}</span>
    <span id="taps">{`${other() > 0 ? taps : 0}`}</span>
    <button id="tap" onClick={() => { if (picked !== null) note("picked " + picked); picked = "row"; taps += 1; seen.push("tap"); counter.add(); setOther(value => value + 1); }} />
    <For each={["row"]} keyed={item => item}>{item => {
      const at = untrack(() => `${item()} ${counter.count()}`);
      return <span id="row">{`${at} ${counter.count()}`}</span>;
    }}</For>
  </div>;
}

export default function Once() {
  const [id, setId] = createSignal("a");
  return <div class={styles.row}>
    <Body id={id()} />
    <span id="setups">{`${setups()}`}</span>
    <button id="rename" onClick={() => setId("b")} />
  </div>;
}

function Choice(props: { on: boolean }) {
  return untrack(() => props.on) ? <span id="choice">{String(1)}</span> : <span id="choice">{String(0)}</span>;
}

/** Solid evaluates what a component returns once, outside the markup. */
export function Root() {
  const [on, setOn] = createSignal(false);
  return <div class={styles.row}>
    <Choice on={on()} />
    <span id="on">{on() ? String(1) : String(0)}</span>
    <button id="flip" onClick={() => setOn(true)} />
  </div>;
}
