import styles from "./Kiln79.module.css";

export function Kiln79Card() {
  return <button class={styles.card} aria-label={String("Film")} onClick={() => undefined}>
    <div class={styles.art}><img class={styles.img} src={String("file:///kiln79-none.png")} alt={null} /></div>
    <span>{String("Film")}</span>
    <span>{String("1999")}</span>
  </button>;
}
