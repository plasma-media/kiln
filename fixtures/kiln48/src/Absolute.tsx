import s from "./Absolute.module.css";

export function Absolute() {
  return (
    <div class={s.screen}>
      <div id="box" class={s.scroll}>
      <div id="r0" class={s.row} />
      <div id="r1" class={s.row} />
      <div id="r2" class={s.row} />
      <div id="r3" class={s.row} />
      <div id="r4" class={s.row} />
      <div id="r5" class={s.row} />
      <div id="r6" class={s.row} />
      <div id="r7" class={s.row} />
      <div id="t" class={s.top} />
      <div id="b" class={s.bottom} />
      </div>
    </div>
  );
}
