# Focus and the remote

A TV has no pointer: focus is the cursor. Read the [focus reference](reference/focus.md) before building a screen for TV.

## What you do

1. Give every focusable control an `id`.
2. Declare one `FocusGroup` per row (`shelf`), grid (`grid`) or menu (`rail`) with the ids in `targets`.
3. Join groups with `up`, `down`, `left`, `right`.
4. Set `initialFocus` once.
5. Style `:focus-visible`.

```css
.row { display: flex; column-gap: 16px; padding: 24px; }
.card { width: 160px; height: 90px; border: 3px solid transparent; border-radius: 8px; }
.card:focus-visible { border-color: white; transform: scale(1.05); }
```

```tsx
import { FocusGroup } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example(props: { first: string; second: string; third: string }) {
  return <div>
    <FocusGroup id="top" class={styles.row} kind="shelf" targets={["a", "b"]} down="bottom" initialFocus="a">
      <button id="a" class={styles.card}><span>{props.first}</span></button>
      <button id="b" class={styles.card}><span>{props.second}</span></button>
    </FocusGroup>
    <FocusGroup id="bottom" class={styles.row} kind="shelf" targets={["c"]} up="top">
      <button id="c" class={styles.card}><span>{props.third}</span></button>
    </FocusGroup>
  </div>;
}
```

## Where it works

On Android this works out of the box. **On web, Tizen and webOS the compiler does not create the arrow-key controller: the host app must call `createDomFocus`** with the same groups. Without it the page has only native focus.

## Habits

- Do not move things under focus. Change rows above the focused one only after focus leaves.
- A card must not jump: reserve sizes; fade in images with your own `transition`.
- Load heavy content after a delay once focus stops (a timer in `createEffect`, see the reference).
- Back: `useBackHandler` closes your dialog and returns `true`.
