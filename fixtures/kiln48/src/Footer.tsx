import s from "./Footer.module.css";

export function Footer() {
  return (
    <div class={s.screen}>
      <div id="box" class={s.scroll}>
      <div id="r0" class={s.row} />
      <div id="r1" class={s.row} />
      <div id="r2" class={s.row} />
      <div id="r3" class={s.row} />
      <div id="r4" class={s.row} />
      <div id="r5" class={s.row} />
      <div id="f" class={s.footer} />
      </div>
    </div>
  );
}
