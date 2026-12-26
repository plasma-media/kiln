import { createSignal, VirtualList } from "@plasma-media/kiln";
import styles from "./Lazy.module.css";

export function Lazy() {
  const [on, setOn] = createSignal(false);
  return (
    <div id="page" class={styles.page}>
      <div class={[styles.card, { [styles.on]: on() }]}>
        <button id="pick" class={styles.pick} />
        <VirtualList direction="horizontal" class={styles.list} items={["p"]} keyed={(item: string) => item} itemSize={40}>
          {item => <div id={"cell" + item()} class={styles.cell} />}
        </VirtualList>
      </div>
      <button id="toggle" class={styles.pick} onClick={() => setOn(!on())} />
    </div>
  );
}
