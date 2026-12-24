import { For, Show, createMemo, createSignal, useInfiniteQuery } from "@plasma-media/kiln";
import { loadPage } from "./store";
import type { Page, Product } from "./store";
import s from "./P.module.css";

export function Feed() {
  const query = useInfiniteQuery<Page<Product>, number>({
    queryKey: ["feed"],
    initialPageParam: 0,
    queryFn: page => loadPage(page),
    getNextPageParam: last => last.next,
  });
  const items = createMemo(() => query().pages.flatMap(page => page.items));
  const [picked, setPicked] = createSignal<Product[]>([]);
  const pick = () => {
    const first = items()[0];
    if (first === undefined) return;
    setPicked([...picked(), first]);
  };
  const total = () => picked().reduce((sum, p) => sum + p.price, 0);
  return <div class={s.col}>
    <button id="more" class={s.line} onClick={() => query().fetchNextPage()}><span>{String(items().length)}</span></button>
    <button id="pick" class={s.line} onClick={pick}><span>{String(total())}</span></button>
    <For each={items()} keyed={(p: Product) => p.id}>{p => <span class={s.line}>{p().title}</span>}</For>
    <Show when={query().isLoading}><span class={s.line}>{query().status}</span></Show>
  </div>;
}
