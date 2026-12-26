import { VirtualList } from "@plasma-media/kiln";
import { Card } from "./Card";
import s from "./Parts.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function Parts() {
  return (
    <div class={s.screen}>
      <VirtualList id="l0" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item} itemSize={156}>
        {item => <Card id={"card-" + item()} />}
      </VirtualList>
      <VirtualList id="l1" direction="vertical" class={s.column} items={ITEMS} keyed={(item: string) => item} itemSize={90}>
        {item => <Card id={"tall-" + item()} />}
      </VirtualList>
    </div>
  );
}
