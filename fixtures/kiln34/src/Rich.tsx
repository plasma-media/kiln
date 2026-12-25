import { createSignal, Show, useTranslation } from "@plasma-media/kiln";
import styles from "./Rich.module.css";

export function Rich() {
  const { t } = useTranslation("app");
  const [pct, setPct] = createSignal(40);
  const [query, setQuery] = createSignal("");
  const [open, setOpen] = createSignal(false);
  return <div class={styles.page}>
    <h1 class={styles.heading}>{t("title")}</h1>
    <div class={styles.row}>
      <button id="bump" class={styles.playBtn} onClick={() => setPct(80)}>
        <svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true" ref={el => el.focus()}>
          <path d="M5 3l14 9-14 9z" fill="currentColor" />
        </svg>
        <span>{t("play")}</span>
      </button>
      <svg class={styles.badge} viewBox="0 0 24 24" role="img" aria-label={t("title")} fill="none" stroke="currentColor" stroke-width="2">
        <g stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12l3 3 5-6" />
        </g>
      </svg>
      <button id="openDlg" class={styles.playBtn} onClick={() => setOpen(true)}>
        <span>{t("name")}</span>
      </button>
    </div>
    <input class={styles.search} value={query()} placeholder={t("name")} onInput={setQuery} />
    <div class={styles.track}>
      <div id="bar" class={styles.bar} style={{ width: `${pct()}%`, height: "16px" }} />
    </div>
    <div class={styles.flexRow}>
      <div class={styles.fixedStub} />
      <div class={styles.flexGrow}>
        <div id="flexBar" class={styles.flexBar} style={{ width: `${pct()}%`, height: "12px" }} />
      </div>
    </div>
    <span id="pct">{pct()}</span>
    <Show when={open()}>
      <dialog class={styles.modal} aria-label={t("title")}>
        <span id="dlgFont" class={styles.dlgFont}>{t("title")}</span>
        <div id="dlgBar" class={styles.flexBar} style={{ width: `${pct()}%`, height: "12px" }} />
        <button id="dlgBump" class={styles.playBtn} onClick={() => setPct(80)}><span>{t("play")}</span></button>
      </dialog>
    </Show>
  </div>;
}
