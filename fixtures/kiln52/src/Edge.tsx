import { createSignal, Show, VirtualList } from "@plasma-media/kiln";
import styles from "./Edge.module.css";

function Card(props: { id: string }) {
  return (
    <div id={props.id} class={styles.card}>
      <button id={props.id + "a"} class={styles.pick}>
        <span id={props.id + "dot"} class={styles.dot} />
      </button>
      <div id={props.id + "grow"} class={styles.grow} />
      <div id={props.id + "float"} class={styles.float} />
      <span id={props.id + "label"} class={styles.label}>{" "}</span>
      <input id={props.id + "field"} class={styles.field} value="" />
    </div>
  );
}

export function Edge() {
  const [shown, setShown] = createSignal(true);
  return (
    <div id="page" class={styles.page}>
      <Card id="x" />
      <Card id="y" />
      <div id="form" class={styles.form}>
        <input id="entry" class={styles.entry} value="" />
        <div id="flag" class={styles.flag} />
      </div>
      <Show when={shown()}>
        <div id="list" class={[styles.card, styles.leaving]}>
          <button id="listpick" class={styles.pick} />
          <VirtualList direction="horizontal" class={styles.list} items={["p", "q"]} keyed={(item: string) => item} itemSize={40}>
            {item => <button id={"cell" + item()} class={styles.cell} />}
          </VirtualList>
        </div>
      </Show>
      <button id="drop" class={styles.pick} onClick={() => setShown(!shown())} />
    </div>
  );
}
