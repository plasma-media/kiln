import { For, VirtualList, createSignal } from "@plasma-media/kiln";
import { mark, moduleValue, rootMode, setModuleValue } from "../state/audit85";
import s from "./Audit.module.css";

interface Entry { id: string; title: string }
interface Shelf { id: string; cards: readonly Entry[] }
const first: Entry = { id: "a", title: "A" };
const second: Entry = { id: "b", title: "B" };
const third: Entry = { id: "c", title: "C" };
const added: Entry = { id: "d", title: "D" };
const initial = [first, second, third];
const shelfB: Shelf = { id: "y", cards: [third, added] };
const initialShelves: Shelf[] = [{ id: "x", cards: [first, second] }, shelfB];
const entryKey = (entry: Entry) => entry.id;
const shelfKey = (entry: Shelf) => entry.id;

function AuditCard(props: {
  name: string; entry: Entry; index: number; title?: string; caption?: string; progress?: number;
  onPress?: () => void; onFocusChange?: (value: boolean) => void;
}) {
  const name = () => props.name;
  return <button id={name() + "-" + props.entry.id} class={[s.item, { [s.on]: (props.progress ?? 0) > 0 }]}
    aria-label={props.title ?? props.entry.title} onClick={() => props.onPress?.()}>
    <span>{mark("list." + name() + ".title." + props.entry.id) + props.entry.title}</span>
    <span>{mark("list." + name() + ".index." + props.entry.id) + String(props.index)}</span>
    <span>{props.entry.id === "b" ? mark("list." + name() + ".signal") + String(moduleValue()) : props.caption ?? ""}</span>
  </button>;
}

function AuditShelf(props: { shelf: Shelf; name: string; virtual: boolean }) {
  return <div class={s.column}>
    <span>{mark("list.shelf." + props.name + "." + props.shelf.id) + props.shelf.id}</span>
    {props.virtual
      ? <VirtualList items={props.shelf.cards} keyed={entryKey} direction="horizontal" class={s.strip} itemSize={120}>
          {(item, index) => <AuditCard name={props.name + props.shelf.id} entry={item()} index={index()} />}
        </VirtualList>
      : <For each={props.shelf.cards} keyed={(entry: Entry) => entry.id}>
          {(item, index) => <AuditCard name={props.name + props.shelf.id} entry={item()} index={index()} />}
        </For>}
  </div>;
}

export function ListAudit() {
  const [items, setItems] = createSignal(initial);
  return <div class={[s.column, { [s.on]: rootMode() && mark("list.root-class") === "" && (items().length > 3 || moduleValue() > 0) }]}>
    <div class={s.bar}>
      <button id="replace" class={s.small} onClick={() => setItems([first, { id: "b", title: "B changed" }, third])} />
      <button id="end" class={s.small} onClick={() => setItems([...items(), added])} />
      <button id="start" class={s.small} onClick={() => setItems([added, ...items()])} />
      <button id="remove" class={s.small} onClick={() => setItems([first, third])} />
      <button id="same" class={s.small} onClick={() => setItems([...items()])} />
      <button id="copies" class={s.small} onClick={() => setItems(items().map(item => ({ id: item.id, title: item.title })))} />
      <button id="module" class={s.small} onClick={() => setModuleValue(value => value + 1)} />
    </div>
    <div class={s.bar}>
      <div class={s.column}><For each={items()} keyed={(entry: Entry) => entry.id}>
        {(item, index) => <AuditCard name="for" entry={item()} index={index()} />}
      </For></div>
      <VirtualList id="list" class={s.list} items={items()} itemSize={32} overscan={0}
        keyed={item => mark("list.keyed") + item.id} onVisibleKeys={keys => { mark("list.visible." + keys.join("-")); }}>
        {(item, index) => <AuditCard name="virtual" entry={item()} index={index()} />}
      </VirtualList>
    </div>
  </div>;
}

export function ShelfAudit() {
  const [shelves, setShelves] = createSignal(initialShelves);
  return <div class={[s.column, { [s.on]: rootMode() && mark("list.shelf-root") === "" && shelves().length > 0 }]}>
    <button id="arrive" class={s.small} onClick={() => setShelves([{ id: "x", cards: [first, added] }, shelfB])} />
    <div class={s.bar}>
      <div class={s.column}><For each={shelves()} keyed={(entry: Shelf) => entry.id}>
        {shelf => <AuditShelf shelf={shelf()} name="shelves-for" virtual={false} />}
      </For></div>
      <VirtualList id="shelves" class={s.list} items={shelves()} itemSize={62} keyed={shelfKey}>
        {shelf => <AuditShelf shelf={shelf()} name="shelves-virtual" virtual={true} />}
      </VirtualList>
    </div>
  </div>;
}

export function ScrollAudit() {
  return <div class={s.column}>
    <VirtualList id="scroll" class={s.scroll} items={initial} itemSize={32} overscan={0} keyed={entryKey}
      onVisibleKeys={keys => { mark("list.scroll.visible." + keys.join("-")); }}>
      {(item, index) => <AuditCard name="scroll" entry={item()} index={index()} />}
    </VirtualList>
  </div>;
}
