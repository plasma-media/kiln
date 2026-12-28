import { Show } from "@plasma-media/kiln";
import styles from "./Main.module.css";

export function Inner(props: { id?: string; focused?: (id: string) => void; group?: () => string | undefined }) {
  return (
    <button
      id={props.id}
      class={styles.box}
      aria-label={String(props.id ?? "x")}
      onClick={() => props.focused?.(props.id ?? "a")}
    >
      <Show when={props.group !== undefined}>
        <span id={props.id !== undefined ? `${props.id}-text` : undefined}>{props.group?.() ?? ""}</span>
      </Show>
    </button>
  );
}
