import { For, Show, VirtualList, createSignal, type Children } from "@plasma-media/kiln";
import { importedFn as directFn, importedArrow as directArrow } from "../logic/kiln86Keys";
import { aliasedFn, importedArrow, importedFn, importedOptIndex, importedWithOpt, type Group, type Item } from "../logic/kiln86Re";
import s from "./Kiln86Main.module.css";

function modFn(item: Item): string {
  return item.id;
}
const modArrow = (item: Item): string => item.id;
const modNum = (item: Item): number => item.num;
const groupKey = (g: Group): string => g.gid;
const zeroArgKey = (): string => "only";
const KEYED_FALSE = false;
const KEYED_TRUE = true;
const EMPTY_LABEL = "empty-for";
const ACT_REORDER = "reorder";
const ACT_PREPEND = "prepend";
const ACT_REPLACE = "replace";
const ACT_DUP = "dup";
const ACT_TOGGLE = "toggle";

function fmtAt(title: string, idx: number): string {
  return title + "@" + String(idx);
}
function fmtRow(title: string, clicks: number, idx: number): string {
  return title + ":" + String(clicks) + "@" + String(idx);
}

function SlotBox(props: { children?: Children }) {
  return <div id="slot-box">{props.children}</div>;
}

function PropKeyList(props: { items: Item[]; keyOf: (item: Item) => string }) {
  return <div>
    <For each={props.items} keyed={props.keyOf}>{(item, idx) =>
      <p id={"prop-for-" + item().id}>{fmtAt(item().title, idx())}</p>
    }</For>
    <VirtualList class={s.list} items={props.items} keyed={props.keyOf} itemSize={24}>{(item, idx) =>
      <p id={"prop-vl-" + item().id} class={s.row}>{fmtAt(item().title, idx())}</p>
    }</VirtualList>
  </div>;
}

function StatefulRow(props: { prefix: string; item: Item; index: number; onFocused: (id: string) => void }) {
  const [clicks, setClicks] = createSignal(0);
  return <button
    id={props.prefix + props.item.id}
    class={s.row}
    onClick={() => setClicks(c => c + 1)}
    onFocus={() => props.onFocused(props.prefix + props.item.id)}
  >
    <span>{fmtRow(props.item.title, clicks(), props.index)}</span>
  </button>;
}

export function Kiln86Main() {
  const [rows, setRows] = createSignal<Item[]>([
    { id: "a", num: 10, title: "A" },
    { id: "b", num: 20, title: "B" },
  ]);
  const [single] = createSignal<Item[]>([{ id: "s", num: 1, title: "Single" }]);
  const [empty, setEmpty] = createSignal<Item[]>([]);
  const [shown, setShown] = createSignal(true);
  const [focused, setFocused] = createSignal("none");
  const [groups] = createSignal<Group[]>([
    { gid: "g1", items: [{ id: "x", num: 1, title: "X" }, { id: "y", num: 2, title: "Y" }] },
  ]);

  const localArrow = (item: Item): string => item.id;
  function localFn(item: Item): string {
    return item.id;
  }

  return <div class={s.root}>
    <span id="focused">{focused()}</span>
    <button id="act-reorder" onClick={() => setRows(xs => [xs[1], xs[0]])}><span>{ACT_REORDER}</span></button>
    <button id="act-prepend" onClick={() => setRows(xs => [{ id: "c", num: 30, title: "C" }, ...xs])}><span>{ACT_PREPEND}</span></button>
    <button id="act-replace" onClick={() => setRows(xs => xs.map(x => x.id === "a" ? { id: "a", num: 10, title: "A2" } : x))}><span>{ACT_REPLACE}</span></button>
    <button id="act-dup" onClick={() => setEmpty([{ id: "d", num: 1, title: "D1" }, { id: "d", num: 2, title: "D2" }])}><span>{ACT_DUP}</span></button>
    <button id="act-toggle-show" onClick={() => setShown(v => !v)}><span>{ACT_TOGGLE}</span></button>

    {/* Interactive row preservation with module function */}
    <For each={rows()} keyed={modFn}>{(item, idx) =>
      <StatefulRow prefix="row-" item={item()} index={idx()} onFocused={setFocused} />
    }</For>

    {/* Interactive row preservation with local function */}
    <For each={rows()} keyed={localFn}>{(item, idx) =>
      <StatefulRow prefix="lrow-" item={item()} index={idx()} onFocused={setFocused} />
    }</For>

    {/* Interactive row preservation with VirtualList + module function */}
    <VirtualList class={s.list} items={rows()} keyed={modFn} itemSize={24}>{(item, idx) =>
      <StatefulRow prefix="vrow-" item={item()} index={idx()} onFocused={setFocused} />
    }</VirtualList>

    {/* All selector forms in For */}
    <For each={rows()} keyed={modArrow}>{(item, idx) => <p id={"mod-arrow-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={modNum}>{(item, idx) => <p id={"mod-num-" + String(item().num)}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={localArrow}>{(item, idx) => <p id={"loc-arrow-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={directFn}>{(item, idx) => <p id={"imp-fn-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={directArrow}>{(item, idx) => <p id={"imp-arrow-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={importedFn}>{(item, idx) => <p id={"re-fn-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={aliasedFn}>{(item, idx) => <p id={"re-alias-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={importedArrow}>{(item, idx) => <p id={"re-arrow-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={importedWithOpt}>{(item, idx) => <p id={"re-opt-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={importedOptIndex}>{(item, idx) => <p id={"re-opt-idx-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={rows()} keyed={item => item.id}>{(item, idx) => <p id={"untyped-" + item().id}>{fmtAt(item().title, idx())}</p>}</For>
    <For each={single()} keyed={zeroArgKey}>{(item, idx) => <p id="zero-arg">{fmtAt(item().title, idx())}</p>}</For>

    {/* Prop function (For + VirtualList) */}
    <PropKeyList items={rows()} keyOf={modFn} />

    {/* VirtualList with remaining selector forms */}
    <VirtualList class={s.list} items={rows()} keyed={localFn} itemSize={24}>{(item, idx) => <p id={"vl-lfn-" + item().id} class={s.row}>{fmtAt(item().title, idx())}</p>}</VirtualList>
    <VirtualList class={s.list} items={rows()} keyed={localArrow} itemSize={24}>{(item, idx) => <p id={"vl-larrow-" + item().id} class={s.row}>{fmtAt(item().title, idx())}</p>}</VirtualList>
    <VirtualList class={s.list} items={rows()} keyed={importedWithOpt} itemSize={24}>{(item, idx) => <p id={"vl-opt-" + item().id} class={s.row}>{fmtAt(item().title, idx())}</p>}</VirtualList>
    <VirtualList class={s.list} items={rows()} keyed={modNum} itemSize={24}>{(item, idx) => <p id={"vl-num-" + String(item().num)} class={s.row}>{fmtAt(item().title, idx())}</p>}</VirtualList>
    <VirtualList class={s.list} items={rows()} keyed={item => item.id} itemSize={24}>{(item, idx) => <p id={"vl-untyped-" + item().id} class={s.row}>{fmtAt(item().title, idx())}</p>}</VirtualList>

    {/* Boolean & omitted keyed modes */}
    <For each={single()} keyed={true}>{(item, idx) => <p id="mode-true">{fmtAt(item.title, idx())}</p>}</For>
    <For each={single()} keyed>{(item, idx) => <p id="mode-bare">{fmtAt(item.title, idx())}</p>}</For>
    <For each={single()}>{(item, idx) => <p id="mode-omit">{fmtAt(item.title, idx())}</p>}</For>
    <For each={single()} keyed={KEYED_TRUE}>{(item, idx) => <p id="mode-const-true">{fmtAt(item.title, idx())}</p>}</For>
    <For each={single()} keyed={false}>{(item, idx) => <p id="mode-false">{fmtAt(item().title, idx)}</p>}</For>
    <For each={single()} keyed={KEYED_FALSE}>{(item, idx) => <p id="mode-const-false">{fmtAt(item().title, idx)}</p>}</For>

    {/* Nested For */}
    <For each={groups()} keyed={groupKey}>{group =>
      <For each={group().items} keyed={modFn}>{(item, idx) =>
        <p id={"nested-" + group().gid + "-" + item().id}>{fmtAt(item().title, idx())}</p>
      }</For>
    }</For>

    {/* Fallback on empty and duplicate key */}
    <For each={empty()} keyed={modFn} fallback={<p id="fb-for">{EMPTY_LABEL}</p>}>{item => <p id={"nonempty-" + item().id}>{item().title}</p>}</For>

    {/* For inside Show and slot */}
    <Show when={shown()}>
      <For each={single()} keyed={modFn}>{item => <p id="in-show">{item().title}</p>}</For>
    </Show>
    <SlotBox>
      <For each={single()} keyed={localFn}>{item => <p id="in-slot">{item().title}</p>}</For>
    </SlotBox>
  </div>;
}
