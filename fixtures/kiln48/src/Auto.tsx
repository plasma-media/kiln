import { VirtualList } from "@plasma-media/kiln";
import s from "./Auto.module.css";

const ITEMS = ["a", "b", "c"];

export function Auto() {
  return (
    <div class={s.screen}>
      <VirtualList id="box" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={100}>
        {item => <div id={item()} class={s.item} />}
      </VirtualList>
      <div id="after" class={s.after} />
    </div>
  );
}
