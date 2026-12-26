import styles from "./Ink.module.css";

export function Ink() {
  return (
    <div id="page" class={styles.page}>
      <div class={styles.card}>
        <button id="pick" class={styles.pick} />
        <span id="label" class={styles.label}>{888888}</span>
      </div>
      <button id="away" class={styles.pick} />
    </div>
  );
}
