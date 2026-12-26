import { For } from "@plasma-media/kiln";
import styles from "./Shelf.module.css";

export function Shelf() {
  const items = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19"];
  return (
    <div id="page" class={styles.page}>
      <For each={items}>{item => (
        <div id={"card" + item} class={styles.card}>
          <button id={"pick" + item} class={styles.pick} />
          <button id={"mark" + item} class={styles.mark} />
          <div id={"fade" + item} class={styles.fade} />
        </div>
      )}</For>
    </div>
  );
}
