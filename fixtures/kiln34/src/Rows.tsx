import { VirtualList, createMemo } from "@plasma-media/kiln";
import { toRows } from "./data";
import type { Row } from "./types";
import styles from "./Rows.module.css";

function List(props: { rows: Row[] }) {
  return <div class={styles.screen}>
    <VirtualList id="rows" class={styles.rows} items={props.rows} keyed={(row: Row) => row.id} itemSize={160}>
      {row => <div class={styles.row}>
        <span>{row().title}</span>
        <VirtualList id={row().id} class={styles.cards} direction="horizontal" items={row().cards}
          keyed={card => card.id} itemSize={120}>
          {card => <button id={card().id} class={styles.card} aria-label={card().title}><span>{card().title}</span></button>}
        </VirtualList>
      </div>}
    </VirtualList>
  </div>;
}

export function Rows() {
  const rows = createMemo<Row[]>(() => toRows(["a", "b"]));
  return <div><List rows={rows()} /></div>;
}
