import s from "./Words.module.css";

const w = { plain: "plain", nested: "nested", value: "value", hint: "hint", face: "face" };
const red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

/** A screen of a dialog alone, so its root takes no size; fields are its focusable content. */
export function Words() {
  return <div>
    <dialog class={s.dlg} aria-label={w.plain}>
      <span class={s.line}>{w.plain}</span>
      <div class={s.line}><span>{w.nested}</span></div>
      <input id="value" class={s.field} value={w.value} />
      <input id="hint" class={s.field} placeholder={w.hint} value="" />
      <img id="pic" class={s.pic} src={red} alt="" />
      <svg id="icon" class={s.pic} viewBox="0 0 24 24" aria-hidden="true"><path d="M0 0h24v24H0z" fill="#ff0000" /></svg>
      <span class={s.face}>{w.face}</span>
    </dialog>
  </div>;
}
