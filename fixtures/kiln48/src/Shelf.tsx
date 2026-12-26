import { VirtualList } from "@plasma-media/kiln";
import s from "./Shelf.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function Shelf() {
  return (
    <div class={s.screen}>
      <VirtualList id="box" direction="vertical" class={s.column} items={ITEMS} keyed={(row: string) => row} itemSize={100}>
        {row => (
          <div class={s.shelf}>
            <VirtualList id={"row-" + row()} direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={120}>
              {item => <div id={row() + "-" + item()} class={s.item}><div class={s.dot} /></div>}
            </VirtualList>
          </div>
        )}
      </VirtualList>
    </div>
  );
}
