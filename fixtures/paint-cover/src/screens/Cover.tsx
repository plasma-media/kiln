import { Show } from "@plasma-media/kiln";
import styles from "./Cover.module.css";

export interface CoverProps {
  previous: string;
  current: string;
}

export function Cover(props: CoverProps) {
  return (
    <div class={styles.root}>
      <div class={styles.hero}>
        <Show when={props.previous.length > 0}>
          <img src={props.previous} alt="" class={styles.base} />
        </Show>
        <Show when={props.current} keyed={true}>
          {(url) => <img src={url} alt="" class={styles.current} />}
        </Show>
      </div>
      <div class={styles.scrimLeft} />
      <div class={styles.scrimBottom} />
    </div>
  );
}
