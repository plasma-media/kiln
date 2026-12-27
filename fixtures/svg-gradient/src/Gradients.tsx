import { createSignal, For, Show } from "@plasma-media/kiln";
import styles from "./Gradients.module.css";

/** A component with a gradient, shown twice: each takes its own colour. */
function Mark(props: { id: string }) {
  return <svg id={props.id} class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
    <defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="currentColor" /><stop offset="1" class={styles.to} /></linearGradient></defs>
    <rect width="10" height="10" fill="url(#g)" />
  </svg>;
}

export function Gradients(props: { label: string }) {
  const [theme, setTheme] = createSignal<"day" | "night">("day");
  return <div class={styles.page} data-theme={theme()}>
    <div class={styles.row}>
      <svg id="basic" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="down" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g" x2="0" y2="100%"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="slant" class={styles.w} viewBox="0 0 20 10" aria-hidden="true">
        <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="20" height="10" fill="url(#g)" />
      </svg>
      <svg id="user" class={styles.w} viewBox="0 0 20 10" aria-hidden="true">
        <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x2="20" y2="10"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="20" height="10" fill="url(#g)" />
      </svg>
      <svg id="percent" class={styles.w} viewBox="0 0 20 10" aria-hidden="true">
        <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="25%" x2="75%" y2="50%"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="20" height="10" fill="url(#g)" />
      </svg>
      <svg id="shifted" class={styles.s} viewBox="10 10 10 10" aria-hidden="true">
        <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="50%" x2="100%"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect x="10" y="10" width="10" height="10" fill="url(#g)" />
      </svg>
    </div>
    <div class={styles.row}>
      <svg id="none" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="one" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop offset="0.5" stop-color="#00ff00" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="falling" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop offset="0.6" stop-color="#ff0000" /><stop offset="0.3" stop-color="#0000ff" /><stop offset="1" stop-color="#00ff00" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="hard" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop offset="0.5" stop-color="#ff0000" /><stop offset="50%" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="outside" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop offset="-0.5" stop-color="#ff0000" /><stop offset="150%" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="inner" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop offset="0.3" stop-color="#ff0000" /><stop offset="0.7" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="point" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g" x1="0.5" y1="0.5" x2="0.5" y2="0.5"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="flat" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="#00ff00" /><path d="M0 5H10" fill="url(#g)" /><path d="M5 0V10" fill="url(#g)" />
      </svg>
    </div>
    <div class={styles.row}>
      <svg id="fade" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" stop-opacity="0" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="fadeRgba" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="rgba(0, 255, 0, 1)" /><stop offset="0.5" stop-color="rgba(255, 0, 0, 0.25)" /><stop offset="1" stop-color="transparent" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="alphas" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="5" fill="url(#g)" fill-opacity="0.5" /><rect y="5" width="10" height="5" fill="url(#g)" opacity="0.4" />
      </svg>
      <svg id="grouped" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><g opacity="0.5" fill="url(#g)"><rect width="8" height="8" /><rect x="2" y="2" width="8" height="8" /></g>
      </svg>
      <svg id="layered" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect x="1" y="1" width="8" height="8" fill="url(#g)" stroke="#00ff00" stroke-width="2" opacity="0.5" />
      </svg>
    </div>
    <div class={styles.row}>
      <svg id="curve" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><path d="M0 10C0 -2 10 -2 10 10Z" fill="url(#g)" />
      </svg>
      <svg id="arc" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><path d="M0 8A5 5 0 0 1 10 8Z" fill="url(#g)" />
      </svg>
      <svg id="round" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><circle cx="5" cy="5" r="5" fill="url(#g)" />
      </svg>
      <svg id="oval" class={styles.w} viewBox="0 0 20 10" aria-hidden="true">
        <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><ellipse cx="10" cy="5" rx="10" ry="4" fill="url(#g)" />
      </svg>
      <svg id="poly" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><polygon points="0,0 10,0 5,10" fill="url(#g)" /><polyline points="0,6 2,10 0,10" fill="url(#g)" />
      </svg>
      <svg id="each" class={styles.s} viewBox="0 0 10 10" aria-hidden="true" fill="url(#g)">
        <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><g><rect width="4" height="10" /><rect x="5" width="2" height="10" /><rect x="8" width="2" height="4" /></g>
      </svg>
    </div>
    <div class={styles.row}>
      <svg id="current" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="currentColor" /><stop offset="1" stop-color="currentColor" stop-opacity="0" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="token" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop class={styles.from} /><stop offset="1" class={styles.to} /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
      <svg id="over" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
        <defs><linearGradient id="g"><stop stop-color="#000000" stop-opacity="1" class={styles.over} /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs><rect width="10" height="10" fill="url(#g)" />
      </svg>
    </div>
    <div class={styles.row}>
      <For each={["item0", "item1"]}>{item =>
        <svg id={item} class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
          <defs><linearGradient id="g"><stop stop-color="#00ff00" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs>
          <rect width="10" height="10" fill="url(#g)" />
        </svg>
      }</For>
      <Show when={theme() === "night"} fallback={<svg id="day" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
          <defs><linearGradient id="g"><stop stop-color="#ff0000" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs>
          <rect width="10" height="10" fill="url(#g)" />
        </svg>}>
        <svg id="later" class={styles.s} viewBox="0 0 10 10" aria-hidden="true">
          <defs><linearGradient id="g"><stop stop-color="#00ff00" /><stop offset="1" stop-color="#0000ff" /></linearGradient></defs>
          <rect width="10" height="10" fill="url(#g)" />
        </svg>
      </Show>
    </div>
    <div class={styles.row}>
      <div class={styles.gone}><Mark id="hidden" /></div>
      <div class={styles.red}><Mark id="red" /></div>
      <div class={styles.green}><Mark id="green" /></div>
      <button id="focus" class={styles.button} aria-label={props.label}>
        <Mark id="focused" />
      </button>
      <button id="theme" class={styles.button} aria-label={props.label} onClick={() => setTheme("night")}>
        <Mark id="themed" />
      </button>
    </div>
  </div>;
}
