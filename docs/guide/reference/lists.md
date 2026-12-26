# Lists

`For` renders all items. `VirtualList` renders only what is near the viewport: use it for data.

<!-- gen:props-VirtualList -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `id` | `string \| null` | — | name of the list; needed by `listId` of a `FocusGroup` and to restore position |
| `class` | `Class` | — | size and paint of the viewport; `row-gap`/`column-gap` = space between items |
| `items` * | `readonly T[] \| null \| undefined` | — | data; `null`, `undefined` or empty shows `fallback` |
| `keyed` * | `(item: T) => string \| number` | — | stable unique key of an item; a duplicate shows `fallback` (`K201` in the log) |
| `contentType` | `(item: T) => string` | — | items of one type reuse each other's views |
| `direction` | `"horizontal" \| "vertical"` | `"vertical"` | write it as a string literal |
| `itemSize` | `number` | — | fixed size along the list, dp / CSS px; fastest |
| `estimatedItemSize` | `number` | web 100, Android 150 | guess for measured items |
| `overscan` | `number` | web 2; Android 2 ahead, 1 behind | items kept composed outside the viewport |
| `prefetch` | `number` | `overscan`, else 2 | items prepared ahead; also how early `onReachEnd` fires |
| `anchorKey` | `string \| number` | — | key to keep in view, to restore a position |
| `onAnchorChange` | `(key: string, offset: number) => void` | — | first visible key and its offset |
| `onReachEnd` | `() => void` | — | called once per list length when the end is near |
| `onVisibleKeys` | `(keys: readonly string[]) => void` | — | keys of mounted items |
| `fallback` | `Children` | nothing | shown when there are no items |
| `children` * | `(item: Accessor<T>, index: Accessor<number>) => Children` | — | `(item, index) => …`; both are functions: `item()`, `index()` |
<!-- /gen -->

`*` = required.

## How it works

- **Android:** `LazyRow`/`LazyColumn`; the focused item is pinned.
- With `itemSize` the box of each item along the list is exactly that long on both targets: percentages of the item's root count from it, and a longer root overflows it. Without it an item is as long as its root.
- **Web:** virtual window with spacers; measured sizes are cached per key.
- Position: after data changes the first visible key stays in place; after Back the saved focus key is restored.
- Empty list or duplicate key shows `fallback` (duplicates log `K201`).

## Rules

- Give the list a size in CSS (`height`, `flex: 1`, `max-height`). Without a limit along the scrolling axis it is as long as its items and nothing is virtualised.
- A list without a size across the scrolling axis takes it from its items, as in the browser.
- `keyed` returns a stable id, never the index.
- `children` receives functions: `item().title`, `index()`.
- Space between items: `column-gap`/`row-gap` on the list class. Padding of the list is content padding: items move through it and are clipped at the inner edge of the border, as in any [scrolling element](layout.md#scrolling).
- Fixed-size cards: set `itemSize`.
- Keep items small: they are composed while scrolling. Images need a CSS size.
- Set `prefetch` above `overscan` to load the next page earlier.
- State inside an item dies when it leaves the window; keep it higher or in module state ([state](state.md)).

## Rows of focusable cards

The most common TV screen: a vertical list of rows, a horizontal list of cards in each row. Copy it whole.

- `FocusGroup` does not scroll, and neither does a `div` around it help. The row that scrolls is a horizontal `VirtualList`.
- One empty `FocusGroup` per row, outside the lists, declares the order of focus: `targets` are the card ids, `listId` the inner list, `outerListId` the outer list, `outerKey` the key of the row.
- Card ids are unique on the whole screen. Snapping is declared on the list, `scroll-snap-align` on the root element of its item.

```css
.screen { display: flex; flex-direction: column; }
.rows { height: 480px; scroll-snap-type: y mandatory; }
.row { display: flex; flex-direction: column; row-gap: 8px; height: 240px; scroll-snap-align: start; }
.cards { height: 200px; column-gap: 12px; scroll-padding: 24px; scroll-snap-type: x mandatory; }
.card { width: 120px; height: 180px; flex-shrink: 0; scroll-snap-align: start; border: 2px solid transparent; }
.card:focus-visible { border-color: #ffffff; }
```

```tsx
import { FocusGroup, For, VirtualList } from "@plasma-media/kiln";
import styles from "./Example.module.css";

type Card = { id: string; title: string };
type Row = { id: string; title: string; cards: Card[] };

export function Example(props: { rows: Row[] }) {
  return <div class={styles.screen}>
    <For each={props.rows} keyed={(row: Row) => row.id}>
      {(row, index) => <FocusGroup id={"focus-" + row().id} kind="shelf"
        targets={row().cards.map((card: Card) => card.id)}
        up={index() > 0 ? "focus-" + props.rows[index() - 1].id : undefined}
        down={index() < props.rows.length - 1 ? "focus-" + props.rows[index() + 1].id : undefined}
        initialFocus={index() === 0 && row().cards.length > 0 ? row().cards[0].id : undefined}
        listId={row().id} outerListId="rows" outerKey={row().id} />}
    </For>
    <VirtualList id="rows" class={styles.rows} items={props.rows} keyed={(row: Row) => row.id} itemSize={240}>
      {row => <div class={styles.row}>
        <span>{row().title}</span>
        <VirtualList id={row().id} class={styles.cards} direction="horizontal" items={row().cards}
          keyed={(card: Card) => card.id} itemSize={120}>
          {card => <button id={card().id} class={styles.card} aria-label={card().title} />}
        </VirtualList>
      </div>}
    </VirtualList>
  </div>;
}
```

## Paging

Load pages with `useInfiniteQuery` ([data](data.md)); call `fetchNextPage` from `onReachEnd` when `hasNextPage`.
