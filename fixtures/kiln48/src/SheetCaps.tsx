import s from "./SheetFlex.module.css";

export function SheetCaps() {
  return (
    <div class={s.screen}>
      <dialog class={s.dialog}>
        <div id="outer" class={[s.sheet, s.cap]}>
          <div class={s.header} />
          <div id="outerBody" class={[s.body, s.down]}>
            <div id="inner" class={[s.sheet, s.innerCap]}>
              <div class={s.header} />
              <div id="box" class={[s.autoBody, s.down]}>
                <button id="a" class={s.item}><span class={s.label}>{String(1)}</span></button>
                <button id="b" class={s.item}><span class={s.label}>{String(2)}</span></button>
              </div>
            </div>
          </div>
        </div>
      </dialog>
    </div>
  );
}
