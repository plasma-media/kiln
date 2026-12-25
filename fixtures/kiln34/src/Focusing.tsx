import { createSignal, type ElementRef, FocusGroup } from "@plasma-media/kiln";
import s from "./Focusing.module.css";

const w = { a: "after a", b: "after b", off: "after off", go: "go" };

/** `onFocus`, `onBlur` and the states of `<input>`: the text beside a field shows its width. */
export function Focusing() {
  const [log, setLog] = createSignal("-");
  const add = (entry: string) => setLog(value => value + " " + entry);
  let second: ElementRef | null = null;
  return <div class={s.col} ref={box => box.focus()}>
    <FocusGroup id="fields" class={s.col} targets={["a", "b"]}>
      <div class={s.row}><input id="a" class={s.in} value="" aria-label={w.a} onFocus={() => add("fa")} onBlur={() => add("ba")} /><span class={s.tag}>{w.a}</span></div>
      <div class={s.row}><input id="b" ref={element => { second = element; }} class={s.in} value="" aria-label={w.b} onFocus={() => add("fb")} onBlur={() => add("bb")} /><span class={s.tag}>{w.b}</span></div>
    </FocusGroup>
    <div class={s.row}><input class={s.in} disabled value="" aria-label={w.off} /><span class={s.tag}>{w.off}</span></div>
    <span class={s.tag}>{log()}</span>
    <button id="go" class={s.tag} onClick={() => second?.focus()}><span>{w.go}</span></button>
  </div>;
}
