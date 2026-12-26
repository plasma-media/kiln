import { VirtualList } from "@plasma-media/kiln";
import s from "./ListPad.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function ListPad() {
  return (
    <div class={s.screen}>
      <VirtualList id="box" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={50}>
        {item => <div id={item()} class={s.row} />}
      </VirtualList>
    </div>
  );
}
