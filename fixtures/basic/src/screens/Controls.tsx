import styles from "./Controls.module.css";
import { FocusGroup, For, Match, Show, Switch, createEffect, createMemo, createSignal, flush, onCleanup, untrack } from "@plasma-media/kiln";
import { increment } from "../model/increment";
import { Label } from "./Label";

export function Controls(props: { label: string; image: string }) {
  const [count, setCount] = createSignal<number>(0);
  const [text, setText] = createSignal<string>("");
  const next = createMemo(() => increment(count()));
  const change = () => { setCount(value => increment(value)); flush(); };
  createEffect(() => count(), value => { untrack(() => value); });
  onCleanup(() => {});
  return <FocusGroup class={styles.root}>
    <Label label={props.label}><span>{next()}</span></Label>
    <button onClick={change}>{props.label}</button>
    <input value={text()} onInput={value => { setText(value); flush(); }} />
    <Switch fallback={<span>{props.label}</span>}>
      <Match when={count() === 1}><span>{count()}</span></Match>
      <Match when={count() === 2}><span>{next()}</span></Match>
    </Switch>
    <Show when={count() > 0} fallback={<span>{props.label}</span>}><span>{next()}</span></Show>
    <Show when={count()} keyed><div class={styles.layer}><img src={props.image} alt={props.label} /></div></Show>
    <div class={styles.scroller}>
      <For each={[1, 2]} keyed={item => item}>{item => <span>{item()}</span>}</For>
      <For each={[5, 6]}>{item => <span>{item}</span>}</For>
      <For each={[3, 4]} keyed={false}>{(item, index) => <span>{item() + index}</span>}</For>
    </div>
  </FocusGroup>;
}
