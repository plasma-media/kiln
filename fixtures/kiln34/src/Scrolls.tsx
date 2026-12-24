import { For, VirtualList } from "@plasma-media/kiln";
import { movies } from "./model";
import type { Movie } from "./model";
import s from "./P.module.css";

function Strip(props: { id: string; items: Movie[] }) {
  return <VirtualList id={props.id} class={s.strip} direction="horizontal" items={props.items} keyed={(m: Movie) => m.id}>
    {m => <div class={s.card}><span>{m().title}</span></div>}
  </VirtualList>;
}
export function Scrolls() {
  const xs = movies();
  return <div class={s.scroll}>
    <For each={xs}>{x => <div class={s.block}><h2>{x.title}</h2><Strip id={"r" + x.id} items={xs} /></div>}</For>
    <VirtualList id="vv" class={s.vert} items={xs} keyed={(m: Movie) => m.id}>{m => <div class={s.card}><span>{m().title}</span></div>}</VirtualList>
    <span class={s.line}>{String(xs.length)}</span>
  </div>;
}
