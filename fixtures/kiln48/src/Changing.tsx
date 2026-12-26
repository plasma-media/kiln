import { VirtualList, createSignal } from "@plasma-media/kiln";
import s from "./Changing.module.css";

const ALL = ["a", "b", "c", "d", "e", "f", "g", "h"];

export function Changing() {
  const [items, setItems] = createSignal(ALL.slice(0, 2));
  return (
    <div class={s.screen}>
      <button id="more" class={s.button} onClick={() => setItems(ALL)} />
      <button id="less" class={s.button} onClick={() => setItems(ALL.slice(0, 3))} />
      <div class={s.row}>
        <VirtualList id="box" direction="horizontal" class={s.list} items={items()} keyed={(item: string) => item} itemSize={156}>
          {item => <div id={item()} class={s.item}><div class={s.dot} /></div>}
        </VirtualList>
        <div id="after" class={s.after} />
      </div>
    </div>
  );
}
