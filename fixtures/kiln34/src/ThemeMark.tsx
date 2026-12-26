import styles from "./ThemeMark.module.css";

export function ThemeMark(props: { label: string }) {
  return (
    <div class={styles.wrap} aria-label={props.label}>
      <svg class={styles.mark} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="0" y="0" width="24" height="24" />
      </svg>
    </div>
  );
}
