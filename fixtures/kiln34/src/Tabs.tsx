import { Match, Switch, VirtualList, createMemo, createSignal } from "@plasma-media/kiln";
import { toRows } from "./data";
import type { Row } from "./types";
import styles from "./Tabs.module.css";

export function Tabs() {
  const byId = new Map<string, Row>(toRows(["t", "u"]).map(row => [row.id, row]));
  const tabs = Array.from(byId.values()).map(row => ({ id: row.id, title: row.title, cards: row.cards }));
  const [current, setCurrent] = createSignal("t");
  const selected = createMemo<Row | null>(() => byId.get(current()) ?? null);
  const summary = (row: Row | null, fmt: (n?: number) => string = n => String(n ?? 0)) =>
    row === null ? fmt() : row.title + fmt(row.cards.length);
  return <div class={styles.screen}>
    <VirtualList id="tabs" class={styles.tabs} direction="horizontal" items={tabs} keyed={(row: Row) => row.id}>
      {row => <button id={"tab-" + row().id} class={styles.tab} onClick={() => setCurrent(row().id)}><span>{row().title}</span></button>}
    </VirtualList>
    <Switch>
      <Match when={current() === "t"}><p>{summary(selected())}</p></Match>
      <Match when={current() !== "t"}><p>{summary(null)}</p></Match>
    </Switch>
  </div>;
}
