import { FocusGroup, For, VirtualList } from "@plasma-media/kiln";

import styles from "./Reveal.module.css";

const ROWS = ["r0", "r1", "r2", "r3", "r4", "r5"];

export default function Reveal() {
  return <div class={styles.screen}>
    <For each={ROWS} keyed={(row: string) => row}>
      {(row, index) => (
        <FocusGroup
          id={`group-${row()}`}
          targets={[row()]}
          initialFocus={index() === 0 ? row() : undefined}
          up={index() > 0 ? `group-${ROWS[index() - 1]}` : undefined}
          down={index() < ROWS.length - 1 ? `group-${ROWS[index() + 1]}` : undefined}
          outerListId="rows"
          outerKey={row()}
        />
      )}
    </For>
    <VirtualList id="rows" class={styles.rows} items={ROWS} keyed={(row: string) => row} estimatedItemSize={340}>
      {row => <div class={styles.item}><button id={row()} class={styles.card} aria-label={row()} /></div>}
    </VirtualList>
  </div>;
}
