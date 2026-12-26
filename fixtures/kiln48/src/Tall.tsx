import { VirtualList } from "@plasma-media/kiln";
import s from "./Tall.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function Tall() {
  return (
    <div class={s.screen}>
      <VirtualList id="l0" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"full-" + item()} class={s.full}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l1" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"half-" + item()} class={s.half}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l2" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"auto-" + item()} class={s.auto}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l3" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"fixed-" + item()} class={s.fixed}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l4" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"wide-" + item()} class={s.wide}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l5" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"margin-" + item()} class={s.margin}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l6" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"padded-" + item()} class={s.padded}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l7" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <div id={"grown-" + item()} class={s.grown}><div class={s.inner} /></div>}
      </VirtualList>
    </div>
  );
}
