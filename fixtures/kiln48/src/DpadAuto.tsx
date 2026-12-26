import { FocusGroup, Show, VirtualList } from "@plasma-media/kiln";
import s from "./DpadAuto.module.css";

const ITEMS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

export function DpadAuto() {
  return (
    <div class={s.screen}>
      <FocusGroup id="row" kind="shelf" targets={ITEMS} listId="box" initialFocus="a" />
      <VirtualList id="box" direction="horizontal" class={s.list} items={ITEMS} keyed={(item: string) => item}>
        {item => (
          <div class={s.item}>
            <Show when={item() < "e" || item() > "h"} fallback={<div class={s.wide}><button id={item()} class={s.button} /></div>}>
              <div class={s.thin}><button id={item()} class={s.button} /></div>
            </Show>
          </div>
        )}
      </VirtualList>
    </div>
  );
}
