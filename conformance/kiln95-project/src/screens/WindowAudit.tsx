import { Show, VirtualList, createEffect, createSignal, onCleanup } from "@plasma-media/kiln";
import { mark } from "../state/log";
import s from "./Window.module.css";

interface Entry { id: string; title: string }
const many: Entry[] = Array.from({ length: 2000 }, (_, i) => ({ id: "n" + String(i), title: "N" + String(i) }));
const entryKey = (entry: Entry) => entry.id;

function Card(props: { list: string; entry: Entry; index: number; tall: boolean }) {
  createEffect(() => props.entry.title, title => { mark("effect." + props.entry.id + "=" + title); });
  onCleanup(() => { mark("cleanup." + props.entry.id); });
  return <button id={props.list + "-" + props.entry.id} class={[s.card, { [s.tall]: props.tall }]}>
    <span>{mark("title." + props.entry.id) + props.entry.title}</span>
    <span>{mark("index." + props.entry.id) + String(props.index)}</span>
  </button>;
}

export function WindowAudit() {
  const [items, setItems] = createSignal(many);
  const [grown, setGrown] = createSignal("");
  const [reach, setReach] = createSignal(false);
  const renamed = (id: string) => items().map(item => item.id === id ? { id, title: item.title + "!" } : item);
  return <div class={s.column}>
    <div class={s.bar}>
      <button id="insert" class={s.button} onClick={() => setItems([items()[0], { id: "x", title: "X" }, ...items().slice(1)])} />
      <button id="swap" class={s.button} onClick={() => setItems([items()[0], items()[2], items()[1], ...items().slice(3)])} />
      <button id="drop" class={s.button} onClick={() => setItems(items().filter(item => item.id !== "n1"))} />
      <button id="rename" class={s.button} onClick={() => setItems(renamed("n1"))} />
      <button id="same" class={s.button} onClick={() => setItems([...items()])} />
      <button id="grow" class={s.button} onClick={() => setGrown("n0")} />
      <button id="reach" class={s.button} onClick={() => setReach(true)} />
    </div>
    <VirtualList id="window" class={s.list} items={items()} itemSize={32} overscan={0} keyed={entryKey}
      onVisibleKeys={keys => { mark("visible." + keys.join("-")); }}
      onAnchorChange={(key, offset) => { mark("anchor." + key + "." + String(offset)); }}
      onReachEnd={() => { mark("end"); }}>
      {(item, index) => <Card list="fixed" entry={item()} index={index()} tall={false} />}
    </VirtualList>
    <VirtualList id="measured" class={s.list} items={many} estimatedItemSize={32} overscan={0} keyed={entryKey}
      onVisibleKeys={keys => { mark("measured.visible." + keys.join("-")); }}>
      {(item, index) => <Card list="measured" entry={item()} index={index()} tall={grown() === item().id} />}
    </VirtualList>
    <Show when={reach()}>
      <VirtualList id="ending" class={s.list} items={many.slice(0, 20)} itemSize={32} overscan={3} prefetch={3} keyed={entryKey}
        onReachEnd={() => { mark("ending.end"); }}>
        {(item) => <div class={s.card}>{item().title}</div>}
      </VirtualList>
      <VirtualList id="plain" class={s.list} items={many.slice(0, 20)} keyed={entryKey}>
        {(item) => <div class={s.card}>{item().title}</div>}
      </VirtualList>
    </Show>
  </div>;
}
