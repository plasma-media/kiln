import { Loading, VirtualList, createMemo, useQuery } from "@plasma-media/kiln";
import { loadCards } from "./data";
import type { Card, Row } from "./types";
import styles from "./Queries.module.css";

function Shelf(props: { row: Row | null }) {
  return <div class={styles.screen}>
    <span>{props.row?.title ?? ""}</span>
    <VirtualList id="shelf" class={styles.list} direction="horizontal" items={props.row?.cards} keyed={(card: Card) => card.id}>
      {card => <div class={styles.card}><span>{card().title + (card().note ?? "")}</span></div>}
    </VirtualList>
  </div>;
}

export function Queries() {
  const cards = useQuery({ queryKey: ["cards"], queryFn: () => loadCards() });
  const inline = useQuery<Card[]>({ queryKey: ["inline"], queryFn: async () => ["i1"].map(id => ({ id, title: id, note: "!" })) });
  const row = createMemo<Row>(() => ({ id: "r", title: "shelf", cards: [...(cards().data ?? []), ...(inline().data ?? [])] }));
  return <Loading when={cards().isLoading || inline().isLoading} fallback={<div />}>
    <Shelf row={row()} />
  </Loading>;
}
