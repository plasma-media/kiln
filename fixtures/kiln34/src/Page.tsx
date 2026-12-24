import { VirtualList } from "@plasma-media/kiln";
import { toRows } from "./data";
import type { Card } from "./types";
import styles from "./Page.module.css";

export function Page() {
  const cards: Card[] = toRows(["p", "q"]).flatMap(row => row.cards.map(card => ({ id: card.id, title: card.title, note: "+" })));
  return <div class={styles.page}>
    <div class={styles.intro}><h1>{String(cards.length)}</h1></div>
    <VirtualList id="page" class={styles.list} items={cards} keyed={(card: Card) => card.id}>
      {card => <div class={styles.item}><span>{card().title + (card().note ?? "")}</span></div>}
    </VirtualList>
  </div>;
}
