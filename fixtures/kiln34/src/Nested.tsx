import { FocusGroup, For, VirtualList, type Children } from "@plasma-media/kiln";
import { toRows } from "./data";
import type { Row } from "./types";
import styles from "./Nested.module.css";

function Panel(props: { title: string; children: Children }) {
  return <div class={styles.panel}><h2>{props.title}</h2>{props.children}</div>;
}

export function Nested() {
  const sections: Row[] = toRows(["x", "y"]).map(row => ({ ...row, title: row.title + "!" }));
  return <div class={styles.screen}>
    <For each={sections} keyed={(row: Row) => row.id}>
      {row => <Panel title={row().title}>
        <div class={styles.wide}>
          <FocusGroup id={"group-" + row().id} kind="shelf" targets={[]}>
            <VirtualList id={row().id} class={styles.tags} direction="horizontal" items={row().cards} keyed={card => card.id}>
              {card => <div class={styles.tag}><span>{card().title}</span></div>}
            </VirtualList>
          </FocusGroup>
        </div>
      </Panel>}
    </For>
    <span class={styles.line}>{String(sections.length)}</span>
  </div>;
}
