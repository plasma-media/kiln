import { For, createMemo, createSignal } from "@plasma-media/kiln";
import { products } from "./store";
import type { Mode, Product } from "./store";
import s from "./P.module.css";

type Line = Product & { count: number };

export function Cart() {
  const [lines, setLines] = createSignal<Line[]>([]);
  const [mode, setMode] = createSignal<Mode>({ kind: "view" });
  const [counts, setCounts] = createSignal<Record<string, number>>({});
  const [chosen, setChosen] = createSignal(new Set<string>());
  const add = (product: Product) => {
    setLines(prev => {
      const found = prev.find(line => line.id === product.id) ?? null;
      if (found !== null) return prev.map(line => line === found ? { ...line, count: line.count + 1 } : line);
      return [...prev, { ...product, count: 1 }];
    });
    setCounts(prev => ({ ...prev, [product.id]: (prev[product.id] ?? 0) + 1 }));
    setChosen(prev => new Set([...prev, product.id]));
    setMode({ kind: "edit", id: product.id, draft: product.title });
  };
  const total = createMemo(() => lines().reduce((sum, line) => sum + line.price * line.count, 0));
  const title = () => {
    const current = mode();
    switch (current.kind) {
      case "view": return "view";
      case "edit": return current.draft + current.id;
    }
  };
  return <div class={s.col}>
    <button id="tea" class={s.line} onClick={() => add(products[0])}><span>{title()}</span></button>
    <button id="milk" class={s.line} onClick={() => add(products[1])}><span>{String(total())}</span></button>
    <button id="done" class={s.line} onClick={() => setMode({ kind: "view" })}><span>{String(chosen().size)}</span></button>
    <For each={lines()} keyed={(line: Line) => line.id}>
      {line => <span class={s.line}>{line().title + String(line().count) + String(counts()[line().id] ?? 0)}</span>}
    </For>
  </div>;
}
