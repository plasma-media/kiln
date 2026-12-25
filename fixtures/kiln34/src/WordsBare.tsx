import s from "./Words.module.css";

const w = { alone: "alone" };

/** Nothing inside takes the focus: the dialog itself does. */
export function WordsBare() {
  return <div><dialog class={s.dlg} aria-label={w.alone}><span class={s.line}>{w.alone}</span></dialog></div>;
}
