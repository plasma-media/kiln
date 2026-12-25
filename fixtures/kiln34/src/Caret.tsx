import s from "./Caret.module.css";

const w = { plain: "plain", red: "red", token: "token", clear: "clear", inherited: "inherited", current: "current", auto: "auto", state: "state", moving: "moving", typed: "typed" };

/** The caret of an empty field is the only thing it draws over its background. */
export function Caret() {
  return <div class={s.col}>
    <input id="plain" class={s.in} value="" aria-label={w.plain} />
    <input id="red" class={[s.in, s.red]} value="" aria-label={w.red} />
    <input id="token" class={[s.in, s.token]} value="" aria-label={w.token} />
    <input id="clear" class={[s.in, s.clear]} value="" aria-label={w.clear} />
    <div class={s.group}>
      <input id="inherited" class={s.in} value="" aria-label={w.inherited} />
      <input id="current" class={[s.in, s.current]} value="" aria-label={w.current} />
      <input id="auto" class={[s.in, s.auto]} value="" aria-label={w.auto} />
    </div>
    <input id="state" class={[s.in, s.state]} value="" aria-label={w.state} />
    <input id="moving" class={[s.in, s.moving]} value="" aria-label={w.moving} />
    <input id="typed" class={[s.in, s.typed]} value="" aria-label={w.typed} />
    <span class={s.tag}>{w.plain}</span>
  </div>;
}
