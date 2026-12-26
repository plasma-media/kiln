import { Show, VirtualList, createSignal } from "@plasma-media/kiln";
import s from "./Rootless.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f"];

// Components without an element of their own as items: the root inside takes what an item takes.
function Low(props: { id: string }) {
  return <Show when={props.id !== ""}><div id={"low-" + props.id} class={s.low} /></Show>;
}
function Half(props: { id: string }) {
  return <Show when={props.id !== ""}><div id={"half-" + props.id} class={s.half} /></Show>;
}
function Long(props: { id: string; on: boolean }) {
  return <Show when={props.on} fallback={<div class={s.low} />}><div id={"long-" + props.id} class={s.long} /></Show>;
}

export function Rootless() {
  const [on] = createSignal(true);
  return (
    <div class={s.screen}>
      <VirtualList id="box" direction="vertical" class={s.column} items={ITEMS} keyed={(item: string) => item} itemSize={60}>
        {item => <Low id={item()} />}
      </VirtualList>
      <VirtualList id="halves" direction="vertical" class={s.column} items={ITEMS} keyed={(item: string) => item} itemSize={60}>
        {item => <Half id={item()} />}
      </VirtualList>
      <VirtualList id="longs" direction="horizontal" class={s.row} items={ITEMS} keyed={(item: string) => item} itemSize={60}>
        {item => <Long id={item()} on={on()} />}
      </VirtualList>
    </div>
  );
}
