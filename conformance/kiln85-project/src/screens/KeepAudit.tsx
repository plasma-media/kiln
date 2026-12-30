import {
  For, VirtualList, createContext, createMemo, createSignal, onCleanup, untrack, useContext, type Children, type ElementRef,
} from "@plasma-media/kiln";
import { mark } from "../state/audit85";
import { keep } from "../state/keepAudit";
import s from "./Audit.module.css";

const Box96 = createContext({ list: [-1], text: "none" });

function useBox() {
  return { list: [0] };
}

function useReader(read: () => string) {
  return () => "hook:" + read();
}

function useStore(read: () => string) {
  const [extra] = createSignal("s");
  const seen = [0];
  const shape = { text: "t" };
  const view = () => extra() + shape.text + read();
  return { seen, view };
}

function useCounter() {
  let count = 0;
  return { add: () => { count = count + 1; return count; } };
}

function Consumer(props: { id: string }) {
  const given = useContext(Box96);
  return <button class={s.small} onClick={() => { given.list.push(1); mark(props.id + ".context." + String(given.list.length)); }} />;
}

function Holder(props: { children?: Children }) {
  return <div class={s.column}>{props.children}</div>;
}

function Keeper(props: { id: string; tick: number; label: string; act: () => string }) {
  mark(untrack(() => props.id) + ".setup");
  const [count, setCount] = createSignal(0);
  const object = { list: [0], text: "o" };
  const nested = { inner: { list: [0] } };
  const plain = { text: "p" };
  const own = untrack(() => props.id);
  const chosen = own !== "" ? { list: [0] } : { list: [1] };
  const array = [0];
  const table = new Map<string, number>();
  const hooked = useBox();
  const counter = useCounter();
  const store = useStore(() => String(count()));
  function same<T>(value: T): T { return value; }
  const generic = () => same(one());
  const viewed = () => store.view();
  const pick = own !== "" ? () => one() : () => "none";
  const one = () => String(object.list.length) + plain.text + ":" + props.label + ":" + String(count());
  const two = () => one();
  const three = () => two();
  function declared(): string { return three(); }
  const even = (n: number): boolean => n === 0 ? true : odd(n - 1);
  const odd = (n: number): boolean => n === 0 ? false : even(n - 1);
  const parity = () => String(even(4)) + one();
  const recurse = (n: number): string => n > 0 ? recurse(n - 1) : one();
  const recursed = () => recurse(2);
  const reader = useReader(one);
  const memo = createMemo(() => one());
  const ahead = () => total();
  const total = createMemo(() => one());
  let writes = 0;
  const snapshot = writes;
  const taken = untrack(() => props.label);
  const spread = { ...plain };
  const late = () => String(snapshot) + ":" + taken + ":" + String(writes) + ":" + spread.text + String(object.list.length);
  onCleanup(() => mark(props.id + ".cleanup"));
  return <div class={s.column}>
    <span>{mark(props.id + ".body") + String(props.tick)}</span>
    <button id={props.id + "-mutate"} class={s.small} ref={(_element: ElementRef) => { mark(props.id + ".ref." + String(object.list.length)); }}
      onClick={() => {
        setCount(count() + 1);
        writes = writes + 1;
        object.list.push(1);
        nested.inner.list.push(1);
        chosen.list.push(1);
        array.push(1);
        table.set("k", (table.get("k") ?? 0) + 1);
        hooked.list.push(1);
        mark(props.id + ".object." + String(object.list.length));
        mark(props.id + ".nested." + String(nested.inner.list.length));
        mark(props.id + ".chosen." + String(chosen.list.length));
        mark(props.id + ".array." + String(array.length));
        mark(props.id + ".map." + String(table.get("k")));
        mark(props.id + ".hook-object." + String(hooked.list.length));
        store.seen.push(1);
        mark(props.id + ".store." + String(store.seen.length));
        mark(props.id + ".counter." + String(counter.add()));
      }} />
    <button id={props.id + "-probe"} class={s.small} onClick={() => {
      keep(props.id + ".one", one);
      keep(props.id + ".two", two);
      keep(props.id + ".three", three);
      keep(props.id + ".declared", declared);
      keep(props.id + ".parity", parity);
      keep(props.id + ".recursed", recursed);
      keep(props.id + ".reader", reader);
      keep(props.id + ".memo", memo);
      keep(props.id + ".ahead", ahead);
      keep(props.id + ".act", props.act);
      keep(props.id + ".generic", generic);
      keep(props.id + ".viewed", viewed);
      keep(props.id + ".view", store.view);
      keep(props.id + ".pick", pick);
      keep(props.id + ".late", late);
    }} />
    <Box96 value={object}><Consumer id={props.id} /></Box96>
  </div>;
}

export function KeepAudit() {
  const [tick, setTick] = createSignal(0);
  const act = () => "act" + String(tick());
  return <div id="keep" class={s.column}>
    <button id="change" class={s.small} onClick={() => setTick(tick() + 1)} />
    <Keeper id={String("plain")} tick={tick()} label={String("l") + String(tick())} act={act} />
    <Holder><Keeper id={String("slot")} tick={tick()} label={String("l") + String(tick())} act={act} /></Holder>
    <For each={[String("row")]}>{item => <Keeper id={item} tick={tick()} label={String("l") + String(tick())} act={act} />}</For>
    <VirtualList class={s.strip} direction="horizontal" items={[String("cell")]} itemSize={64} keyed={value => value}>
      {item => <Keeper id={item()} tick={tick()} label={String("l") + String(tick())} act={act} />}
    </VirtualList>
  </div>;
}
