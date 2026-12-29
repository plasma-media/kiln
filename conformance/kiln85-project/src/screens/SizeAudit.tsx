import { Show, VirtualList, createSignal } from "@plasma-media/kiln";
import { mark } from "../state/audit85";
import s from "./Size.module.css";

export function SizeChildAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={s.screen}>
    <button class={s.small} id="motion" onClick={() => setActive(!active())} />
    <div id="moving-width" class={[s.box, { [s.wide]: mark("size.child-target") === "" && active() }]}>
      <span>{mark("size.child-text") + String("w")}</span>
    </div>
  </div>;
}

function SizedRoot(props: { active: boolean; id: string }) {
  return <div id={props.id} class={[s.box, { [s.wide]: mark("size.root-target") === "" && props.active }]}>
    <span>{mark("size.root-text") + String("w")}</span>
  </div>;
}

export function SizeParentAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={s.screen}>
    <button class={s.small} id="motion" onClick={() => setActive(!active())} />
    <div class={s.row}>
      <SizedRoot id="moving-width" active={active()} />
      <div class={s.grow} />
    </div>
  </div>;
}

const rows = ["first", "second"];

export function SizeListAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={s.screen}>
    <button class={s.small} id="motion" onClick={() => setActive(!active())} />
    <VirtualList items={rows} keyed={item => item} direction="horizontal" class={s.strip} itemSize={60}>
      {item => <SizedRoot id={item() === "first" ? "moving-width" : "moving-next"} active={active()} />}
    </VirtualList>
  </div>;
}

function InkText() {
  return <span>{mark("size.ink-text") + String("ink")}</span>;
}

export function SizeInkAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={s.screen}>
    <button class={s.small} id="motion" onClick={() => setActive(!active())} />
    <div id="moving-width" class={[s.ink, { [s.inkOn]: mark("size.ink-target") === "" && active() }]}>
      <InkText />
    </div>
  </div>;
}

function Sides(props: { active: boolean }) {
  return <div class={s.screen}>
    <div id="moving-width" class={[s.box, { [s.wide]: mark("size.sides-target") === "" && props.active }]} />
    <div class={[s.tall, { [s.tallOn]: props.active }]} />
    <div class={[s.padded, { [s.paddedOn]: props.active }]} />
    <div class={s.row}>
      <div class={[s.basis, { [s.basisOn]: props.active }]} />
      <div class={s.shrink} />
    </div>
    <span>{mark("size.sides-text") + String("sides")}</span>
  </div>;
}

export function SizeSidesAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={s.screen}>
    <button class={s.small} id="motion" onClick={() => setActive(!active())} />
    <Sides active={active()} />
  </div>;
}

export function SizeFocusAudit() {
  return <div class={s.screen}>
    <button class={s.card} id="motion">
      <div id="moving-width" class={s.face}>
        <span>{mark("size.focus-text") + String("w")}</span>
      </div>
    </button>
  </div>;
}

export function SizeFramesAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={s.screen}>
    <button class={s.small} id="motion" onClick={() => setActive(!active())} />
    <div id="tall" class={[s.tall, { [s.tallOn]: active() }]} />
    <div id="later" class={[s.later, { [s.wide]: active() }]} />
    <div id="padded" class={[s.padded, { [s.paddedOn]: active() }]} />
    <div class={s.row}>
      <div id="pushing" class={[s.box, { [s.wide]: active() }]} />
      <div id="grow" class={s.grow} />
      <div id="shrink" class={s.shrink} />
    </div>
    <div class={s.row}>
      <div id="basis" class={[s.basis, { [s.basisOn]: active() }]} />
      <div id="beside" class={s.grow} />
    </div>
    <div id="ratio" class={[s.ratio, { [s.wide]: active() }]} />
    <div id="holder" class={[s.box, { [s.wide]: active() }]}><div id="share" class={s.share} /></div>
    <div id="base" class={s.base}>
      <div class={[s.box, { [s.wide]: active() }]}><span>{String("one")}</span></div>
      <span id="after">{String("two")}</span>
    </div>
    <Show when={active()}><div id="born" class={s.born} /></Show>
  </div>;
}
