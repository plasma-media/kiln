# Elements

Screens are `.tsx` files. Elements are lowercase HTML tags and are not imported. Styles come from CSS modules (`class={styles.name}`); inline `style` accepts only `{ width, height }` with `%` or `px` values (e.g. `style={{ width: `${pct()}%` }}`).

<!-- gen:tags -->
| tags | what it is |
| --- | --- |
| `div`, `section`, `nav`, `header`, `main` | block container (flex when `display: flex`; scrolls with `overflow-x/y: auto`) |
| `span`, `p`, `h1`, `h2`, `h3`, `h4`, `h5`, `h6` | text |
| `img` | image |
| `svg` | static vector icon |
| `button` | button |
| `input` | text field |
| `dialog` | modal dialog |
<!-- /gen -->

`VirtualList` and `FocusGroup` are imported from `@plasma-media/kiln` ([lists](lists.md), [focus](focus.md)).

<!-- gen:attributes -->
| tags | attribute | type |
| --- | --- | --- |
| every tag | `id` | `string \| null` |
| every tag | `class` | `Class` |
| every tag | `style` | `InlineStyle` |
| every tag | `aria-label` | `string \| null` |
| every tag | `data-theme` | `string \| null` |
| every tag | `ref` | `(element: ElementRef) => void` |
| every tag | `children` | `Children` |
| `<img>` | `src` * | `string` |
| `<img>` | `alt` | `string \| null` |
| `<img>` | `onLoad` | `() => void` |
| `<img>` | `onError` | `() => void` |
| `<svg>` | `viewBox` * | `string` |
| `<svg>` | `preserveAspectRatio` | `"xMidYMid meet"` |
| `<svg>` | `aria-hidden` | `"true" \| boolean` |
| `<svg>` | `role` | `"img"` |
| `<svg>` | `fill` | `string` |
| `<svg>` | `fill-rule` | `"nonzero" \| "evenodd"` |
| `<svg>` | `stroke` | `string` |
| `<svg>` | `stroke-width` | `string \| number` |
| `<svg>` | `stroke-linecap` | `"butt" \| "round" \| "square"` |
| `<svg>` | `stroke-linejoin` | `"miter" \| "round" \| "bevel"` |
| `<svg>` | `stroke-miterlimit` | `string \| number` |
| `<svg>` | `opacity` | `string \| number` |
| `<svg>` | `fill-opacity` | `string \| number` |
| `<svg>` | `stroke-opacity` | `string \| number` |
| `<button>` | `disabled` | `boolean \| null` |
| `<button>` | `onClick` | `(() => void) \| ((signal: AbortSignal) => Promise<void>)` |
| `<button>` | `onContextMenu` | `() => void` |
| `<button>` | `onKeyDown` | `(event: KilnKeyEvent) => void` |
| `<button>` | `onKeyUp` | `(event: KilnKeyEvent) => void` |
| `<button>` | `onFocus` | `() => void` |
| `<button>` | `onBlur` | `() => void` |
| `<input>` | `value` * | `string` |
| `<input>` | `placeholder` | `string \| null` |
| `<input>` | `disabled` | `boolean \| null` |
| `<input>` | `onInput` | `(value: string) => void` |
| `<input>` | `onSubmit` | `(value: string) => void` |
| `<input>` | `onFocus` | `() => void` |
| `<input>` | `onBlur` | `() => void` |
<!-- /gen -->

`*` = required.

## Screen

```css
.screen { display: flex; flex-direction: column; row-gap: 12px; padding: 24px; }
.title { font-size: 28px; font-weight: 700; }
.poster { width: 120px; height: 180px; object-fit: cover; }
```

```tsx
import { createSignal } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example(props: { poster: string }) {
  const [name, setName] = createSignal("");
  return <div class={styles.screen}>
    <h1 class={styles.title}>{name()}</h1>
    <img class={styles.poster} src={props.poster} alt={name()} />
    <input value={name()} onInput={setName} aria-label={name()} />
    <button onClick={() => setName("")} aria-label={name()} />
  </div>;
}
```

## Differences from HTML

- A block (`div`, `section`, `nav`, `header`, `main`, `dialog` without `display`) stacks children in a column. A row is `display: flex`. Anything a browser would lay out differently is error `KCSS0027`: see [layout](layout.md).
- `span`, `p`, `h1`…`h6` are one string of text each. No element, `Show`, `For` or `{props.children}` inside (`KCSS0027`). Styles inside a line are not supported. Put parts side by side in a `div` with `display: flex`.
- Spaces between expressions (`{a} {b}`) are part of the text, by the JSX rules.
- `p` and `h1`…`h6` have no browser margins or font size; CSS sets them.
- `button` is a flex container: children in a row, stretched, packed at the start. Center with `justify-content` and `align-items`. A long label wraps; keep one line with `white-space: nowrap`.
- A `button` with a non-blank `aria-label` is one node for a screen reader: its content is presentational, as in a browser. Without one (or with an empty or blank one) the content names it. Give a card with long content an `aria-label`: it reads better and costs less on Android. An `id` inside such a button is not visible to accessibility tools there (UI Automator included); the screen itself still finds it. Do not put a `button` or an `input` inside a `button`: HTML forbids it.
- `input` is controlled: it shows `value`; `onInput` gets the new string. With both, the field shows `value` again right after the handler: slice to limit, skip the setter to reject, `toUpperCase` to rewrite. Set the signal in the handler; delay the request, never the text, or typed characters are lost. A rejected text ends the keyboard's composed word, so filtering fields break Japanese, Chinese and Korean input.
- An `input` has no default border on either target; declare `border` in CSS if needed. Style placeholder text with `.field::placeholder { color; opacity; }`.
- `svg` draws a static vector icon (`g`, `path`, `circle`, `ellipse`, `rect`, `line`, `polyline`, `polygon`). It requires `viewBox`, CSS `width`/`height`, and either `aria-hidden="true"` or `role="img"` with `aria-label`. All attributes inside `<svg>` are static literals; switch between two icons with `<Show>`. Use `fill="currentColor"` / `stroke="currentColor"` to inherit CSS `color`.
- `fill="url(#g)"` takes a linear gradient of the same `<svg>`: [gradients](styling.md#gradients).
- `style` accepts only an object literal with `width` and/or `height` as `` `${number}%` ``, `` `${number}px` ``, or a string literal. Negative, `NaN`, or infinite values are ignored so the CSS class applies. Do not combine with `transition: width` or `transition: height`.
- `dialog` is visible while it is rendered. Control it with `Show`. Focus stays inside; Back closes by your handler. No `showModal()`. With no positioned ancestor its box is the screen. On Android a dialog inside a scrolling or clipping element, or deeper than a direct child of a positioned element, is error `KCSS0027`.
- On Android `img` loads network URLs with Coil. A host may map other `src` strings (icons) to drawables through `LocalKilnImage`.
- **No literal text in markup**, even in a project without translations (`KI18N0008`): text children, `aria-label`, `alt`, `placeholder`, and strings in `{a ? "x" : "y"}`, `{"a" + b}`, `` {`n: ${x}`} ``. Use data or `t("key")` ([translations](routes.md#translations)). `alt=""` is allowed.

## Context menu

`onContextMenu` is the second action of a `button`: OK or Enter held, a long touch, the right mouse button, the menu key of a remote or keyboard, Shift+F10, the long-click action of accessibility. The handler is synchronous and takes nothing. Every `dialog` you open is your own markup:

```css
.screen { display: flex; flex-direction: column; row-gap: 12px; padding: 24px; }
.card { width: 160px; height: 90px; border: 2px solid transparent; }
.card:focus-visible { border-color: #ffffff; }
.menu { display: flex; flex-direction: column; row-gap: 12px; padding: 24px; background-color: #202028; }
```

```tsx
import { createSignal, FocusGroup, Show, useBackHandler } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example(props: { title: string; hide: string; openLabel: string }) {
  const [menu, setMenu] = createSignal(false);
  useBackHandler(() => {
    if (!menu()) return false;
    setMenu(false);
    return true;
  });
  return <div class={styles.screen}>
    <FocusGroup id="row" kind="shelf" targets={["card", "more"]} initialFocus="card">
      <button id="card" class={styles.card} onClick={() => {}} onContextMenu={() => setMenu(true)}>{props.title}</button>
      <button id="more" class={styles.card} onClick={() => setMenu(true)}>{props.openLabel}</button>
    </FocusGroup>
    <Show when={menu()}>
      <dialog class={styles.menu}>
        <FocusGroup id="actions" kind="modal" targets={["hide"]} initialFocus="hide">
          <button id="hide" onClick={() => setMenu(false)}>{props.hide}</button>
        </FocusGroup>
      </dialog>
    </Show>
  </div>;
}
```

- **Give the same actions without holding too** (a button on the screen of the item, or `more` above): the pointer remote of LG TVs cannot hold.
- A held press calls the handler once, when the time passes, not at the release: 500 ms on the web, the system long-press time on Android. That press gives no `onClick`, on this button or on a button of the dialog which the handler opened.
- With the handler, `onClick` by OK and Enter comes at the release; by touch and mouse as before. Without it nothing changes.
- A hold ends with nothing when the focus leaves, on an arrow or Back, when the finger moves or the page scrolls, when the button is disabled, leaving or gone, and when the window loses focus.
- On the web the browser's context menu is suppressed on this button only, and a long touch selects no text. Shift+F10 and the menu key in a text field are not taken.
- A component prop passes it on as `onClick` does: `function Card(props: { menu: () => void })` with `onContextMenu={props.menu}`.

## Your own components

A component is a capitalised function with one `props` parameter. Markup reaches it only as `children`; other props take values and functions (`KLOG0025` for markup).

```tsx
import type { Children } from "@plasma-media/kiln";

function Card(props: { title: string; children?: Children }) {
  return <div>
    <h2>{props.title}</h2>
    {props.children}
  </div>;
}

export function Example(props: { name: string }) {
  return <Card title={props.name}><p>{props.name}</p></Card>;
}
```

- Keep components small. On Android one component is one JVM method: in a probe 200 nodes compiled and about 600 failed with `MethodTooLargeException`. Split big screens.
- Slot rules are checked at the call, through any number of components.
- Limit: children of a slot take flex settings from the element around `{props.children}`. If that element changes direction by condition, or the slot is placed in two different containers, `flex-basis` and `align-self` may differ between targets.
- `omit`, `merge` and spread on component calls work with fixed key lists.

## Not a tag

<!-- gen:removed -->
| not a tag | write |
| --- | --- |
| `Box` | `<div>` (or `<section>`, `<nav>`, `<header>`, `<main>`) |
| `Text` | `<span>` or `<p>`; a heading is `<h1>`…`<h6>` |
| `Image` | `<img>` |
| `Button` | `<button>` |
| `Input` | `<input>` |
| `Scroll` | `<div>` with overflow-x: auto or overflow-y: auto in its class |
| `Overlay` | `<dialog>` for a modal one, otherwise `<div>` with position: absolute |
<!-- /gen -->

```tsx error=KI18N0008
export function Example() {
  return <span>Movies</span>;
}
```

Write `<span>{t("movies")}</span>`.

Unknown tags and attributes are `K126` with a hint:

```tsx error=K126
export function Example() {
  return <article />;
}
```

Use `<div>`, `<section>` or a capitalised component.
