import { VirtualList } from "@plasma-media/kiln";
import s from "./ListPadX.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function ListPadX() {
  return (
    <div class={s.screen}>
      <VirtualList id="box" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={100}>
        {item => <div id={item()} class={s.row} />}
      </VirtualList>
    </div>
  );
}
