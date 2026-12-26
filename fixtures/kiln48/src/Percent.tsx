import s from "./Percent.module.css";

export function Percent() {
  return (
    <div class={s.screen}>
      <div id="box" class={s.scroll}>
      <div id="r0" class={s.half} />
      <div id="r1" class={s.full} />
      </div>
    </div>
  );
}
