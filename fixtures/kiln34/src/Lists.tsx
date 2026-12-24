import { For, Show, Switch, Match, VirtualList, createSignal } from "@plasma-media/kiln";
import { movies } from "./model";
import type { Movie } from "./model";
import s from "./P.module.css";

function Strip(props: { id: string; items: Movie[] }) {
  return <VirtualList id={props.id} class={s.strip} direction="horizontal" items={props.items} keyed={(m: Movie) => m.id}>
    {m => <div class={s.card}><span>{m().title}</span></div>}
  </VirtualList>;
}
export function Lists() {
  const [on] = createSignal(true);
  const xs = movies();
  return <div class={s.col}>
    <div class={s.row}><span class={s.line}>{xs[0].title}</span><Strip id="s1" items={xs} /><span class={s.line}>{xs[1].title}</span></div>
    <div class={s.center}><Strip id="s2" items={xs} /></div>
    <div class={s.block}><h2>{xs[2].title}</h2><Strip id="s3" items={xs} /></div>
    <Switch><Match when={on()}><div class={s.wrap}><Strip id="s4" items={xs} /><Strip id="s5" items={xs} /></div></Match></Switch>
    <div class={s.box}><div class={s.abs}><Strip id="s6" items={xs} /></div></div>
    <div class={s.fit}><Strip id="s7" items={[]} /><span class={s.line}>{xs[0].id}</span></div>
  </div>;
}
