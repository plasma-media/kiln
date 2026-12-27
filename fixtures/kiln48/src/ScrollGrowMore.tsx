import { For, createSignal } from "@plasma-media/kiln";
import s from "./ScrollGrowMore.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f"];

export function ScrollGrowMore() {
  const [long, setLong] = createSignal(false);
  return (
    <div class={s.screen}>
      <button id="toggle" class={s.button} onClick={() => setLong(!long())} />
      <div id="across" class={s.across}>
        <div class={s.side} />
        <div id="ac" class={s.grown}><div class={[s.text, { [s.wide]: long() }]} /></div>
      </div>
      <div class={s.row}>
        <div id="capped" class={[s.box, s.cap]}>
          <div id="cc" class={s.grown}><div class={[s.text, { [s.long]: long() }]} /></div>
        </div>
        <div id="floor" class={[s.box, s.floor]}>
          <div id="fc" class={s.grown}><div class={[s.text, { [s.long]: long() }]} /></div>
        </div>
        <div id="zero" class={[s.box, s.fixed]}>
          <div id="zc" class={s.zero}><div id="zt" class={[s.text, { [s.long]: long() }]} /></div>
        </div>
        <div class={s.outer}>
          <div class={s.head} />
          <div class={s.fill}>
            <div id="inner" class={s.inner}>
              <div id="ic" class={s.grown}><div class={[s.text, { [s.long]: long() }]} /></div>
            </div>
          </div>
        </div>
        <div id="focus" class={[s.box, s.fixed]}>
          <div id="gc" class={s.grown}>
            <For each={ITEMS} keyed={(item: string) => item}>{item => <button id={"f" + item()} class={s.item} />}</For>
          </div>
          <button id="last" class={s.item} />
        </div>
      </div>
    </div>
  );
}
