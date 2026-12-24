import { createSignal, useTranslation } from "@plasma-media/kiln";
import styles from "./Details.module.css";

type Options = { format?: (value?: number) => string; suffix: (text?: string) => string };

function useLabel(prefix: string) {
  const label = (n = 1, unit?: string) => prefix + String(n) + (unit ?? "");
  return { label };
}

function Meta(props: { fmt: (n?: number) => string; options: Options; onPlay?: (from?: number) => void }) {
  return <div class={styles.line}>
    <span>{props.fmt()}</span>
    <span>{props.fmt(5)}</span>
    <span>{props.options.format?.() ?? String(0)}</span>
    <span>{props.options.suffix()}</span>
    <button id="play" class={styles.button} onClick={() => props.onPlay?.()}><span>{props.fmt(2)}</span></button>
  </div>;
}

export function Details() {
  const { t } = useTranslation("app");
  const [played, setPlayed] = createSignal(0);
  const hook = useLabel("h");
  const pad = (n: number, width: number = 2) => String(n) + "/" + String(width);
  return <div class={styles.screen}>
    <h1>{t("play")}</h1>
    <Meta fmt={(n = 7) => "f" + String(n)} options={{ suffix: text => text ?? "s" }} onPlay={from => setPlayed(from ?? 1)} />
    <span>{hook.label()}</span>
    <span>{hook.label(3, "x")}</span>
    <span>{pad(1)}</span>
    <span>{String(played())}</span>
  </div>;
}
