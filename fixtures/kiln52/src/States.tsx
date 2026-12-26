import { createSignal } from "@plasma-media/kiln";
import styles from "./States.module.css";

export function States() {
  const [off, setOff] = createSignal(false);
  return (
    <div id="page" class={styles.page}>
      <div class={styles.row}>
        <div id="c1" class={styles.card}>
          <button id="c1a" class={styles.btn} />
          <button id="c1b" class={styles.btn} />
          <div id="c1op" class={styles.op} />
          <div id="c1bg" class={styles.bg} />
          <div id="c1wide" class={styles.wide} />
          <div id="c1gone" class={styles.gone} />
          <div id="c1moved" class={styles.moved} />
          <svg id="c1ink" class={styles.ink} viewBox="0 0 10 10" aria-hidden="true"><rect width="10" height="10" fill="currentColor" /></svg>
        </div>
        <div id="c2" class={styles.card}>
          <button id="c2a" class={styles.btn} />
          <div class={styles.op} />
          <div class={styles.bg} />
          <div id="c2wide" class={styles.wide} />
          <svg class={styles.ink} viewBox="0 0 10 10" aria-hidden="true"><rect width="10" height="10" fill="currentColor" /></svg>
          <div class={styles.mq} />
        </div>
      </div>
      <div class={styles.row}>
        <button id="press" class={styles.press} disabled={off()}>
          <span id="mark" class={styles.mark} />
          <span class={styles.ring} />
          <span class={styles.off} />
        </button>
        <button id="toggle" class={styles.btn} onClick={() => setOff(!off())} />
        <button id="push" class={styles.push}>
          <span class={styles.dot} />
        </button>
        <div id="self" class={styles.self}>
          <button id="selfa" class={styles.btn} />
        </div>
      </div>
    </div>
  );
}
