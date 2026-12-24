# Layout

Write CSS as for a browser, but remember that the browser's inline and block formatting is not here. Kiln builds flexbox exactly, and a plain block as a column. When it could not lay something out like a browser, the build stops with `KCSS0027` instead of drawing something else.

**The one habit to learn:** put `display: flex` on every container that arranges more than one thing. Then `flex-direction`, `gap`, `align-items`, `justify-content` work as usual.

```css
.card { display: flex; flex-direction: column; row-gap: 8px; width: 160px; }
.poster { width: 160px; height: 240px; object-fit: cover; border-radius: 8px; }
.title { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
```

```tsx
import styles from "./Example.module.css";

export function Example(props: { image: string; title: string }) {
  return <div class={styles.card}>
    <img class={styles.poster} src={props.image} alt={props.title} />
    <span class={styles.title}>{props.title}</span>
  </div>;
}
```

- `px` are dp on Android; TV designs are usually 960×540 dp.
- Responsive sizes: `@media (min-width: 840px)`.
- Layers (hero image, gradient, text): `position: relative` parent, `position: absolute` children, non-negative `z-index`.
- No grid. For a grid of cards use `flex-wrap: wrap` or rows in a [`VirtualList`](scrolling-and-lists.md).

Details: [layout reference](reference/layout.md), [CSS list](reference/css.md).
