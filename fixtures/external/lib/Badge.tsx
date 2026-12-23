import { outer } from "./fav";
import styles from "./Badge.module.css";

export function Badge(props: { caption: string }) {
  return <div class={styles.badge}><span>{props.caption + outer()}</span></div>;
}
