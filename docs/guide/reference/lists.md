# Lists

`For` renders all items. `VirtualList` renders only what is near the viewport: use it for data.

<!-- gen:props-VirtualList -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `id` | `string` | — | name of the list; needed by `listId` of a `FocusGroup` and to restore position |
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
- **Web:** virtual window with spacers; measured sizes are cached per key.
- Position: after data changes the first visible key stays in place; after Back the saved focus key is restored.
- Empty list or duplicate key shows `fallback` (duplicates log `K201`).

## Rules

- Give the list a size in CSS. A list in an unbounded parent cannot virtualise.
- `keyed` returns a stable id, never the index.
- `children` receives functions: `item().title`, `index()`.
- Space between items: `column-gap`/`row-gap` on the list class. Padding of the list is content padding.
- Fixed-size cards: set `itemSize`.
- Keep items small: they are composed while scrolling. Images need a CSS size.
- Set `prefetch` above `overscan` to load the next page earlier.
- State inside an item dies when it leaves the window; keep it higher or in module state ([state](state.md)).

## Rows of rows

```css
.rows { height: 480px; }
.row { display: flex; flex-direction: column; row-gap: 8px; }
.cards { height: 190px; column-gap: 12px; scroll-padding: 24px; }
.card { width: 120px; height: 180px; flex-shrink: 0; scroll-snap-align: start; }
```

```tsx
import { VirtualList } from "@plasma-media/kiln";
import styles from "./Example.module.css";

type Card = { id: string; title: string };
type Row = { id: string; title: string; cards: Card[] };

export function Example(props: { rows: Row[]; onEnd: () => void }) {
  return <VirtualList id="rows" class={styles.rows} items={props.rows} keyed={(row: Row) => row.id}
    estimatedItemSize={220} onReachEnd={props.onEnd}>
    {row => <div class={styles.row}>
      <span>{row().title}</span>
      <VirtualList id={row().id} class={styles.cards} direction="horizontal" items={row().cards}
        keyed={(card: Card) => card.id} itemSize={120}>
        {card => <button id={card().id} class={styles.card} aria-label={card().title} />}
      </VirtualList>
    </div>}
  </VirtualList>;
}
```

Pair each row with a `FocusGroup` ([focus](focus.md)) using `listId` = inner list, `outerListId="rows"`, `outerKey` = row id.

## Paging

Load pages with `useInfiniteQuery` ([data](data.md)); call `fetchNextPage` from `onReachEnd` when `hasNextPage`.
