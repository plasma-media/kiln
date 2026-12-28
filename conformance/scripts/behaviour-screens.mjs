import { readFileSync } from "node:fs";
// KILN-24: screens whose motion is described by them alone, for both targets. Compose compiles them
// with generate-compiled-behaviour.mjs, Chromium with conformance/behaviour.mjs.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const focusGuide = readFileSync(new URL("../../docs/guide/reference/key-controls.md", import.meta.url), "utf8");
const keyCss = focusGuide.split("```css file=KeyControls.module.css")[1].split("```")[0];
const keyExample = focusGuide
  .split("<!-- example: key-controls -->")[1].split("```")[1].slice(4);

export const screens = {
  Keys: keyExample,
  // Item 1: `onLoad` once per `src`, also for a picture from the cache.
  Pictures: `import { Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Pictures(props: { src: string; shown: boolean; onLoaded: (src: string) => void }) {
  return <div id="root" class={s.root}>
    <Show when={props.shown}><img src={props.src} alt="" class={s.picture} onLoad={() => props.onLoaded(props.src)} /></Show>
  </div>;
}
`,
  // Item 2: `scroll-behavior`. The cards grow on focus, so a transition ends while the row moves.
  Row: `import { VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Row(props: { items: string[]; mode: string }) {
  return <VirtualList id="c" direction="horizontal" class={[s.row, { [s.smooth]: props.mode === "smooth", [s.media]: props.mode === "media" }]}
    items={props.items} keyed={(x: string) => x} estimatedItemSize={100} overscan={12} prefetch={12}>{(x) => <button id={x()} class={s.card} />}</VirtualList>;
}
`,
  Strip: `import { For } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Strip(props: { items: string[]; mode: string }) {
  return <div id="c" class={[s.row, s.scroller, { [s.smooth]: props.mode === "smooth", [s.media]: props.mode === "media" }]}>
    <For each={props.items} keyed={(x: string) => x}>{(x) => <button id={x()} class={s.card} />}</For></div>;
}
`,
  // Rows in a column, both smooth: focus given back by Back still moves at once.
  Rows: `import { VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Rows(props: { rows: string[]; items: string[] }) {
  return <VirtualList id="outer" direction="vertical" class={[s.column, s.smooth]} items={props.rows}
    keyed={(r: string) => r} estimatedItemSize={120} overscan={8} prefetch={8}>{(r) =>
    <div class={s.block}>
      <VirtualList id={r()} direction="horizontal" class={[s.row, s.smooth]} items={props.items}
        keyed={(x: string) => x} estimatedItemSize={120} overscan={12} prefetch={12}>{(x) =>
        <button id={r() + x()} class={s.card} />
      }</VirtualList>
    </div>
  }</VirtualList>;
}
`,
  // Item 3: the system asks for reduced motion; only the rule of the screen may answer.
  Motion: `import s from "./Behaviour.module.css";
export function Motion(props: { shown: boolean }) {
  return <div id="root" class={s.root}>
    <div id="moves" class={[s.moves, { [s.right]: props.shown }]} />
    <div id="stops" class={[s.moves, s.still, { [s.right]: props.shown }]} />
    <div id="runs" class={s.runs} />
  </div>;
}
`,
  // Item 4: the content of `Show` with `:leaving` stays to leave; it keeps its state and takes no focus.
  Leaving: `import { Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Leaving(props: { shown: boolean; label: string | null; onLoaded: (value: string) => void }) {
  return <div id="root" class={s.root}>
    <Show when={props.shown} fallback={<div id="fallback" class={s.picture} />}>
      <button id="leaver" class={s.leaver} onClick={() => props.onLoaded("click")} />
    </Show>
    <Show when={props.label}>{(label) => <button id="named" class={s.leaver}>{label()}</button>}</Show>
    <Show when={props.shown}><button id="plain" class={s.card} /></Show>
  </div>;
}
`,
  // Item 6: an effect runs again when what it reads itself gives a new value — a memo which gives
  // the same value runs nothing. As Solid does, `apply` follows every run of `compute`.
  Effects: `import { createEffect, createMemo, createSignal, onCleanup } from "@plasma-media/kiln";
export function Effects(props: { onLoaded: (value: string) => void }) {
  const [count, setCount] = createSignal(0);
  const many = createMemo(() => count() > 2);
  createEffect(() => {
    onCleanup(() => props.onLoaded("recompute"));
    return count() > 1;
  }, big => {
    props.onLoaded(big ? "big" : "small");
    return () => props.onLoaded("cleanup");
  });
  createEffect(() => many(), value => { props.onLoaded(value ? "many" : "few"); });
  return <div id="root"><button id="more" onClick={() => setCount(count() + 1)} /></div>;
}
`,
  // KILN-56: `onContextMenu`, with a focus group and without. The handler opens a dialog whose button
  // takes the focus: the press which opened it must not press that button.
  Menu: `import { createSignal, FocusGroup, Show, useBackHandler } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function Card(props: { id: string; off: boolean; press: () => void; menu: () => void }) {
  return <button id={props.id} class={[s.card, s.press]} disabled={props.off} onClick={props.press} onContextMenu={props.menu} />;
}
export function Menu(props: { grouped: boolean; label: string | null; shown: boolean; onLoaded: (value: string) => void }) {
  const [open, setOpen] = createSignal(false);
  const menu = () => { props.onLoaded("menu"); setOpen(true); };
  useBackHandler(() => {
    if (!open()) return false;
    setOpen(false);
    return true;
  });
  return <div id="root" class={s.root}>
    <Show when={props.grouped} fallback={<div class={s.line}>
      <Show when={props.shown}><Card id="a" off={props.label === "off"} press={() => props.onLoaded("click a")} menu={menu} /></Show>
      <button id="b" class={s.card} onClick={() => props.onLoaded("click b")} />
    </div>}>
      <FocusGroup id="g" kind="shelf" targets={["a", "b"]} initialFocus="a" class={s.line}>
        <Show when={props.shown}><Card id="a" off={props.label === "off"} press={() => props.onLoaded("click a")} menu={menu} /></Show>
        <button id="b" class={s.card} onClick={() => props.onLoaded("click b")} />
      </FocusGroup>
    </Show>
    <Show when={open()}>
      <dialog class={s.sheet}>
        <Show when={props.grouped} fallback={<button id="d" class={s.card} ref={element => { setTimeout(() => element.focus(), 0); }} onClick={() => props.onLoaded("click d")} />}>
          <FocusGroup id="m" kind="modal" targets={["d"]} initialFocus="d">
            <button id="d" class={s.card} onClick={() => props.onLoaded("click d")} />
          </FocusGroup>
        </Show>
      </dialog>
    </Show>
  </div>;
}
`,
  // KILN-58: a button outside the focus groups, which only `focus()` reaches, on a screen with a group.
  Loose: `import { FocusGroup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Loose(props: { onLoaded: (value: string) => void }) {
  return <div id="root" class={s.root}>
    <FocusGroup id="g" kind="shelf" targets={["a"]} initialFocus="a" class={s.line}>
      <button id="a" class={s.card} onClick={() => props.onLoaded("click a")} />
    </FocusGroup>
    <div class={s.line}>
      <button id="p" class={[s.card, s.press]} onClick={() => props.onLoaded("click p")} />
      <button id="q" class={s.card} onClick={() => props.onLoaded("click q")} />
    </div>
  </div>;
}
`,
  // KILN-58: targets which the list has not composed: the initial focus, and a move further than `overscan`.
  Far: `import { FocusGroup, VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Far(props: { items: string[]; start: string; entry: string; mode: string }) {
  return <div id="root" class={s.root}>
    <FocusGroup id="top" targets={["go"]} down="far" initialFocus={props.start} class={s.line}>
      <button id="go" class={s.cell} />
    </FocusGroup>
    <FocusGroup id="far" kind="shelf" targets={props.items} entry={props.entry} up="top" initialFocus={props.start} listId="list">
      <VirtualList id="list" direction="horizontal" class={[s.far, { [s.smooth]: props.mode === "smooth" }]}
        items={props.items} keyed={(x: string) => x} itemSize={120} overscan={1} prefetch={1}>{(x) => <button id={x()} class={s.cell} />}</VirtualList>
    </FocusGroup>
  </div>;
}
`,
  // KILN-25: an animated colour which the texts inherit is read below the component.
  Tint: `import s from "./Behaviour.module.css";
export function Tint(props: { on: boolean; label: string }) {
  return <div id="root" class={[s.root, s.tint, { [s.tinted]: props.on }]}><span>{props.label}</span></div>;
}
`,
  // KILN-63: a spatial group reaches what a scrolling ancestor hides. Plasma's sheet first.
  Sheet: `import { FocusGroup, For } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Sheet(props: { rows: string[]; mode: string }) {
  return <div id="root" class={s.root}>
    <dialog class={s.modal}>
      <FocusGroup id="g" kind="spatial" targets={["s0", "s1", "s2", "s3", "s4", "s5"]} initialFocus="s0">
        <div class={[s.body, { [s.smooth]: props.mode === "smooth" }]}>
          <For each={props.rows} keyed={(x: string) => x}>{(x) => <button id={"s" + x()} class={s.item} />}</For>
        </div>
      </FocusGroup>
    </dialog>
  </div>;
}
`,
  // Several columns, the focused tile grown by a transform, in a plain scrolling \`div\`.
  Grid: `import { FocusGroup, For } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Grid(props: { rows: string[] }) {
  return <div id="root" class={s.root}>
    <FocusGroup id="g" kind="spatial" targets={["g00", "g01", "g02", "g10", "g11", "g12", "g20", "g21", "g22", "g30", "g31", "g32"]} initialFocus="g00">
      <div class={s.body}>
        <For each={props.rows} keyed={(x: string) => x}>{(x) => <div class={s.gridRow}>
          <button id={"g" + x() + "0"} class={[s.tile, s.grow]} />
          <button id={"g" + x() + "1"} class={[s.tile, s.grow]} />
          <button id={"g" + x() + "2"} class={[s.tile, s.grow]} />
        </div>}</For>
      </div>
    </FocusGroup>
  </div>;
}
`,
  // Horizontal scrollers inside a vertical one; the third tile of a row is partly visible.
  Nest: `import { FocusGroup, For } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Nest(props: { rows: string[] }) {
  return <div id="root" class={s.root}>
    <FocusGroup id="g" kind="spatial" targets={["n00", "n01", "n02", "n03", "n04", "n10", "n11", "n12", "n13", "n14", "n20", "n21", "n22", "n23", "n24"]} initialFocus="n00">
      <div class={s.body}>
        <For each={props.rows} keyed={(x: string) => x}>{(x) => <div class={s.wide}>
          <button id={"n" + x() + "0"} class={s.tile} />
          <button id={"n" + x() + "1"} class={s.tile} />
          <button id={"n" + x() + "2"} class={s.tile} />
          <button id={"n" + x() + "3"} class={s.tile} />
          <button id={"n" + x() + "4"} class={s.tile} />
        </div>}</For>
      </div>
    </FocusGroup>
  </div>;
}
`,
  // \`overflow: hidden\` does not scroll by itself; its hidden buttons are targets all the same.
  Clip: `import { FocusGroup, For } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Clip(props: { rows: string[] }) {
  return <div id="root" class={s.root}>
    <FocusGroup id="g" kind="spatial" targets={["c0", "c1", "c2", "c3", "c4", "c5"]} initialFocus="c0">
      <div class={s.clip}>
        <For each={props.rows} keyed={(x: string) => x}>{(x) => <button id={"c" + x()} class={s.item} />}</For>
      </div>
    </FocusGroup>
  </div>;
}
`,
  // KILN-72: the neighbour in the row beats a nearer button below. Plasma's project.
  Pair: `import { FocusGroup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Pair() {
  return <div id="root" class={[s.root, s.pair]}>
    <FocusGroup id="g" kind="spatial" targets={["left", "right", "below"]} initialFocus="left" />
    <div class={s.pairRow}>
      <button id="left" class={[s.tile, s.half]} />
      <button id="right" class={[s.tile, s.half]} />
    </div>
    <button id="below" class={[s.tile, s.half]} />
  </div>;
}
`,
  // The focused tile grows over the row below; that must not put the row below into its row.
  Grown: `import { FocusGroup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Grown() {
  return <div id="root" class={s.root}>
    <FocusGroup id="g" kind="spatial" targets={["a", "b", "c"]} initialFocus="a" />
    <div class={s.apart}>
      <button id="a" class={[s.tile, s.huge]} />
      <button id="b" class={s.tile} />
    </div>
    <button id="c" class={[s.tile, s.offset]} />
  </div>;
}
`,
  // Only the padding of the field reaches over the nearer button below: the field is its border box.
  Padded: `import { FocusGroup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Padded() {
  return <div id="root" class={s.root}>
    <FocusGroup id="g" kind="spatial" targets={["field", "far", "low"]} initialFocus="low" />
    <div class={s.fields}>
      <input id="field" class={s.padded} value="" />
      <div class={s.under}>
        <button id="far" class={[s.tile, s.level]} />
        <button id="low" class={[s.tile, s.lower]} />
      </div>
    </div>
  </div>;
}
`,
  // KILN-67: a field with `value` and `onInput` shows `value`. The steps are spec/input/controlled-scenarios.json.
  Fields: `import { createSignal, For, VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Fields(props: { label: string | null; rows: string[]; onLoaded: (value: string) => void }) {
  const [cut, setCut] = createSignal("");
  const [upper, setUpper] = createSignal("");
  const [bare, setBare] = createSignal("");
  const [only, setOnly] = createSignal("");
  const [wiped, setWiped] = createSignal("");
  const [shared, setShared] = createSignal("");
  const [row, setRow] = createSignal("");
  const [item, setItem] = createSignal("");
  return <div id="root" class={s.form}>
    <input id="cut" class={s.entry} value={cut()} onInput={v => setCut(v.slice(0, 3))} onSubmit={v => props.onLoaded("submit " + v)} />
    <input id="upper" class={s.entry} value={upper()} onInput={v => setUpper(v.toUpperCase())} />
    <input id="bare" class={s.entry} value={bare()} onInput={v => setBare(v.replaceAll(" ", ""))} />
    <input id="only" class={s.entry} value={only()} onInput={v => { if (!v.includes("x")) setOnly(v); }} />
    <input id="wiped" class={s.entry} value={wiped()} onInput={v => setWiped(v.includes("x") ? "" : v)} />
    <input id="left" class={s.entry} value={props.label ?? shared()} onInput={v => setShared(v.slice(0, 5))} />
    <input id="right" class={s.entry} value={props.label ?? shared()} onInput={setShared} />
    <input id="told" class={s.entry} value="" onInput={v => props.onLoaded("input " + v)} />
    <input id="free" class={s.entry} value="fixed" />
    <For each={props.rows} keyed={(x: string) => x}>{name => <input id={name()} class={s.entry} value={row()} onInput={v => setRow(v.slice(0, 3))} />}</For>
    <VirtualList id="list" direction="vertical" class={s.entries} items={props.rows} keyed={(x: string) => x} estimatedItemSize={24} overscan={2} prefetch={2}>{x =>
      <input id={"v" + x()} class={s.entry} value={item()} onInput={v => setItem(v.slice(0, 3))} />
    }</VirtualList>
  </div>;
}
`,
  // KILN-68: `createEffect` of a prop. The steps are spec/effects/prop-scenarios.json.
  Watch: `import { createEffect, createMemo, createSignal, For, onCleanup, Show, VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function Probe(props: { tag: string; x: string; log: (value: string) => void }) {
  const [y, setY] = createSignal("");
  const [z, setZ] = createSignal("");
  const twice = createMemo(() => y() + y());
  createEffect(() => {
    onCleanup(() => props.log(props.tag + " recompute"));
    return props.x;
  }, x => {
    setY(x);
    props.log(props.tag + " x " + x);
    return () => props.log(props.tag + " off " + x);
  });
  createEffect(() => y(), v => { setZ(v + "!"); props.log(props.tag + " y " + v); });
  return <div class={s.line}>
    <input id={props.tag} class={s.cell} value={y()} onInput={v => setY(v)} />
    <input id={props.tag + "-z"} class={s.cell} value={z()} />
    <input id={props.tag + "-m"} class={s.cell} value={twice()} />
  </div>;
}
function Middle(props: { tag: string; x: string; log: (value: string) => void }) {
  return <Probe tag={props.tag} x={props.x} log={props.log} />;
}
export function Watch(props: { label: string | null; shown: boolean; rows: string[]; onLoaded: (value: string) => void }) {
  const [own, setOwn] = createSignal("a");
  const [typed, setTyped] = createSignal("");
  const big = createMemo(() => own() + own());
  const [seen, setSeen] = createSignal("");
  createEffect(() => props.label, v => { setSeen(v ?? "none"); props.onLoaded("root " + (v ?? "none")); });
  const log = (value: string) => props.onLoaded(value);
  const name = createMemo(() => props.label ?? "none");
  const [kept, setKept] = createSignal("");
  createEffect(() => name(), v => { setKept(v); log("kept x " + v); });
  const [both, setBoth] = createSignal("");
  createEffect(() => own(), v => { setBoth(v); });
  return <div id="root" class={s.form}>
    <input id="seen" class={s.entry} value={seen()} />
    <input id="kept" class={s.entry} value={kept()} />
    <button id="b" class={s.entry} onClick={() => setOwn("b")} />
    <button id="a" class={s.entry} onClick={() => setOwn("a")} />
    <button id="two" class={s.entry} onClick={() => { setOwn("c"); setOwn("d"); }} />
    <input id="typed" class={s.entry} value={typed()} onInput={v => { setOwn(v); setTyped(v + "?"); }} />
    <input id="both" class={s.entry} value={both()} onInput={v => { setBoth(v); setOwn(v.toUpperCase()); }} />
    <Probe tag="lit" x="lit" log={log} />
    <Probe tag="sig" x={own()} log={log} />
    <Probe tag="memo" x={big()} log={log} />
    <Middle tag="deep" x={props.label ?? "none"} log={log} />
    <For each={[props.label ?? "none"]} keyed={false}>{item => <Probe tag="at" x={item()} log={log} />}</For>
    <VirtualList id="named" direction="vertical" class={s.far} items={[props.label ?? "none"]} keyed={(x: string) => "k"} estimatedItemSize={100} overscan={2} prefetch={2}>{item =>
      <Probe tag="item" x={item()} log={log} />
    }</VirtualList>
    <Show when={props.label}>{value => <div class={s.leaver}><Probe tag="value" x={value()} log={log} /></div>}</Show>
    <Show when={props.shown}><Probe tag="show" x={own()} log={log} /></Show>
    <For each={props.rows} keyed={(x: string) => x}>{name => <Probe tag={"for" + name()} x={own()} log={log} />}</For>
    <VirtualList id="list" direction="vertical" class={s.far} items={props.rows} keyed={(x: string) => x} estimatedItemSize={100} overscan={2} prefetch={2}>{name =>
      <Probe tag={"v" + name()} x={own()} log={log} />
    }</VirtualList>
    <Show when={props.shown}><dialog class={s.sheet}><Probe tag="dlg" x={props.label ?? "none"} log={log} /></dialog></Show>
  </div>;
}
`,
  // KILN-68: where the order of effects shows. The steps are spec/effects/order-scenarios.json.
  Order: `import { createEffect, createSignal } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Order(props: { onLoaded: (value: string) => void }) {
  const [source, setSource] = createSignal("a");
  const [written, setWritten] = createSignal("-");
  const [bySignal, setBySignal] = createSignal("");
  const [byPlain, setByPlain] = createSignal("");
  let plain = "-";
  createEffect(() => source(), v => {
    plain = v;
    setWritten(v);
    props.onLoaded("first apply " + v);
    return () => props.onLoaded("first off " + v);
  });
  createEffect(() => source() + "/" + written(), v => { setBySignal(v); props.onLoaded("signal apply " + v); });
  createEffect(() => source() + "/" + plain, v => { setByPlain(v); props.onLoaded("plain apply " + v); });
  return <div id="root" class={s.form}>
    <button id="b" class={s.entry} onClick={() => setSource("b")} />
    <input id="signal" class={s.entry} value={bySignal()} />
    <input id="plain" class={s.entry} value={byPlain()} />
  </div>;
}
`,
  PhaseChain: `import { createEffect, createSignal, onCleanup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseChain(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const [second, setSecond] = createSignal("-");
  const [third, setThird] = createSignal("-");
  let plain = "-";
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    plain = v;
    setSecond(v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return second();
  }, v => {
    log("apply two " + v);
    setThird(v);
    return () => log("off two " + v);
  });
  createEffect(() => {
    log("compute three");
    onCleanup(() => log("onCleanup three"));
    return third() + "/" + plain;
  }, v => {
    log("apply three " + v);
    return () => log("off three " + v);
  });
  createEffect(() => {
    log("compute four");
    onCleanup(() => log("onCleanup four"));
    return source() + "/" + plain;
  }, v => {
    log("apply four " + v);
    return () => log("off four " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
  </div>;
}
`,
  PhaseCycle: `import { createEffect, createSignal, onCleanup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseCycle(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [count, setCount] = createSignal(0);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return count();
  }, v => {
    log("apply one " + String(v));
    if (v > 0 && v < 3) setCount(v + 1);
    return () => log("off one " + String(v));
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return count();
  }, v => {
    log("apply two " + String(v));
    return () => log("off two " + String(v));
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setCount(1)} />
  </div>;
}
`,
  PhaseFlushHandler: `import { createEffect, createSignal, onCleanup, flush } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseFlushHandler(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => { setSource("b"); log("before flush"); flush(); log("after flush"); }} />
  </div>;
}
`,
  PhaseFlushApply: `import { createEffect, createSignal, onCleanup, flush } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseFlushApply(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const [other, setOther] = createSignal("-");
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    setOther(v);
    flush();
    log("one flushed " + v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  createEffect(() => {
    log("compute three");
    onCleanup(() => log("onCleanup three"));
    return other();
  }, v => {
    log("apply three " + v);
    return () => log("off three " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
  </div>;
}
`,
  PhaseFlushCompute: `import { createEffect, createSignal, onCleanup, flush } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseFlushCompute(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    flush();
    log("one flushed");
    return source();
  }, v => {
    log("apply one " + v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
  </div>;
}
`,
  PhaseUntrack: `import { createEffect, createSignal, onCleanup, untrack } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseUntrack(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const [other, setOther] = createSignal("x");
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source() + untrack(() => other());
  }, v => {
    log("apply one " + v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return other();
  }, v => {
    log("apply two " + v);
    untrack(() => source());
    return () => log("off two " + v);
  });
  return <div class={s.form}>
    <button id="other" class={s.entry} onClick={() => setOther("y")} />
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
  </div>;
}
`,
  PhaseGone: `import { createEffect, createSignal, onCleanup, flush, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseGoneChild(props: { log: (value: string) => void; x: () => string }) {
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute child");
    onCleanup(() => log("onCleanup child"));
    return props.x();
  }, v => {
    log("apply child " + v);
    return () => log("off child " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseGone(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const [shown, setShown] = createSignal(true);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    if (v === "b") setShown(false);
    return () => log("off one " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <Show when={shown()}><PhaseGoneChild log={log} x={source} /></Show>
  </div>;
}
`,
  PhaseGoneSame: `import { createEffect, createSignal, onCleanup, createMemo, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseGoneSameChild(props: { log: (value: string) => void; x: () => string }) {
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute child");
    onCleanup(() => log("onCleanup child"));
    return props.x();
  }, v => {
    log("apply child " + v);
    return () => log("off child " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseGoneSame(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const shown = createMemo(() => source() === "a");
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    return () => log("off one " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <Show when={shown()}><PhaseGoneSameChild log={log} x={source} /></Show>
  </div>;
}
`,
  PhaseGoneFlush: `import { createEffect, createSignal, onCleanup, flush, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseGoneFlushChild(props: { log: (value: string) => void; x: () => string }) {
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute child");
    onCleanup(() => log("onCleanup child"));
    return props.x();
  }, v => {
    log("apply child " + v);
    return () => log("off child " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseGoneFlush(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const [shown, setShown] = createSignal(true);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    if (v === "b") setShown(false);
    flush();
    return () => log("off one " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <Show when={shown()}><PhaseGoneFlushChild log={log} x={source} /></Show>
  </div>;
}
`,
  PhaseTree: `import { createEffect, createSignal, onCleanup, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseTreeChild(props: { log: (value: string) => void; x: () => string }) {
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute child");
    onCleanup(() => log("onCleanup child"));
    return props.x();
  }, v => {
    log("apply child " + v);
    return () => log("off child " + v);
  });
  return <div class={s.entry} />;
}
function PhaseTreeParent(props: { log: (value: string) => void; x: () => string }) {
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute parent");
    onCleanup(() => log("onCleanup parent"));
    return props.x();
  }, v => {
    log("apply parent " + v);
    return () => log("off parent " + v);
  });
  return <div class={s.form}><PhaseTreeChild log={log} x={props.x} /></div>;
}
export function PhaseTree(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const [shown, setShown] = createSignal(true);
  createEffect(() => {
    log("compute root");
    onCleanup(() => log("onCleanup root"));
    return source();
  }, v => {
    log("apply root " + v);
    return () => log("off root " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <button id="hide" class={s.entry} onClick={() => setShown(false)} />
    <Show when={shown()}><PhaseTreeParent log={log} x={source} /></Show>
  </div>;
}
`,
  PhaseItems: `import { createEffect, createSignal, For, onCleanup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseItem(props: { tag: string; log: (value: string) => void; x: () => string }) {
  const log = (value: string) => props.log(props.tag + " " + value);
  createEffect(() => {
    onCleanup(() => log("onCleanup"));
    log("compute");
    return props.x();
  }, v => {
    log("apply " + v);
    return () => log("off " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseItems(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <For each={[source() + "1"]} keyed={false}>{item => <PhaseItem tag="first" log={log} x={item} />}</For>
    <For each={[source() + "2"]} keyed={false}>{item => <PhaseItem tag="second" log={log} x={item} />}</For>
  </div>;
}
`,
  PhaseTwoWrites: `import { createEffect, createMemo, createSignal, onCleanup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseTwoWrites(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [first, setFirst] = createSignal("a");
  const [second, setSecond] = createSignal("x");
  const upper = createMemo(() => first() + "!");
  const deep = createMemo(() => upper() + "?");
  createEffect(() => {
    log("compute deep");
    onCleanup(() => log("onCleanup deep"));
    return deep();
  }, v => {
    log("apply deep " + v);
    return () => log("off deep " + v);
  });
  createEffect(() => {
    log("compute memo");
    onCleanup(() => log("onCleanup memo"));
    return upper();
  }, v => {
    log("apply memo " + v);
    return () => log("off memo " + v);
  });
  createEffect(() => {
    log("compute first");
    onCleanup(() => log("onCleanup first"));
    return first();
  }, v => {
    log("apply first " + v);
    return () => log("off first " + v);
  });
  createEffect(() => {
    log("compute second");
    onCleanup(() => log("onCleanup second"));
    return second();
  }, v => {
    log("apply second " + v);
    return () => log("off second " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => { setSecond("y"); setFirst("b"); }} />
  </div>;
}
`,
  PhaseMemo: `import { createEffect, createSignal, onCleanup, createMemo } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function PhaseMemo(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  const twice = createMemo(() => source() + source());
  const kept = createMemo(() => source().length);
  createEffect(() => {
    log("compute memo");
    onCleanup(() => log("onCleanup memo"));
    return twice();
  }, v => {
    log("apply memo " + String(v));
    return () => log("off memo " + String(v));
  });
  createEffect(() => {
    log("compute direct");
    onCleanup(() => log("onCleanup direct"));
    return source();
  }, v => {
    log("apply direct " + String(v));
    return () => log("off direct " + String(v));
  });
  createEffect(() => {
    log("compute kept");
    onCleanup(() => log("onCleanup kept"));
    return kept();
  }, v => {
    log("apply kept " + String(v));
    return () => log("off kept " + String(v));
  });
  createEffect(() => {
    log("compute length");
    onCleanup(() => log("onCleanup length"));
    return source().length;
  }, v => {
    log("apply length " + String(v));
    return () => log("off length " + String(v));
  });
  createEffect(() => {
    log("compute both");
    onCleanup(() => log("onCleanup both"));
    return twice() + "/" + source();
  }, v => {
    log("apply both " + String(v));
    return () => log("off both " + String(v));
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <button id="back" class={s.entry} onClick={() => setSource("a")} />
  </div>;
}
`,
  PhaseCaughtApply: `import { createEffect, createSignal, onCleanup, Errored } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseCaughtApplyBody(props: { log: (value: string) => void; source: () => string }) {
  const source = () => props.source();
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    if (v === "b") throw new Error("boom");
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseCaughtApply(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <button id="again" class={s.entry} onClick={() => setSource("c")} />
    <Errored fallback={<input id="caught" class={s.entry} value="caught" />}><PhaseCaughtApplyBody log={log} source={source} /></Errored>
  </div>;
}
`,
  PhaseCaughtCompute: `import { createEffect, createSignal, onCleanup, Errored } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseCaughtComputeBody(props: { log: (value: string) => void; source: () => string }) {
  const source = () => props.source();
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    if (source() === "b") throw new Error("boom");
    return source();
  }, v => {
    log("apply one " + v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseCaughtCompute(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <button id="again" class={s.entry} onClick={() => setSource("c")} />
    <Errored fallback={<input id="caught" class={s.entry} value="caught" />}><PhaseCaughtComputeBody log={log} source={source} /></Errored>
  </div>;
}
`,
  PhaseUncaughtApply: `import { createEffect, createSignal, onCleanup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseUncaughtApplyBody(props: { log: (value: string) => void; source: () => string }) {
  const source = () => props.source();
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    return source();
  }, v => {
    log("apply one " + v);
    if (v === "b") throw new Error("boom");
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseUncaughtApply(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <button id="again" class={s.entry} onClick={() => setSource("c")} />
    <PhaseUncaughtApplyBody log={log} source={source} />
  </div>;
}
`,
  PhaseUncaughtCompute: `import { createEffect, createSignal, onCleanup } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseUncaughtComputeBody(props: { log: (value: string) => void; source: () => string }) {
  const source = () => props.source();
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute one");
    onCleanup(() => log("onCleanup one"));
    if (source() === "b") throw new Error("boom");
    return source();
  }, v => {
    log("apply one " + v);
    return () => log("off one " + v);
  });
  createEffect(() => {
    log("compute two");
    onCleanup(() => log("onCleanup two"));
    return source();
  }, v => {
    log("apply two " + v);
    return () => log("off two " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseUncaughtCompute(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal("a");
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource("b")} />
    <button id="again" class={s.entry} onClick={() => setSource("c")} />
    <PhaseUncaughtComputeBody log={log} source={source} />
  </div>;
}
`,
  PhaseMemoThrows: `import { createEffect, createSignal, onCleanup, createMemo } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseMemoThrowsBody(props: { log: (value: string) => void; x: () => number }) {
  const log = (value: string) => props.log(value);
  const label = createMemo(() => {
    if (props.x() === 1) throw new Error("boom");
    return String(props.x());
  });
  createEffect(() => {
    log("compute memo");
    onCleanup(() => log("onCleanup memo"));
    return label();
  }, v => {
    log("apply memo " + v);
    return () => log("off memo " + v);
  });
  createEffect(() => {
    log("compute direct");
    onCleanup(() => log("onCleanup direct"));
    return String(props.x());
  }, v => {
    log("apply direct " + v);
    return () => log("off direct " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseMemoThrows(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal(0);
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource(1)} />
    <button id="again" class={s.entry} onClick={() => setSource(2)} />
    <PhaseMemoThrowsBody log={log} x={source} />
  </div>;
}
`,
  PhaseMemoFirst: `import { createEffect, createSignal, onCleanup, createMemo } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseMemoFirstBody(props: { log: (value: string) => void; x: () => number }) {
  const log = (value: string) => props.log(value);
  const label = createMemo(() => {
    if (props.x() === 1) throw new Error("boom");
    return String(props.x());
  });
  createEffect(() => {
    log("compute memo");
    onCleanup(() => log("onCleanup memo"));
    return label();
  }, v => {
    log("apply memo " + v);
    return () => log("off memo " + v);
  });
  const steady = createMemo(() => props.x() > 5 ? "big" : "small");
  createEffect(() => {
    log("compute both");
    onCleanup(() => log("onCleanup both"));
    return steady() + label();
  }, v => {
    log("apply both " + v);
    return () => log("off both " + v);
  });
  createEffect(() => {
    log("compute direct");
    onCleanup(() => log("onCleanup direct"));
    return String(props.x());
  }, v => {
    log("apply direct " + v);
    return () => log("off direct " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseMemoFirst(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal(1);
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource(1)} />
    <button id="again" class={s.entry} onClick={() => setSource(2)} />
    <PhaseMemoFirstBody log={log} x={source} />
  </div>;
}
`,
  PhaseMemoCaught: `import { createEffect, createSignal, onCleanup, createMemo, Errored } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function PhaseMemoCaughtBody(props: { log: (value: string) => void; x: () => number }) {
  const log = (value: string) => props.log(value);
  const label = createMemo(() => {
    if (props.x() === 1) throw new Error("boom");
    return String(props.x());
  });
  createEffect(() => {
    log("compute memo");
    onCleanup(() => log("onCleanup memo"));
    return label();
  }, v => {
    log("apply memo " + v);
    return () => log("off memo " + v);
  });
  createEffect(() => {
    log("compute direct");
    onCleanup(() => log("onCleanup direct"));
    return String(props.x());
  }, v => {
    log("apply direct " + v);
    return () => log("off direct " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseMemoCaught(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [source, setSource] = createSignal(0);
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setSource(1)} />
    <button id="again" class={s.entry} onClick={() => setSource(2)} />
    <Errored fallback={<input id="caught" class={s.entry} value="caught" />}><PhaseMemoCaughtBody log={log} x={source} /></Errored>
  </div>;
}
`,
  PhaseShowMemo: `import { createEffect, createSignal, onCleanup, Show, createMemo } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
type PhaseShowMemoItem = { title: string };
function PhaseShowMemoChild(props: { log: (value: string) => void; item: () => PhaseShowMemoItem | null }) {
  const log = (value: string) => props.log(value);
  const title = createMemo(() => { const item = props.item(); if (item === null) throw new Error("gone"); return item.title; });
  createEffect(() => {
    log("compute child");
    onCleanup(() => log("onCleanup child"));
    return title();
  }, v => {
    log("apply child " + v);
    return () => log("off child " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseShowMemo(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [item, setItem] = createSignal<PhaseShowMemoItem | null>({ title: "a" });
  createEffect(() => {
    log("compute parent");
    onCleanup(() => log("onCleanup parent"));
    return item() === null ? "none" : "item";
  }, v => {
    log("apply parent " + v);
    return () => log("off parent " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setItem(null)} />
    <button id="again" class={s.entry} onClick={() => setItem({ title: "b" })} />
    <Show when={item()}><PhaseShowMemoChild log={log} item={item} /></Show>
  </div>;
}
`,
  PhaseShowRead: `import { createEffect, createSignal, onCleanup, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
type PhaseShowReadItem = { title: string };
function PhaseShowReadChild(props: { log: (value: string) => void; item: () => PhaseShowReadItem | null }) {
  const log = (value: string) => props.log(value);
  createEffect(() => {
    log("compute child");
    onCleanup(() => log("onCleanup child"));
    const item = props.item();
    if (item === null) throw new Error("gone");
    return item.title;
  }, v => {
    log("apply child " + v);
    return () => log("off child " + v);
  });
  return <div class={s.entry} />;
}
export function PhaseShowRead(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [item, setItem] = createSignal<PhaseShowReadItem | null>({ title: "a" });
  createEffect(() => {
    log("compute parent");
    onCleanup(() => log("onCleanup parent"));
    return item() === null ? "none" : "item";
  }, v => {
    log("apply parent " + v);
    return () => log("off parent " + v);
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setItem(null)} />
    <button id="again" class={s.entry} onClick={() => setItem({ title: "b" })} />
    <Show when={item()}><PhaseShowReadChild log={log} item={item} /></Show>
  </div>;
}
`,
  MemoRetry: `import { createEffect, createMemo, createSignal, onCleanup, Errored } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoRetryBody(props: { x: () => number; log: (value: string) => void }) {
  const log = (value: string) => props.log(value);
  log("setup");
  onCleanup(() => log("cleanup"));
  createEffect(() => 1, () => { log("effect"); });
  const first = createMemo(() => {
    log("memo first");
    if (props.x() === 1) throw new Error("boom");
    return "v" + String(props.x());
  });
  const second = createMemo(() => first() + "!");
  return <div class={s.form}><input id="second" class={s.entry} value={second()} /><button id="inner" class={s.entry} /></div>;
}
export function MemoRetry(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [x, setX] = createSignal(1);
  return <div class={s.form}>
    <button id="two" class={s.entry} onClick={() => setX(2)} />
    <Errored fallback={(message: string, reset: () => void) => <div class={s.form}><input id="caught" class={s.entry} value={message} /><button id="reset" class={s.entry} onClick={reset} /></div>}>
      <MemoRetryBody x={x} log={log} />
    </Errored>
    <input id="x" class={s.entry} value={String(x())} />
  </div>;
}
`,
  MemoLate: `import { createEffect, createMemo, createSignal } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoLateBody(props: { x: () => number; log: (value: string) => void }) {
  const log = (value: string) => props.log(value);
  createEffect(() => 1, () => { log("effect"); });
  const first = createMemo(() => {
    if (props.x() === 1) throw new Error("late");
    return "v" + String(props.x());
  });
  return <input id="second" class={s.entry} value={first()} />;
}
export function MemoLate(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [x, setX] = createSignal(1);
  return <div class={s.form}>
    <button id="two" class={s.entry} onClick={() => setX(2)} />
    <MemoLateBody x={x} log={log} />
    <input id="x" class={s.entry} value={String(x())} />
  </div>;
}
`,
  MemoParts: `import { createMemo, createSignal, Errored, For, Show, VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoItem(props: { tag: string }) {
  const label = createMemo(() => {
    if (props.tag === "b" || props.tag === "e" || props.tag === "g") throw new Error("bad " + props.tag);
    return props.tag + "!";
  });
  return <input id={props.tag} class={s.entry} value={label()} />;
}
function MemoGuard(props: { tag: string }) {
  return <Errored fallback={(message: string) => <input id={"caught-" + props.tag} class={s.entry} value={message} />}><MemoItem tag={props.tag} /></Errored>;
}
export function MemoParts(props: { onLoaded: (value: string) => void }) {
  const [open, setOpen] = createSignal(false);
  const root = createMemo(() => "root");
  return <div class={s.root}>
    <button id="open" class={s.entry} onClick={() => setOpen(true)} />
    <input id="r" class={s.entry} value={root()} />
    <For each={["a", "b", "c"]} keyed={(x: string) => x}>{(x) => <MemoGuard tag={x()} />}</For>
    <VirtualList id="v" direction="vertical" class={s.column} items={["d", "e"]} keyed={(x: string) => x} estimatedItemSize={60}>{(x) =>
      <div class={s.form}><MemoGuard tag={x()} /></div>
    }</VirtualList>
    <Show when={open()}><dialog class={s.sheet}><div class={s.form}><MemoGuard tag="f" /><MemoGuard tag="g" /></div></dialog></Show>
  </div>;
}
`,
  MemoMaybe: `import { createMemo, createSignal, Match, Switch } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoQuiet(props: { label: string; get: () => string }) {
  return <input id="quiet" class={s.entry} value="quiet" />;
}
export function MemoMaybe(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [n, setN] = createSignal(0);
  const title = createMemo(() => {
    log("memo title");
    if (n() === 0) throw new Error("no item");
    return "t" + String(n());
  });
  const wide = createMemo(() => {
    log("memo wide");
    if (n() === 0) throw new Error("no item");
    return n() > 2;
  });
  const kept = createMemo(() => {
    log("memo kept");
    if (n() === 0) throw new Error("no item");
    return "k" + String(n());
  });
  const text = () => n() === 0 ? String(n()) : title();
  const early = () => {
    if (n() === 0) return "early";
    return title();
  };
  return <div class={[s.form, { [s.tinted]: n() > 0 && wide() }]}>
    <button id="up" class={s.entry} onClick={() => setN(1)} />
    <button id="down" class={s.entry} onClick={() => setN(0)} />
    <input id="ternary" class={s.entry} value={n() > 0 ? title() : String(n())} />
    <input id="helper" class={s.entry} value={text()} />
    <input id="and" class={s.entry} value={n() > 0 && title() !== "" ? "yes" : "no"} />
    <input id="or" class={s.entry} value={n() === 0 || title() === "" ? "none" : "some"} />
    <input id="nullish" class={s.entry} value={(n() === 0 ? "none" : null) ?? title()} />
    <input id="early" class={s.entry} value={early()} />
    <Switch>
      <Match when={n() === 0}><input id="first" class={s.entry} value="zero" /></Match>
      <Match when={kept() === "k1"}><input id="second" class={s.entry} value={kept()} /></Match>
    </Switch>
    <MemoQuiet label={title()} get={title} />
  </div>;
}
`,
  MemoMaybeBad: `import { createMemo, createSignal, Errored } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoMaybeBadBody(props: { n: () => number }) {
  const bad = createMemo(() => {
    if (props.n() > -1) throw new Error("bad");
    return "never";
  });
  return <input id="body" class={s.entry} value={props.n() > 0 ? bad() : "-"} />;
}
export function MemoMaybeBad(props: { onLoaded: (value: string) => void }) {
  const [n, setN] = createSignal(0);
  return <div class={s.form}>
    <button id="up" class={s.entry} onClick={() => setN(1)} />
    <Errored fallback={(message: string) => <input id="caught" class={s.entry} value={message} />}><MemoMaybeBadBody n={n} /></Errored>
  </div>;
}
`,
  MemoBare: `import { createEffect, createMemo, createSignal, Errored, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoRead(props: { get: () => string }) {
  return <input id="prop" class={s.entry} value={props.get()} />;
}
export function MemoBare(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [x, setX] = createSignal(2);
  const label = createMemo(() => {
    log("memo " + String(x()));
    if (x() === 1) throw new Error("boom");
    return "v" + String(x());
  });
  const second = createMemo(() => label() + "!");
  createEffect(() => x(), v => { log("apply " + String(v)); });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setX(1)} />
    <button id="two" class={s.entry} onClick={() => setX(2)} />
    <button id="three" class={s.entry} onClick={() => setX(3)} />
    <input id="label" class={s.entry} value={label()} />
    <input id="second" class={s.entry} value={second()} />
    <MemoRead get={label} />
    <input id="x" class={s.entry} value={String(x())} />
    <Show when={x() !== 3}><input id="shown" class={s.entry} value={label()} /></Show>
  </div>;
}
`,
  MemoCaught: `import { createEffect, createMemo, createSignal, Errored, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoBody(props: { x: () => number; log: (value: string) => void }) {
  const log = (value: string) => props.log(value);
  const x = () => props.x();
  const label = createMemo(() => {
    log("memo " + String(x()));
    if (x() === 1) throw new Error("boom");
    return "v" + String(x());
  });
  return <div class={s.form}><input id="label" class={s.entry} value={label()} /></div>;
}
export function MemoCaught(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [x, setX] = createSignal(2);
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setX(1)} />
    <button id="two" class={s.entry} onClick={() => setX(2)} />
    <button id="three" class={s.entry} onClick={() => setX(3)} />
    <Errored fallback={(message: string, reset: () => void) => <div class={s.form}><input id="caught" class={s.entry} value={message} /><button id="reset" class={s.entry} onClick={reset} /></div>}><MemoBody x={x} log={log} /></Errored>
    <input id="x" class={s.entry} value={String(x())} />
  </div>;
}
`,
  MemoGone: `import { createEffect, createMemo, createSignal, Errored, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoBody(props: { x: () => number; log: (value: string) => void }) {
  const log = (value: string) => props.log(value);
  const x = () => props.x();
  const label = createMemo(() => {
    log("memo " + String(x()));
    if (x() === 1) throw new Error("boom");
    return "v" + String(x());
  });
  return <div class={s.form}><input id="label" class={s.entry} value={label()} /></div>;
}
export function MemoGone(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [x, setX] = createSignal(2);
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setX(1)} />
    <button id="two" class={s.entry} onClick={() => setX(2)} />
    <button id="three" class={s.entry} onClick={() => setX(3)} />
    <Show when={x() !== 1}><Errored fallback={(message: string, reset: () => void) => <div class={s.form}><input id="caught" class={s.entry} value={message} /><button id="reset" class={s.entry} onClick={reset} /></div>}><MemoBody x={x} log={log} /></Errored></Show>
    <input id="x" class={s.entry} value={String(x())} />
  </div>;
}
`,
  MemoAbove: `import { createEffect, createMemo, createSignal, Errored, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
function MemoRead(props: { get: () => string }) {
  return <input id="label" class={s.entry} value={props.get()} />;
}
export function MemoAbove(props: { onLoaded: (value: string) => void }) {
  const log = (value: string) => props.onLoaded(value);
  const [x, setX] = createSignal(2);
  const label = createMemo(() => {
    log("memo " + String(x()));
    if (x() === 1) throw new Error("boom");
    return "v" + String(x());
  });
  return <div class={s.form}>
    <button id="go" class={s.entry} onClick={() => setX(1)} />
    <button id="two" class={s.entry} onClick={() => setX(2)} />
    <button id="three" class={s.entry} onClick={() => setX(3)} />
    <Errored fallback={(message: string, reset: () => void) => <div class={s.form}><input id="caught" class={s.entry} value={message} /><button id="reset" class={s.entry} onClick={reset} /></div>}><MemoRead get={label} /></Errored>
    <input id="x" class={s.entry} value={String(x())} />
  </div>;
}
`,
};

/** The props of every screen as Compose passes them from the state of the test. */
export const composeArguments = {
  Keys: "shown = state.shown, onLoaded = { state.seen.add(it) }",
  Pictures: "src = state.src, shown = state.shown, onLoaded = { state.seen.add(it) }",
  Row: "items = state.items, mode = state.mode",
  Strip: "items = state.items, mode = state.mode",
  Rows: "rows = state.rows, items = state.items",
  Motion: "shown = state.shown",
  Effects: "onLoaded = { state.seen.add(it) }",
  Leaving: "shown = state.shown, label = state.label, onLoaded = { state.seen.add(it) }",
  Menu: "grouped = state.mode == \"group\", label = state.label, shown = state.shown, onLoaded = { state.seen.add(it) }",
  Tint: "on = state.shown, label = state.label.orEmpty()",
  Loose: "onLoaded = { state.seen.add(it) }",
  Far: "items = state.far, start = state.start, entry = state.entry, mode = state.mode",
  Sheet: "rows = state.six, mode = state.mode",
  Grid: "rows = state.four",
  Nest: "rows = state.three",
  Clip: "rows = state.six",
  Pair: "",
  Grown: "",
  Padded: "",
  Fields: "label = state.label, rows = mutableListOf(\"row\"), onLoaded = { state.seen.add(it) }",
  Order: "onLoaded = { state.seen.add(it) }",
  PhaseChain: "onLoaded = { state.seen.add(it) }",
  PhaseCycle: "onLoaded = { state.seen.add(it) }",
  PhaseFlushHandler: "onLoaded = { state.seen.add(it) }",
  PhaseFlushApply: "onLoaded = { state.seen.add(it) }",
  PhaseFlushCompute: "onLoaded = { state.seen.add(it) }",
  PhaseUntrack: "onLoaded = { state.seen.add(it) }",
  PhaseGone: "onLoaded = { state.seen.add(it) }",
  PhaseGoneSame: "onLoaded = { state.seen.add(it) }",
  PhaseGoneFlush: "onLoaded = { state.seen.add(it) }",
  PhaseTree: "onLoaded = { state.seen.add(it) }",
  PhaseItems: "onLoaded = { state.seen.add(it) }",
  PhaseTwoWrites: "onLoaded = { state.seen.add(it) }",
  PhaseMemo: "onLoaded = { state.seen.add(it) }",
  PhaseCaughtApply: "onLoaded = { state.seen.add(it) }",
  PhaseCaughtCompute: "onLoaded = { state.seen.add(it) }",
  PhaseUncaughtApply: "onLoaded = { state.seen.add(it) }",
  PhaseUncaughtCompute: "onLoaded = { state.seen.add(it) }",
  PhaseMemoFirst: "onLoaded = { state.seen.add(it) }",
  PhaseMemoThrows: "onLoaded = { state.seen.add(it) }",
  PhaseMemoCaught: "onLoaded = { state.seen.add(it) }",
  PhaseShowMemo: "onLoaded = { state.seen.add(it) }",
  PhaseShowRead: "onLoaded = { state.seen.add(it) }",
  MemoRetry: "onLoaded = { state.seen.add(it) }",
  MemoLate: "onLoaded = { state.seen.add(it) }",
  MemoParts: "onLoaded = { state.seen.add(it) }",
  MemoMaybe: "onLoaded = { state.seen.add(it) }",
  MemoMaybeBad: "onLoaded = { state.seen.add(it) }",
  MemoBare: "onLoaded = { state.seen.add(it) }",
  MemoCaught: "onLoaded = { state.seen.add(it) }",
  MemoGone: "onLoaded = { state.seen.add(it) }",
  MemoAbove: "onLoaded = { state.seen.add(it) }",
  Watch: "label = state.label, shown = state.shown, rows = mutableListOf(\"r\"), onLoaded = { state.seen.add(it) }",
};

export const css = `
.root { display: flex; width: 500px; height: 300px; flex-direction: column; }
.picture { width: 100px; height: 60px; }
.row { display: flex; width: 500px; height: 100px; scroll-snap-type: x mandatory; }
.column { width: 500px; height: 300px; flex-direction: column; scroll-snap-type: y mandatory; }
.block { display: flex; width: 500px; height: 120px; flex-shrink: 0; scroll-snap-align: start; }
.card { width: 120px; height: 100px; flex-shrink: 0; scroll-snap-align: start; transition: width 100ms linear; }
.card:focus { width: 160px; }
.scroller { overflow-x: auto; }
.smooth { scroll-behavior: smooth; }
@media (min-width: 700px) { .media { scroll-behavior: smooth; } }
.moves { position: relative; left: 0; width: 10px; height: 10px; transition: width 200ms linear; }
.right { width: 210px; }
@media (prefers-reduced-motion: reduce) { .still { transition: none; } }
.leaver { width: 200px; height: 40px; flex-shrink: 0; transition: width 200ms linear; }
.leaver:leaving { width: 0px; }
.press:active { height: 90px; }
.line { display: flex; width: 500px; height: 100px; }
.sheet { display: flex; width: 300px; height: 100px; }
.far { display: flex; width: 500px; height: 100px; }
.cell { width: 120px; height: 100px; flex-shrink: 0; }
.tint { color: #ff0000; transition: color 200ms linear; }
.tinted { color: #00ff00; }
.runs { width: 10px; height: 10px; animation: grow 200ms linear 100ms both; }
.modal { position: absolute; inset: 0; display: flex; flex-direction: column; background-color: #222222; }
.body { display: flex; flex-direction: column; row-gap: 8px; width: 340px; height: 150px; overflow-y: auto; }
.item { width: 200px; height: 48px; flex-shrink: 0; }
.gridRow { display: flex; column-gap: 8px; height: 48px; flex-shrink: 0; }
.wide { display: flex; align-items: flex-start; width: 260px; height: 120px; flex-shrink: 0; overflow-x: auto; }
.tile { width: 100px; height: 48px; flex-shrink: 0; }
.grow:focus-visible { transform: scale(1.1); }
.clip { display: flex; flex-direction: column; height: 150px; overflow: hidden; }
.pair { row-gap: 16px; align-items: center; }
.pairRow { display: flex; column-gap: 16px; }
.half { width: 200px; }
.apart { display: flex; column-gap: 250px; }
.huge:focus-visible { transform: scale(1.6); }
.offset { margin-top: 10px; margin-left: 110px; }
.fields { display: flex; flex-direction: column; align-items: flex-start; row-gap: 10px; }
.under { display: flex; align-items: flex-start; }
.padded { width: 100px; height: 30px; padding: 0 40px; box-sizing: border-box; flex-shrink: 0; }
.level { width: 20px; height: 20px; margin-left: 40px; margin-top: 20px; }
.lower { width: 40px; margin-left: 10px; }
.form { display: flex; width: 500px; flex-direction: column; }
.entry { width: 300px; height: 24px; flex-shrink: 0; }
.entries { width: 300px; height: 60px; flex-direction: column; }
@keyframes grow { from { width: 10px; } to { width: 210px; } }
`;

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** A whole Kiln project: `kiln.config.json`, `tsconfig.json` and the screens. */
export function writeBehaviourScreens(directory) {
  const target = join(directory, "src/screens");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "core/api/jsx-runtime.d.ts")] },
    },
    include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({
    version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
  }));
  for (const [name, source] of Object.entries(screens)) writeFileSync(join(target, `${name}.tsx`), source);
  writeFileSync(join(target, "Behaviour.module.css"), css);
  writeFileSync(join(target, "KeyControls.module.css"), keyCss);
}
