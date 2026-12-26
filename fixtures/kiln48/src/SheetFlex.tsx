import { For, Show, createSignal, type Children } from "@plasma-media/kiln";
import s from "./SheetFlex.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

function Panel(props: { horizontal: boolean; capped: boolean; basis: number; children?: Children }) {
  return (
    <div id="sheet" class={[s.sheet, { [s.horizontal]: props.horizontal, [s.cap]: props.capped && !props.horizontal, [s.capWidth]: props.capped && props.horizontal }]}>
      <div id="header" class={s.header} />
      <Show when={props.horizontal} fallback={
        <div id="box" class={[s.body, s.down, { [s.zero]: props.basis === 1, [s.auto]: props.basis === 2 }]}>
          {props.children}
        </div>
      }>
        <div id="box" class={[s.body, s.across, { [s.zero]: props.basis === 1, [s.auto]: props.basis === 2 }]}>
          {props.children}
        </div>
      </Show>
    </div>
  );
}

export function SheetFlex() {
  const [count, setCount] = createSignal(2);
  const [horizontal, setHorizontal] = createSignal(false);
  const [capped, setCapped] = createSignal(false);
  const [basis, setBasis] = createSignal(0);
  return (
    <div class={s.screen}>
      <div class={s.controls}>
        <button id="more" class={s.button} onClick={() => setCount(ITEMS.length)} />
        <button id="less" class={s.button} onClick={() => setCount(2)} />
        <button id="cap" class={s.button} onClick={() => setCapped(true)} />
        <button id="zero" class={s.button} onClick={() => setBasis(1)} />
        <button id="auto" class={s.button} onClick={() => setBasis(2)} />
        <button id="x" class={s.button} onClick={() => { setHorizontal(true); setCapped(false); setBasis(0); }} />
      </div>
      <dialog class={s.dialog}>
        <Panel horizontal={horizontal()} capped={capped()} basis={basis()}>
          <For each={ITEMS.slice(0, count())}>{item =>
            <button id={item} class={[s.item, { [s.wide]: horizontal() }]}>
              <span class={s.label}>{item}</span>
            </button>
          }</For>
        </Panel>
      </dialog>
    </div>
  );
}
