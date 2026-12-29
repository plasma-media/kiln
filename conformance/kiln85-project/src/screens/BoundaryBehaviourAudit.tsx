import { For, Show, VirtualList, createContext, createEffect, createMemo, createSignal, onCleanup, useContext,
  type ElementRef } from "@plasma-media/kiln";
import { mark } from "../state/audit85";
import s from "./Boundary.module.css";

// KILN-94: what a boundary must not change. Every step writes one signal; the test records the boxes,
// the texts, the focus and the order of the marks after each.

const Tone = createContext("none");

function Probe(props: { name: string }) {
  const tone = useContext(Tone);
  createEffect(() => props.name, name => { mark("effect." + name); });
  onCleanup(() => { mark("cleanup.probe"); });
  return <span id={"probe-" + props.name} ref={(_element: ElementRef) => { mark("ref.probe." + props.name); }}>
    {props.name + " " + tone}
  </span>;
}

/** An item of a list: its root is framed, so lifetime, baseline, growth and focus must not notice. */
function Tile(props: { name: string; lit: boolean; count: number }) {
  createEffect(() => props.lit, lit => { mark("effect.tile." + props.name + "." + String(lit)); });
  onCleanup(() => { mark("cleanup.tile"); });
  return <button id={"tile-" + props.name} class={[s.tile, { [s.grown]: mark("tile.class") === "" && props.lit }]}
    ref={(_element: ElementRef) => { mark("ref.tile." + props.name); }}>
    <span id={"tile-text-" + props.name} class={s.major}>{props.name + String(props.count)}</span>
    <Show when={props.count > 1}>
      <Probe name={"in-" + props.name} />
    </Show>
  </button>;
}

export function BoundaryBehaviourAudit() {
  const [lit, setLit] = createSignal(false);
  const [shape, setShape] = createSignal(0);
  const [count, setCount] = createSignal(0);
  const [items, setItems] = createSignal(["a", "b", "c"]);
  const big = createMemo(() => shape() > 0);
  const element = (name: string) => (_element: ElementRef) => { mark("ref." + name); };
  createEffect(() => shape(), value => { mark("effect.shape." + String(value)); });
  return <Tone value="context">
    <div id="behaviour-ready" class={[s.page, { [s.padded]: mark("root.class") === "" && shape() === 1 }]}>
      <div class={s.bar}>
        <button id="next-shape" class={s.small} onClick={() => setShape(shape() + 1)} />
        <button id="next-count" class={s.small} onClick={() => setCount(count() + 1)} />
        <button id="reorder" class={s.small} onClick={() => setItems(["c", "a", "d"])} />
        <button id="light" class={s.small} onClick={() => setLit(!lit())} />
      </div>
      <div class={[s.line, { [s.spread]: mark("line.class") === "" && big() }]}>
        <span id="small-text" class={s.minor}>{String("small")}</span>
        <span id="big-text" class={s.major}>{String("Big ") + String(count())}</span>
        <div id="grow" class={s.grow}>{String("x")}</div>
      </div>
      <div class={[s.stack, { [s.hidden]: shape() === 3 }]}>
        <button id="moved" class={[s.wide, { [s.moved]: shape() === 1 }, { [s.shaped]: shape() === 2 }]}
          ref={element("moved")}>
          <span id="moved-text">{String("Moved ") + String(count())}</span>
        </button>
        <div id="under" class={[s.under, { [s.raised]: shape() === 2 }]} />
      </div>
      <div class={s.line}>
        <span id="beside" class={s.minor}>{String("beside")}</span>
        <For each={items()} keyed={(item: string) => item}>
          {item => <Tile name={"for-" + item()} lit={lit()} count={count()} />}
        </For>
      </div>
      <VirtualList class={s.strip} direction="horizontal" items={items()} itemSize={96} keyed={(item: string) => item}>
        {item => <Tile name={"virtual-" + item()} lit={lit()} count={count()} />}
      </VirtualList>
      <div class={[s.stack, { [s.tinted]: shape() > 1 }]} ref={element("kept")}>
        <span id="kept-first">{String("first")}</span>
        {String("loose ") + String(count())}
        <Show when={count() > 0}>
          <Probe name="shown" />
        </Show>
        <For each={items()} keyed={(item: string) => item}>
          {item => <Probe name={item()} />}
        </For>
        <span id="kept-last">{String("last")}</span>
      </div>
    </div>
  </Tone>;
}
