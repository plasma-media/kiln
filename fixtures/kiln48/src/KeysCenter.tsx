import { VirtualList } from "@plasma-media/kiln";
import s from "./KeysCenter.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function KeysCenter() {
  return (
    <div class={s.screen}>
      <VirtualList id="box" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={156}>
        {item => <div class={s.item}><button id={item()} class={s.button} /></div>}
      </VirtualList>
    </div>
  );
}
