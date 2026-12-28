# Focus and remote control

## What a generated screen does

Android and web (`dom`) both drive the remote by themselves: the application writes no focus code.

- Arrows move between the controls listed in `FocusGroup` `targets`; OK activates; `initialFocus` takes focus when the screen opens.
- A button outside every group takes OK once something has focused it (`ref={el => el.focus()}`, a tap, a mouse); the arrows do not reach it. The build warns about it ([below](#warning-the-arrows-do-not-reach-a-control)).
- `initialFocus` and a move to an item which a `VirtualList` has not rendered scroll the list by the least distance, following `scroll-snap-align`, `scroll-padding` and `scroll-behavior`. Name the list in `listId`.
- OK held on a button with `onContextMenu` runs that handler instead of `onClick` ([context menu](elements.md#context-menu)).
- A `<dialog>` keeps the focus inside, takes its own `initialFocus` and gives the focus back to the control which opened it.
- A `button` or `input` with an `id` in a group follows the group rules. In a text field left, right and Enter edit the text; up and down leave the field.
- Back runs `useBackHandler` handlers, with or without the [router](routes.md). A Back nobody takes goes to the browser or the system; an open dialog keeps the focus.

Web details: Tab, the mouse and native scrolling of a page without a `FocusGroup` are unchanged; `textarea` and `select` keep all their arrows. Back is `Escape`, `GoBack`, `BrowserBack` and the Tizen and webOS back keys. An application which calls `createDomFocus` itself keeps its own handling inside its root. On both Android and web the arrows reach only controls listed in a group.

## FocusGroup

<!-- gen:props-FocusGroup -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `id` | `string \| null` | — | name of the group; other groups point to it |
| `class` | `Class` | — | layout of the group, as for `div` |
| `aria-label` | `string \| null` | — | label for screen readers |
| `ref` | `(element: ElementRef) => void` | — | `{ focus() }` of the element |
| `children` | `Children` | — | content; may be empty (a group is only a declaration) |
| `kind` | `"shelf" \| "grid" \| "rail" \| "modal" \| "anchor" \| "spatial"` | `"shelf"` | rules of movement, table below |
| `targets` | `readonly string[]` | — | `id`s of the controls of the group, in order; without `id` and `targets` the group does nothing |
| `left` | `string` | — | `id` of the group to go to at the left edge |
| `right` | `string` | — | the same, right edge |
| `up` | `string` | — | the same, top edge |
| `down` | `string` | — | the same, bottom edge |
| `entry` | `string` | first usable target | target of the first entry |
| `initialFocus` | `string` | — | target which takes focus when the screen opens |
| `listId` | `string` | — | `VirtualList` which holds the targets; focus scrolls it first |
| `outerListId` | `string` | — | outer list which holds that list |
| `outerKey` | `string` | — | key of the row in the outer list |
<!-- /gen -->

| kind | movement |
| --- | --- |
| `shelf` | one row; first entry goes to `entry` or the first usable target, later entries restore the last one |
| `grid` | moving up/down keeps the column |
| `rail` | vertical menu; right returns to the last content position |
| `spatial` | by position: the neighbour in the same row or column first, else the nearest one that way |
| `modal` | own focus layer with an initial target |
| `anchor` | system placeholder while a target loads; arrows and OK skip it |

A group does not scroll: for a row of cards use a horizontal `VirtualList`, recipe in [lists](lists.md#rows-of-focusable-cards).

`spatial` chooses as `FocusFinder` of Android does, the same on both targets. It compares the border boxes of the targets; for `ArrowRight` (the other arrows mirror it):

1. A target is a candidate when both its left and right edges are further right than those of the focused one (a focused target of zero width may share its left edge).
2. A candidate in the row of the focused target, overlapping it vertically by more than nothing, beats one outside the row. For `ArrowUp` and `ArrowDown` the column wins the same way, except against a candidate which lies wholly beyond the focused target and ends sooner: when the gap to the one in the column is not smaller than the distance to the far edge of the other (counted as at least 1 px), rule 3 decides between them.
3. Otherwise the smallest `13 × major² + minor²` wins: `major` is the gap between the facing edges (0 when they overlap), `minor` the distance between the centres across the arrow. Equal values keep the earlier one in `targets`.

Targets are compared one after another in the order of `targets`, each with the best so far. There is no wrapping: with no candidate the arrow takes `left`, `right`, `up` or `down` of the group, else the focus stays. So a target which lies inside another does not lead out of it by an arrow towards an edge they do not cross, and the opposite arrow does not always return. Directions are those of the screen.

The box is measured where the target is drawn, without its own `scale`: a tile which grows on focus keeps its row. It is measured also outside the visible part of a scrolling container: the focus moves there and the container scrolls. `spatial` does not work over a `VirtualList`: an item which the list has not composed has no position, and a disposed one keeps its old position, so the arrows can stop or jump. For a long list use `shelf` with `listId`.

Entering a `spatial` group from another group goes to its `entry`, else to the target whose centre is nearest horizontally to the one left; only `spatial` groups are measured, so coming from another kind it is the leftmost target.

A group needs `id` and `targets`; without them it has no effect. A group may be an empty declaration next to a list:

```tsx
import { FocusGroup, VirtualList } from "@plasma-media/kiln";

export function Example(props: { ids: string[] }) {
  return <div>
    <FocusGroup id="row" kind="shelf" targets={props.ids} listId="list" initialFocus={props.ids[0]} />
    <VirtualList id="list" direction="horizontal" items={props.ids} keyed={(id: string) => id}>
      {id => <button id={id()} aria-label={id()} />}
    </VirtualList>
  </div>;
}
```

## Targets and ids

- A target is a control with `id`. `id` must be unique on the screen (`KFOC0001`).
- Keep list ids stable and equal to the `keyed` value or derived from it.
- The element keeps focus while data around it changes, if keys stay.
- `ref={el => …}` gives `{ focus() }` for focus from code.
- Only `<button>` and `<input>` take focus, so only they have `onFocus`/`onBlur`; on a `<div>`, a list or a group it is a build error.
- `onFocus`/`onBlur` are synchronous: no `await`, no async calls (`KLOG0022`). Delay work with `setTimeout`.

## Warning: the arrows do not reach a control

`KFOC0005` is a warning of `kiln check` and every build; output and exit code do not change. It points at a
`<button>` or `<input>` of a screen with a `FocusGroup`, when the element has no `id`, or its literal `id`
is in no `targets` of that screen. A screen is a route component, or one which no other component uses.

With `id={props.id}` (any name, any chain of components), it points at the outermost call where the value
stops coming from properties: that call passes no `id` (`this <Button>: it passes no id to its <button>`),
or a literal which no `targets` lists.

It is given only when certain, so silence does not prove that everything is reachable. No warning for:

- a computed `id` (signal, template, `props.id ?? x`), a spread on the element or on a call which passes the `id`;
- `id={props.id}` in a component which is itself the screen;
- a condition reading a property the call fixes, when the build cannot work it out;
- a literal `id` on a screen with computed `targets` (also a named array without `as const`);
- a screen without a `FocusGroup`: it may be for mouse or touch;
- a `disabled` or never shown element: a constant condition, a property the caller does not give, `display: none` (also under a media query);
- a branch on `usePlatform()`, `useWindowClass()` or `useTvMode()`, except the TV branch of `useTvMode()`.

A component on several screens gets one warning, and none when one of them lists the `id`.

## Look

Style `:focus-visible`: it appears for remote and keyboard, not for touch. Keep the indicator inside the element or with room around it: a scrolling container clips. Scrolling to the focused element follows `scroll-snap-align` and `scroll-padding`.

## Back

`useBackHandler(() => boolean, depth?)`: return `true` when you handled it (closed a dialog); Back never closes a dialog by itself. One press closes one layer; a held key counts once, and the first Back of an open keyboard only hides it. With the [router](routes.md) the order is: system input, top layer, screen handlers, history. Without it: handlers of greater `depth` first, among equal depth the last registered first.

## Player keys, a stepper, and a PIN

`useKeyHandler(handler, depth?)` runs on keydown even when the screen has no focused control. Higher
depth runs first. At equal depth the most recently registered handler runs first. Return `true` to
reserve the press through release. The handler also receives its repeats while its route and dialog
remain active. Return `false` to pass a new press to the focused control.

A focused `<button>` can use synchronous `onKeyDown` and `onKeyUp`. The `KilnKeyEvent` has only `key`,
`repeat` and `preventDefault()`. Preventing keydown keeps the arrow from moving focus and keeps OK
from clicking or starting `onContextMenu`. An intercepted whole press never reaches the button.
The `KilnKey` union checks key names at build time. D-pad center is `Enter` and the space key is `" "`.

A key pressed with Ctrl, Alt or Meta belongs to the browser or the system. Neither `useKeyHandler` nor
`onKeyDown` and `onKeyUp` get it, and Kiln does not cancel its default action: `Ctrl+5` is not `5`. Shift
is not a combination (`A`, `!`), nor is AltGr when it types a printable character. Media keys are always
delivered. The first keydown decides for the whole press: a modifier pressed or released while the key
is down changes nothing. `KilnKeyEvent` has no modifier fields. Focus movement is a separate thing, see
[compose differences](../../dev/compose-differences.md).

When a dialog is open, only its own key handlers run. Key handlers are inactive while their owner is
leaving or its route is inactive. With a text field focused, the screen hook skips supported printable
keys, Left, Right, Enter, Backspace, Delete, Tab, Home, End, PageUp, PageDown and Insert. Up and Down
remain available for focus navigation. Back goes through `useBackHandler`. Home on a remote and volume are system keys.

See the [player, stepper and PIN example](key-controls.md).

## Practice

- One `FocusGroup` per visual row or column.
- Set `initialFocus` once per screen.
- React to focus with a delay before loading heavy content:

```tsx
import { createEffect, createSignal } from "@plasma-media/kiln";

export function Example(props: { ids: string[] }) {
  const [focused, setFocused] = createSignal("");
  const [shown, setShown] = createSignal("");
  createEffect(() => focused(), id => {
    const timer = setTimeout(() => setShown(id), 700);
    return () => clearTimeout(timer);
  });
  return <div>
    <span>{shown()}</span>
    <button id={props.ids[0]} aria-label={props.ids[0]} onFocus={() => setFocused(props.ids[0])} />
  </div>;
}
```

## Status

Focus scenarios, and the screens of a form with a dialog and of rows of cards, are tested on Robolectric and headless Chromium. Hardware: Google TV, 4K HDR for Android runs; web on a physical TV is not verified.

## Errors

<!-- gen:codes-KFOC -->
| code | message | do this |
| --- | --- | --- |
| `KFOC0001` | Duplicate focus target ID {id}. | give every control its own `id` |
| `KFOC0002` | Zone {zone} is unreachable from {source} in the current scope. | point the edge to a group of the same layer |
| `KFOC0003` | Initial target of zone {zone} is missing. | put the `initialFocus`/`entry` id in `targets` |
| `KFOC0004` | Focus targets in list {list} require a stable key. | give list items stable ids from `keyed` |
| `KFOC0005` (warning) | The arrow keys cannot reach {element}: {reason}. | give the control an `id` and list it in `targets` |
<!-- /gen -->
