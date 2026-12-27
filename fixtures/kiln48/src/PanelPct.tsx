import { For, Show, VirtualList, createSignal, type Children } from "@plasma-media/kiln";
import s from "./PanelPct.module.css";

const TITLES = ["a", "b"];

/** The class which adds `padding` and the `@media` width are both on the way of the percentages. */
function Panel(props: { id: string; list: boolean; children?: Children }) {
  // The panel is not the root: its `auto` width of the `@media` would come from the stretch of the frame.
  return (
    <div class={s.frame}>
      <div id={props.id} class={s.panel}>
        <div class={s.body}>
          <Show when={true}>
            <div class={[s.extra, { [s.list]: props.list }]}>{props.children}</div>
          </Show>
        </div>
      </div>
    </div>
  );
}

function Plain(props: { id: string; children?: Children }) {
  return (
    <div id={props.id} class={s.panel}>{props.children}</div>
  );
}

function Tall(props: { pad: boolean; children?: Children }) {
  return (
    <div class={[s.tall, { [s.padded]: props.pad }]}>{props.children}</div>
  );
}

export function PanelPct() {
  const [list, setList] = createSignal(true);
  return (
    <div class={s.screen}>
      <button id="toggle" class={s.toggle} onClick={() => setList(!list())} />
      <div class={s.columns}>
        <div class={s.column}>
          <Panel id="p1" list={list()}>
            <For each={TITLES} keyed={(title: string) => title}>{title => <div id={"row-" + title()} class={s.row} />}</For>
            <div id="max" class={s.max} />
            <div id="min" class={s.min} />
            <div class={s.padder}><div id="padded" class={s.row} /></div>
            <div id="edge" class={s.edge} />
            <div class={s.rel}><div id="abs" class={s.abs} /></div>
          </Panel>
        </div>
        <div class={s.column}>
          <Plain id="p2">
            <For each={TITLES} keyed={(title: string) => title}>{title => <div id={"plain-" + title()} class={s.row} />}</For>
          </Plain>
          <Panel id="p3" list={!list()}>
            <Panel id="p4" list={list()}>
              <div id="nested" class={s.row} />
            </Panel>
          </Panel>
        </div>
        <div class={s.column}>
          <Tall pad={list()}><div id="full" class={s.full} /></Tall>
          <Panel id="p5" list={list()}>
            <VirtualList id="virtual" class={s.virtual} items={TITLES} keyed={(item: string) => item} itemSize={20}>
              {item => <div id={"v-" + item()} class={s.row} />}
            </VirtualList>
          </Panel>
        </div>
      </div>
    </div>
  );
}
