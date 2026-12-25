import { VirtualList } from "@plasma-media/kiln";
import type { Children } from "@plasma-media/kiln";
import s from "./AmbientLayers.module.css";

const w = { a: "list", b: "dialog", t: "layers" };
const rows = [{ id: "x" }];

export function LayerLayout(props: { children?: Children }) {
  return <div class={s.layout}>{props.children}</div>;
}
export function LayerPadded(props: { label: string }) {
  return <div class={s.padded}><span>{props.label}</span></div>;
}

export function AmbientLayers() {
  return <LayerLayout>
    <VirtualList id="layer-list" class={s.list} items={rows} keyed={row => row.id}>
      {() => <div class={s.item}><LayerPadded label={w.a} /></div>}
    </VirtualList>
    <dialog class={s.dialog} aria-label={w.t}>
      <LayerPadded label={w.b} />
    </dialog>
  </LayerLayout>;
}
