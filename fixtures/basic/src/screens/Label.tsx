import styles from "./Label.module.css";
import { type Children } from "@plasma-media/kiln";

export function Label(props: { label: string; children?: Children }) {
  return <div class={styles.row}><span>{props.label}</span>{props.children}</div>;
}
