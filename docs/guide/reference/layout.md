# Layout

Kiln builds flexbox the way a browser does, checked against Chromium on fixtures (rectangles within 4 dp; text may wrap one word differently). No CSS grid, `float`, `position: sticky`, `::before`, `::after`.

## Block or flex

- Without `display`, a `div` is a block: children in a column, full width.
- `display: flex` gives a row; `flex-direction: column` a column.
- A block accepts no flex properties (`gap`, `justify-content`, …) and its children no `flex`, `flex-grow`, `align-self`.

```css
.row { display: flex; column-gap: 12px; align-items: center; }
.grow { flex-grow: 1; }
```

```tsx
import styles from "./Example.module.css";

export function Example(props: { title: string; meta: string }) {
  return <div class={styles.row}>
    <span class={styles.grow}>{props.title}</span>
    <span>{props.meta}</span>
  </div>;
}
```

## KCSS0027: what a block rejects

Where the browser would lay out a block differently from a column, the build fails:

- flex properties on a block or on its children;
- inline flow: inline children (`span`, `img`, `input`, `inline-*`) that may be neighbours, a single `img`/`input`, a `span` with size, spacing, background, border or font size, text next to an inline element;
- margin collapsing: vertical margins of neighbours, or a first/last margin leaking out of the parent;
- `margin: auto` without `width`, and vertical `margin: auto`;
- `button`, `img` or `input` without `width` when it is the root of a component or the parent block depends on a condition;
- two text expressions next to each other directly in a `div` or `button` (a browser joins them).

A lone `span` that only sets colour or weight is allowed. Margins are kept inside a parent only by its `padding`, `border`, `overflow: hidden` or `position: absolute`, in every variant of the parent. Neighbours are counted over all cases: two ternary branches or `Show` and its `fallback` are never neighbours; `For` copies are.

The fix is almost always `display: flex` (plus `flex-direction: column`) on the parent.

```css
.list { row-gap: 8px; }
```

```tsx error=KCSS0027
import styles from "./Example.module.css";

export function Example(props: { a: string; b: string }) {
  return <div class={styles.list}><div>{props.a}</div><div>{props.b}</div></div>;
}
```

## Scrolling

`overflow-x: auto` or `overflow-y: auto` on a `div`-like element makes it scroll. One axis only, the same in every state of the element; declaring it only in `@media` or in a conditional class, or `overflow` together with `overflow-x`/`-y`, is `KCSS0026`. The other axis is `hidden` on both targets (a browser would make it `auto`). Give the element a size. A child with `flex-grow` takes what is left of that size; when the content is longer, nothing grows and it scrolls. As in the browser, the element scrolls its padding box: `padding` is a part of the scrolled content, and both axes are clipped at the inner edge of the `border` (rounded with `border-radius`), so a focus ring or a shadow of a child needs room inside the padding. Long data lists use [`VirtualList`](lists.md).

```css
.shelf { display: flex; column-gap: 12px; overflow-x: auto; scroll-padding: 24px; }
.card { width: 120px; height: 180px; flex-shrink: 0; scroll-snap-align: start; }
```

```tsx
import styles from "./Example.module.css";

export function Example() {
  return <div class={styles.shelf}>
    <button class={styles.card} />
    <button class={styles.card} />
  </div>;
}
```

`scroll-padding`, `scroll-snap-type` and `scroll-behavior` work only on a scrolling element or `VirtualList` (`KCSS0020`). `scroll-behavior` is `auto` (instant) unless you write `smooth`. Touch snap on Android exists only in `VirtualList`.

## Position and size

- `position: absolute` needs a parent with `position: relative` or `absolute` (`KCSS0002`).
- `px` is dp on Android; `%` works for sizes and padding; `calc()` mixes `px` and `%`.
- Negative `z-index` over a parent background is `KCSS0017`.
- `display: none` keeps the element mounted on the web. On Android it is removed: state inside it is lost and images do not load. Keep such state higher up.

## Screen root

The page of Kiln is as large as the window: the web styles give `html` and `body` `height: 100%`, and the element you mount into needs it too (`#app { height: 100% }`); on Android the page has the size the host gives the screen.

The root of a screen is a block in that page, as in a browser: percentages of its width, height, `min-*`, `max-*` and `padding` work, `max-width` narrows it, `margin: 0 auto` centres it, and `position: absolute` places it against the window. This holds through wrapper components, a `Show` or fragment at the root, and a screen which another component also renders.

What is passed as `children` takes its percentages from the element around `{props.children}`. `position: absolute` on it is a build error (`KCSS0027`): pass an element with `position: relative` which holds it. So is a percentage size on it when that element changes its `flex-direction` under `@media` or a class: pass an element which holds it.

## Responsive

Sizes and spacing: `@media (min-width: 840px)` and friends. A different structure: [`useWindowClass` and `useTvMode`](platform.md).

## Known differences

- A long word without spaces (URL, file name) may break at `/ . _` on Android where a browser keeps one line.
- An element whose size comes only from an `absolute` child, and `baseline` alignment of a component root, may differ.
- `box-shadow` blur differs slightly (up to about 17/255 per channel).

All cases with numbers: `docs/dev/compose-differences.md` (Russian).
