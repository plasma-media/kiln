import { For, VirtualList, createMemo, createSignal, usePlatform } from "@plasma-media/kiln";
import { UNIT, setShared, shared, useSide } from "./sizedShared";
import s from "./Sized.module.css";

type Item = { id: string; side: number };
const items: Item[] = [{ id: "i1", side: 14 }, { id: "i2", side: 18 }];
const BASE: number = 16;
const local = "px";

function SizedRoot(props: { side: number }) {
  return <div class={s.fill} style={{ width: `${props.side}px`, height: `${props.side / 2}px` }} />;
}

function Defaulted(props: { side: number; extra?: number }) {
  const extra = (): number => props.extra ?? 6;
  return <div class={s.line}>
    <div class={s.fill} style={{ width: `${props.side + extra()}px`, height: `${(props.extra ?? 8) * 2}px` }} />
    <span class={s.tag}>{String("defaulted")}</span>
  </div>;
}

function Given(props: { side?: number; more: number }) {
  const size = (): number => props.side ?? 20;
  return <div class={s.line}>
    <div class={s.fill} style={{ width: `${size()}px`, height: `${size()}px` }} />
    <span class={s.tag}>{String("accessor")}</span>
    <div class={s.fill} style={{ width: `${props.more}px`, height: `${props.side ?? 12}px` }} />
    <span class={s.tag}>{String("prop")}</span>
  </div>;
}

export function Sized() {
  const [n, setN] = createSignal(0);
  const twice = createMemo(() => 20 + n() * 20);
  const hooked = useSide(n);
  const platform = usePlatform();
  const perPlatform = (): number => platform === "tizen" ? 1 : twice();
  return <div class={s.screen}>
    <button id="grow" onClick={() => { setN(v => v + 1); setShared(v => v + 6); }}><span>{String("grow")}</span></button>
    <Given more={24 + n() * 8} />
    <Defaulted side={20 + n() * 10} />
    <SizedRoot side={30 + n() * 10} />
    <div class={s.line}>
      <div class={s.fill} style={{ width: `${twice()}px`, height: `${n() * 4 + 10}px` }} />
      <span class={s.tag}>{String("memo")}</span>
      <div class={s.fill} style={{ width: `${hooked()}px`, height: "10px" }} />
      <span class={s.tag}>{String("hook")}</span>
      <div class={s.fill} style={{ width: `${shared()}px`, height: `${BASE * UNIT}px` }} />
      <span class={s.tag}>{String("module")}</span>
      <div class={s.fill} style={{ width: `${perPlatform()}px`, height: "10px" }} />
      <span class={s.tag}>{String("platform")}</span>
    </div>
    <div class={s.block}>
      <div class={s.fill} style={{ width: `${25 + n() * 25}%`, height: `${10 + n() * 5}px` }} />
      <span class={s.tag}>{String("percent")}</span>
    </div>
    <div class={s.line}>
      <div class={s.fill} style={{ width: `${10 + n() * 5}%`, height: `${BASE}px` }} />
      <span class={s.tag}>{String("flex percent")}</span>
    </div>
    <For each={items}>{item => <div class={s.line}>
      <div class={s.fill} style={{ width: `${item.side + n() * 10}px`, height: `${item.side}px` }} />
      <span class={s.tag}>{item.id}</span>
    </div>}</For>
    <VirtualList id="sizedList" class={s.list} direction="horizontal" items={items} keyed={(item: Item) => item.id}>
      {item => <div class={s.line}>
        <div class={s.fill} style={{ width: `${item().side + n() * 10}px`, height: `${item().side}px` }} />
        <span class={s.tag}>{String("v" + item().id)}</span>
      </div>}
    </VirtualList>
    <div class={s.line}>
      <img class={s.pic} src="none.png" alt="" style={{ width: `${twice()}px`, height: `${hooked()}px` }} />
      <span class={s.tag}>{String("img")}</span>
      <svg aria-hidden="true" class={s.pic} viewBox="0 0 10 10" style={{ width: `${twice()}px`, height: `${twice()}px` }}><rect x="0" y="0" width="10" height="10" /></svg>
      <span class={s.tag}>{String("svg")}</span>
      <button class={s.flat} style={{ width: `${hooked()}px`, height: `${BASE + n()}px` }} />
      <span class={s.tag}>{String("button")}</span>
      <input class={s.flat} value={local} style={{ width: `${twice()}px`, height: `${hooked()}px` }} />
      <span class={s.tag}>{String("input")}</span>
    </div>
  </div>;
}
