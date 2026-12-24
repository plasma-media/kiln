import { VirtualList, createMemo, createSignal } from "@plasma-media/kiln";
import { initial } from "./store";
import type { Sort, Task } from "./store";
import s from "./P.module.css";

export function Filter() {
  const [sort, setSort] = createSignal<Sort>("title");
  const [query, setQuery] = createSignal("");
  const [hide, setHide] = createSignal(false);
  const shown = createMemo(() => initial
    .filter(task => !hide() || !task.done)
    .filter(task => task.title.toLowerCase().includes(query().toLowerCase()))
    .toSorted((a, b) => sort() === "title" ? a.title.localeCompare(b.title) : b.priority - a.priority));
  const stats = createMemo(() => ({ count: shown().length, first: shown()[0]?.title ?? "none" }));
  const groups = createMemo(() => {
    const out = new Map<boolean, Task[]>();
    for (const task of shown()) out.set(task.done, [...(out.get(task.done) ?? []), task]);
    return [...out.entries()].map(([done, items]) => ({ key: done ? "done" : "open", total: items.length }));
  });
  return <div class={s.col}>
    <input class={s.line} value={query()} onInput={setQuery} />
    <button id="sort" class={s.line} onClick={() => setSort(sort() === "title" ? "priority" : "title")}><span>{sort()}</span></button>
    <button id="hide" class={s.line} onClick={() => setHide(value => !value)}><span>{String(stats().count) + stats().first}</span></button>
    <span class={s.line}>{groups().map(g => g.key + String(g.total)).join(",")}</span>
    <VirtualList id="tasks" class={s.vert} items={shown()} keyed={(task: Task) => task.id}>
      {task => <div class={s.card}><span>{task().title}</span></div>}
    </VirtualList>
  </div>;
}
