import { For, Match, Show, Switch, VirtualList, createMemo, createSignal, useTranslation } from "@plasma-media/kiln";
import { mark } from "../state/audit85";
import s from "./Audit.module.css";

// KILN-94: every kind of place which reads something has a signal of its own, so that a write shows
// what else runs with its reader. `boundary.still` reads nothing and counts the neighbours.

function Still(props: { name: string }) {
  return <span>{mark(props.name) + String("still")}</span>;
}

/** A component which reads its props: the class of its root and a text directly in it. */
function Held(props: { flag: boolean; value: number }) {
  return <div class={[s.column, { [s.on]: mark("held.class") === "" && props.flag }]}>
    <span>{mark("held.text") + String(props.value)}</span>
    {mark("held.loose") + String(props.value)}
    <span>{mark("held.still") + String("still")}</span>
    <Still name="held.child" />
  </div>;
}

export function BoundaryAudit() {
  const [root, setRoot] = createSignal(false);
  const [nested, setNested] = createSignal(false);
  const [loose, setLoose] = createSignal(0);
  const [text, setText] = createSignal(0);
  const [deep, setDeep] = createSignal(0);
  const [label, setLabel] = createSignal(0);
  const [key, setKey] = createSignal(0);
  const [flag, setFlag] = createSignal(false);
  const [value, setValue] = createSignal(0);
  const [source, setSource] = createSignal(1);
  const half = createMemo(() => Math.floor(source() / 2));
  const { t } = useTranslation("audit");
  return <div id="boundary-ready" class={[s.column, { [s.on]: mark("boundary.root-class") === "" && root() }]}>
    <div class={s.bar}>
      <button id="set-root" class={s.small} onClick={() => setRoot(true)} />
      <button id="set-nested" class={s.small} onClick={() => setNested(true)} />
      <button id="set-loose" class={s.small} onClick={() => setLoose(1)} />
      <button id="set-text" class={s.small} onClick={() => setText(1)} />
      <button id="set-deep" class={s.small} onClick={() => setDeep(1)} />
      <button id="set-label" class={s.small} onClick={() => setLabel(1)} />
      <button id="set-key" class={s.small} onClick={() => setKey(1)} />
      <button id="set-flag" class={s.small} onClick={() => setFlag(true)} />
      <button id="set-value" class={s.small} onClick={() => setValue(1)} />
      <button id="set-memo" class={s.small} onClick={() => setSource(2)} />
    </div>
    {mark("boundary.loose") + String(loose())}
    <span>{mark("boundary.text") + String(text())}</span>
    <span>{mark("boundary.memo") + String(half())}</span>
    <span>{mark("boundary.language") + t("title", { id: "1" })}</span>
    <span>{mark("boundary.still") + String("still")}</span>
    <div class={[s.column, { [s.on]: mark("boundary.nested-class") === "" && nested() }]}>
      <span>{mark("boundary.deep-text") + String(deep())}</span>
      <span>{mark("boundary.deep-still") + String("still")}</span>
    </div>
    <div class={s.column} aria-label={mark("boundary.label") + String("label ") + String(label())}>
      <span>{mark("boundary.label-inside") + String("inside")}</span>
    </div>
    <button class={s.small} id={mark("boundary.key") + String("key-") + String(key())} />
    <Held flag={flag()} value={value()} />
    <Still name="boundary.child" />
  </div>;
}

/** An item which holds a list of its own: a row. */
function Shelf(props: { name: string; value: number; on: boolean }) {
  return <div class={[s.column, { [s.on]: mark(props.name + ".class") === "" && props.on }]}>
    <span>{mark(props.name + ".title") + String(props.value)}</span>
    <For each={["q"]}>{item => <span>{mark(props.name + ".item") + item}</span>}</For>
    <span>{mark(props.name + ".still") + String("still")}</span>
  </div>;
}

/** An item without a list: a card, which takes no boundary of its own. */
function Card(props: { name: string; value: number }) {
  return <div class={s.column}>
    <span>{mark(props.name + ".title") + String(props.value)}</span>
    <span>{mark(props.name + ".still") + String("still")}</span>
  </div>;
}

/** A part of a card: its root is not the item, so it takes no frame. */
function Badge(props: { name: string; lit: boolean }) {
  return <div class={[s.column, { [s.on]: mark(props.name + ".badge-class") === "" && props.lit }]}>
    <span>{mark(props.name + ".badge-text") + String("badge")}</span>
  </div>;
}

/** A card whose root reads what changes: the one place of an item which takes a frame. */
function Tile(props: { name: string; lit: boolean }) {
  return <div class={[s.column, { [s.on]: mark(props.name + ".class") === "" && props.lit }]}>
    <span>{mark(props.name + ".title") + props.name}</span>
    <Badge name={props.name} lit={props.lit} />
  </div>;
}

export function BoundaryRows() {
  const [lit, setLit] = createSignal(false);
  const [value, setValue] = createSignal(0);
  const [on, setOn] = createSignal(false);
  return <div id="rows-ready" class={s.column}>
    <button id="set-rows-value" class={s.small} onClick={() => setValue(1)} />
    <button id="set-rows-on" class={s.small} onClick={() => setOn(true)} />
    <button id="set-rows-lit" class={s.small} onClick={() => setLit(true)} />
    <For each={["a"]}>{() => <Shelf name="for-row" value={value()} on={on()} />}</For>
    <VirtualList class={s.list} items={["a"]} itemSize={96} keyed={item => item}>
      {() => <Shelf name="virtual-row" value={value()} on={on()} />}
    </VirtualList>
    <For each={["a"]}>{() => <Card name="for-card" value={value()} />}</For>
    <VirtualList class={s.strip} direction="horizontal" items={["a"]} itemSize={96} keyed={item => item}>
      {() => <Card name="virtual-card" value={value()} />}
    </VirtualList>
    <For each={["a"]}>{() => <Tile name="for-tile" lit={lit()} />}</For>
    <VirtualList class={s.strip} direction="horizontal" items={["a"]} itemSize={96} keyed={item => item}>
      {() => <Tile name="virtual-tile" lit={lit()} />}
    </VirtualList>
  </div>;
}

/** KILN-99: the condition of a card which no call changes needs no scope. */
function Fixed(props: { shown: boolean; name: string }) {
  return <div class={s.column}>
    <Show when={props.shown}><span>{mark("condition.fixed") + String(props.name)}</span></Show>
  </div>;
}

/** A signal which only the condition reads: without a scope of its own the whole component would run. */
export function ConditionAudit() {
  const [shown, setShown] = createSignal(false);
  return <div id="boundary-ready" class={s.column}>
    <button id="set-shown" class={s.small} onClick={() => setShown(true)} />
    <span>{mark("condition.still") + String("still")}</span>
    <Show when={shown()}><span>{mark("condition.live") + String("live")}</span></Show>
    <Fixed shown={true} name="card" />
  </div>;
}

/** KILN-99: a branch without a scope of its own must not carry a read of its own to the body around. */
function Steady(props: { shown: boolean; mode: string }) {
  const [show, setShow] = createSignal(0);
  const [match, setMatch] = createSignal(0);
  const [choice, setChoice] = createSignal(0);
  const [nested, setNested] = createSignal(0);
  return <div id="boundary-ready" class={s.column}>
    <button id="set-show" class={s.small} onClick={() => setShow(1)} />
    <button id="set-match" class={s.small} onClick={() => setMatch(1)} />
    <button id="set-choice" class={s.small} onClick={() => setChoice(1)} />
    <button id="set-nested" class={s.small} onClick={() => setNested(1)} />
    <Show when={props.shown}><span>{mark("steady.show") + String(show())}</span></Show>
    <Switch><Match when={props.mode === "a"}><span>{mark("steady.match") + String(match())}</span></Match></Switch>
    <Show when={props.shown}>
      {1 > 0 ? <span>{mark("steady.choice") + String(choice())}</span> : <div />}
    </Show>
    <Show when={props.shown}>
      <div class={s.column}>
        <Show when={props.mode === "a"}><span>{mark("steady.nested") + String(nested())}</span></Show>
      </div>
    </Show>
  </div>;
}

export function SteadyAudit() {
  return <Steady shown={true} mode="a" />;
}

function ListedSteady(props: { shown: boolean; mode: string }) {
  const [show, setShow] = createSignal(0);
  const [match, setMatch] = createSignal(0);
  const [choice, setChoice] = createSignal(0);
  const [nested, setNested] = createSignal(0);
  return <div id="boundary-ready" class={s.column}>
    <button id="set-show" class={s.small} onClick={() => setShow(1)} />
    <button id="set-match" class={s.small} onClick={() => setMatch(1)} />
    <button id="set-choice" class={s.small} onClick={() => setChoice(1)} />
    <button id="set-nested" class={s.small} onClick={() => setNested(1)} />
    <Show when={props.shown}><span>{mark("listed.show") + String(show())}</span></Show>
    <Switch><Match when={props.mode === "a"}><span>{mark("listed.match") + String(match())}</span></Match></Switch>
    <Show when={props.shown}>
      {props.mode === "a" ? <span>{mark("listed.choice") + String(choice())}</span> : <div />}
    </Show>
    <Show when={props.shown}>
      <div class={s.column}>
        <Show when={props.mode === "a"}><span>{mark("listed.nested") + String(nested())}</span></Show>
      </div>
    </Show>
  </div>;
}

const one = [1];

export function SteadyRows() {
  return <div class={s.column}>
    <For each={one}>{() => <ListedSteady shown={true} mode="a" />}</For>
  </div>;
}
