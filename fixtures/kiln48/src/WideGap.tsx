import { VirtualList } from "@plasma-media/kiln";
import s from "./WideGap.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function WideGap() {
  return (
    <div class={s.screen}>
      <VirtualList id="l0" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={156}>
        {item => <div id={"full-" + item()} class={s.full}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l1" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={156}>
        {item => <div id={"auto-" + item()} class={s.auto}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l2" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={156}>
        {item => <div id={"half-" + item()} class={s.half}><div class={s.inner} /></div>}
      </VirtualList>
      <VirtualList id="l3" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={156}>
        {item => <div id={"margin-" + item()} class={s.margin}><div class={s.inner} /></div>}
      </VirtualList>
    </div>
  );
}
