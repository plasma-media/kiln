import { VirtualList, createSignal } from "@plasma-media/kiln";
import styles from "./Fill.module.css";

type Item = { id: string; label: string; index: number };

export function Fill() {
  const [items] = createSignal<Item[]>(Array.from({ length: 40 }, (_, i) => ({ id: "n" + String(i), label: "n" + String(i), index: i })));
  return <div class={styles.screen}>
    <div class={styles.head}><h1>{String(items().length)}</h1></div>
    <div class={styles.body}>
      <VirtualList id="numbers" class={styles.list} items={items()} keyed={(item: Item) => item.id}>
        {item => <div class={styles.item}><span>{item().label}</span></div>}
      </VirtualList>
    </div>
    <span class={styles.foot}>{items().reduce((all, item) => all + item.index, 0) > 0 ? String(1) : String(0)}</span>
  </div>;
}
