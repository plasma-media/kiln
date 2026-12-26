import s from "./Short.module.css";

export function Short() {
  return (
    <div class={s.screen}>
      <div id="box" class={s.scroll}>
      <div id="r0" class={s.row} />
      <div id="r1" class={s.row} />
      </div>
    </div>
  );
}
