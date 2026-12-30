# Scrolling and lists

Two tools:

| need | use |
| --- | --- |
| a few items, fixed set | `overflow-x: auto` or `overflow-y: auto` on a `div` |
| data of any length, rows of posters | `VirtualList` |

One element scrolls along one axis. Focus scrolls the container to the focused element; control where it lands with `scroll-snap-align` and `scroll-padding`. Scrolling is instant unless you write `scroll-behavior: smooth`. A smooth scroll is the same on every target: a spring which makes 99 % of its way in 275 ms, whatever the distance, and keeps its speed when focus moves again on the way, however long a key is held.

```css
.list { height: 400px; row-gap: 8px; scroll-padding: 16px; }
.item { height: 64px; scroll-snap-align: start; justify-content: center; }
.item:focus-visible { background-color: #333; }
```

```tsx
import { VirtualList } from "@plasma-media/kiln";
import styles from "./Example.module.css";

type Item = { id: string; title: string };

export function Example(props: { items: Item[] }) {
  return <VirtualList id="list" class={styles.list} items={props.items} keyed={(item: Item) => item.id} itemSize={64}>
    {item => <button id={item().id} class={styles.item}><span>{item().title}</span></button>}
  </VirtualList>;
}
```

Rows of rows, paging and every attribute: [lists reference](reference/lists.md). Touch snapping on Android exists only in `VirtualList`.
