import { Errored, For, Show, createEffect, createMemo, createSignal, onCleanup, untrack, type ElementRef } from "@plasma-media/kiln";
import { mark } from "../state/audit85";
import { failsOnce, keep, step } from "../state/keepAudit";
import s from "./Audit.module.css";

function Life(props: { id: string; tick: number }) {
  const id = untrack(() => props.id);
  step(id, "setup");
  const box = { list: [0] };
  const read = () => String(box.list.length);
  const memo = createMemo(() => { step(id, "memo"); return read(); });
  createEffect(() => read(), () => { step(id, "effect"); });
  onCleanup(() => step(id, "cleanup"));
  return <div class={s.column}>
    <span>{mark(id + ".body") + String(props.tick) + memo()}</span>
    <button id={id + "-mutate"} class={s.small} ref={(_element: ElementRef) => step(id, "ref")} onClick={() => {
      box.list.push(1);
      mark(id + ".n." + String(box.list.length));
    }} />
    <button id={id + "-probe"} class={s.small} onClick={() => keep(id, read)} />
  </div>;
}

function Boom() {
  step("boom", "setup");
  const box = { list: [0] };
  const read = () => String(box.list.length);
  onCleanup(() => step("boom", "cleanup"));
  createEffect(() => read(), () => { step("boom", "effect"); });
  const bad = createMemo(() => { if (failsOnce()) throw new Error("boom"); return ""; });
  return <div class={s.column}><span>{bad()}</span><button id="boom-probe" class={s.small} onClick={() => keep("boom", read)} /></div>;
}

export function LifeAudit() {
  const [tick, setTick] = createSignal(0);
  const [shown, setShown] = createSignal(true);
  const [items, setItems] = createSignal(["x", "y"]);
  return <div id="life" class={s.column}>
    <button id="change" class={s.small} onClick={() => setTick(tick() + 1)} />
    <button id="toggle" class={s.small} onClick={() => setShown(!shown())} />
    <button id="reorder" class={s.small} onClick={() => setItems(["y", "x"])} />
    <Show when={shown()}><Life id={String("shown")} tick={tick()} /></Show>
    <For each={items()} keyed={(value: string) => value}>{item => <Life id={item()} tick={tick()} />}</For>
    <Errored fallback={(_error: unknown, reset: () => void) => <button id="reset" class={s.small} onClick={() => reset()} />}>
      <Boom />
    </Errored>
  </div>;
}
