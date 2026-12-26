import { FocusGroup, VirtualList } from "@plasma-media/kiln";
import s from "./DpadColumn.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function DpadColumn() {
  return (
    <div class={s.screen}>
      <FocusGroup id="rows" kind="rail" targets={ITEMS} listId="box" initialFocus="a" />
      <VirtualList id="box" direction="vertical" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={130}>
        {item => <div class={s.item}><button id={item()} class={s.button} /></div>}
      </VirtualList>
    </div>
  );
}
