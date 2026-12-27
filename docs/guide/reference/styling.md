# States, motion and CSS errors

## Classes and states

`class` takes a string, an object `{ [styles.a]: condition }` or an array of both. A selector is one class with at most one state (or `.card:focus-within .actions`: [ancestor state](css.md#a-child-by-the-state-of-its-ancestor)): `.card:focus-visible`, or `.field::placeholder` / `.field:focus::placeholder` (`color`, `opacity` only, on `<input>`). Top-level `@font-face` registers local `.ttf`/`.otf` fonts for the whole app (`font-family`, `src`, `font-weight`, `font-style`, `font-display`). Priority: `disabled` > `focus-visible` > `active` > `hover` > `focus` > `focus-within` > base, then specificity, then order. Independent style conditions (affecting disjoint CSS properties) decompose automatically on Compose; more than 12 conditions competing for the same CSS property on one element is `KCSS0033`.

```css
.card { width: 120px; height: 180px; background-color: #222; transition: transform 150ms ease-out; }
.card:focus-visible { transform: scale(1.06); outline: 0; }
.selected { border: 2px solid white; }
```

```tsx
import { createSignal } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example() {
  const [on, setOn] = createSignal(false);
  return <button class={[styles.card, { [styles.selected]: on() }]} onClick={() => setOn(!on())} />;
}
```

## Gradient stops

A `<stop>` of an `<svg>` [gradient](elements.md) takes `stop-color` and `stop-opacity` from a class, over its attributes:

```css
.from { stop-color: var(--brand-from); }
.to { stop-color: currentColor; stop-opacity: 0.4; }
```

The class is a plain `.class` rule: no states, ancestor, `@media` or `@starting-style`, and no other property (`KCSS0027`); these two properties on anything but a `<stop>` are the same error. A change of theme recolours the gradient through `var()`, and `:focus-visible` of a button (with its `transition` of `color`) through `currentColor`.

## Motion

The screen decides every movement: duration, delay, fade and smooth scroll come from your CSS and code. The runtime adds none.

- `transition` names properties (`transition: all` is `KCSS0008`). `@keyframes` + `animation` for loops.
- `transform` functions must be the same, in the same order, in all states (`KCSS0018`).
- A transition from or to `auto`/`none` is `KCSS0022`.
- `@starting-style` = state before the first frame (fade in).
- `:leaving` = state of the direct children of `<Show>` while it goes away. Content stays as long as the longest transition, keeps state, takes no focus or clicks. `keyed` Show removes at once.
- Reduced motion is yours: `@media (prefers-reduced-motion: reduce)`. The system setting alone stops nothing.
- `scroll-behavior: smooth` for animated scrolling; speed differs (web about 350 ms a step, Android about 224 ms). Wait for the slower one.
- `filter`, `clip-path`, `mask-image` are expensive on a TV; `KCSS0011` warns.

```css
.panel { opacity: 1; transition: opacity 200ms; }
.panel:leaving { opacity: 0; }
@starting-style { .panel { opacity: 0; } }
```

```tsx
import { Show, createSignal } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example(props: { text: string }) {
  const [open, setOpen] = createSignal(false);
  return <div>
    <Show when={open()}><div class={styles.panel}><span>{props.text}</span></div></Show>
    <button aria-label={props.text} onClick={() => setOpen(!open())} />
  </div>;
}
```

## Themes

`data-theme="light"` on a tag gives the element and everything below it the values of the `[data-theme="light"]` block, as in a browser. Components keep `var(--bg)`.

- A block holds only custom properties, each declared in `:root` or the token file. It replaces only what it names; the rest comes from the nearest theme above, then `:root`.
- So far only colours may differ between themes (`KCSS0029`); a themed token is a whole colour, not a part of `rgba()` (`KCSS0030`).
- The selector is `[data-theme="x"]` alone or in a list with `:root` (`KCSS0031`): no class, state, descendant, `@media` or `@supports` around it.
- The value is a string literal or a union of string literals, with `null`/`undefined` for "no theme of its own" (`KCSS0032`). Every name needs a block: for `"dark"` next to `:root` write `:root, [data-theme="dark"]`. Components take no `data-theme`; wrap them.
- Inherited properties are inherited as computed values: text in a light subtree keeps the colour of a dark parent unless something sets `color` there.
- `--card: var(--bg)` in `:root` is computed in `:root`; a theme which wants its own card declares `--card`.
- A change of theme is immediate, or animated by your `transition`. Without a transition it redraws and lays out nothing.
- SVG attributes take no token: `fill="currentColor"` and `color` in CSS.

```css
:root, [data-theme="dark"] { --bg: #101014; --fg: #f4f3f8; }
[data-theme="light"] { --bg: #ffffff; --fg: #15151a; }
.page { display: flex; flex-direction: column; background-color: var(--bg); color: var(--fg); }
```

```tsx
import { createSignal } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example(props: { label: string }) {
  const [theme, setTheme] = createSignal<"light" | "dark">("dark");
  return <main class={styles.page} data-theme={theme()}>
    <button onClick={() => setTheme(value => value === "dark" ? "light" : "dark")}><span>{props.label}</span></button>
  </main>;
}
```

## CSS errors

<!-- gen:codes-KCSS -->
| code | message | do this |
| --- | --- | --- |
| `KCSS0001` | Property {property} is unsupported. | remove it, or use a property of the catalog |
| `KCSS0002` | Value {value} is invalid for {property}. | use a value of the property list |
| `KCSS0003` | Unit {unit} is invalid for {property}. | use a unit of the property |
| `KCSS0004` | Selector {selector} is unsupported. | one class with one state: `.card:focus`; add a class in TSX, or write `.a:state .b` |
| `KCSS0005` | The !important priority is unsupported. | remove `!important`; a later rule with the same specificity wins |
| `KCSS0006` | Token {token} is undeclared. | declare the token in the theme file or in `:root` |
| `KCSS0007` | Condition or at-rule {rule} is unsupported. | use a supported `@media` feature or at-rule |
| `KCSS0008` | Cannot animate {property}: {reason}. | animate only interpolable properties; name them in `transition`; `:leaving` must end |
| `KCSS0009` | Cyclic reference to token {token}. | break the `var()` cycle |
| `KCSS0010` | Selector {selector} requires a visible focus indicator. | add a `:focus-visible` style to the control |
| `KCSS0011` (warning) | Measure the cost of {property} on TV. | warning only: measure on a TV, or drop the effect |
| `KCSS0012` | Invalid CSS syntax. | fix the CSS syntax |
| `KCSS0013` | Class {name} does not exist in CSS module {path}. | add the class to the module, or fix the name |
| `KCSS0017` | Negative z-index ({value}) cannot paint behind the parent background in Compose. Use non-negative z-index and place the background as a separate lower layer. | non-negative `z-index`; draw the background as a separate first element |
| `KCSS0018` | A transition cannot interpolate transform: the function lists of '{first}' and '{second}' are incompatible. Write the same functions in the same order in both states, e.g. translate(0, 0) rotate(90deg) and translate(40px, 0) rotate(0deg). | write the same `transform` functions in the same order in every state |
| `KCSS0019` | Compose cannot determine scroll-snap-align of the container statically: {reason}. Give the root element of the VirtualList template (or every direct child of Scroll) one scroll-snap-align value through a static class. | one `scroll-snap-align` on the root of the item |
| `KCSS0020` | Property {property} has no effect on {element}: it applies only to VirtualList and an element with overflow-x or overflow-y: auto. Move it to the scrolling element or remove it. | move the property to the scrolling element or `VirtualList` |
| `KCSS0021` | Value {value} is invalid for {property}. Allowed only: {allowed}. | use one of the allowed values |
| `KCSS0022` | A browser animates {property} while Compose would switch at once: one of the states has '{value}'. Give {property} a number or a colour in every state of the element, or stop animating it. | write a number or colour in every state, or drop the transition of this property |
| `KCSS0023` | position changes on an element which Compose cannot take out of the flow. Make it a direct child of a container (for a component or Show the condition must be @media only), or switch two elements with Show. | make the element a direct child, or toggle it with `Show` and `@media` |
| `KCSS0024` | {property}: {value} is not supported. Remove the declaration: an element is visible when nothing sets visibility: hidden, and clicks are switched off with disabled. | remove the declaration; use `disabled` to block clicks |
| `KCSS0025` | {property}: inherit is not supported: the property is not inherited. Write the value itself. | write the value |
| `KCSS0026` | Scrolling: {reason}. | scroll one axis on a `div`-like element, without conditions |
| `KCSS0027` | Block layout: {reason}. | add `display: flex` to the parent, or wrap texts in one `<span>`; see elements |
| `KCSS0033` | Too many competing style conditions ({count}, limit is {limit}) on {properties}. Hint: combine mutually exclusive variants into one class or split the styles across a wrapper element. | combine competing class conditions in a helper/memo or split the element |
| `KCSS0028` | {property}: a theme block holds only custom properties. Declare a token in :root and use var() in a class. | keep only `--token: value` in the theme block; style elements with `var(--token)` |
| `KCSS0029` | {token} differs in theme {theme}, and themes change only colours so far. Keep one value or declare a separate colour token. | give the token one value in all themes, or declare a separate colour token |
| `KCSS0030` | {token} depends on the theme and can only stand as a whole colour. Declare a separate colour token for the whole value. | declare a token with the whole colour and use `var(--token)` alone |
| `KCSS0031` | Unsupported selector {selector}: [data-theme] stands alone, without classes, states or conditions. Declare a token in the theme and use var() in a class. | `[data-theme="x"]` alone or with `:root`; declare a token instead of a selector |
| `KCSS0034` | Selector {selector} is unsupported: {reason}. Hint: the only selector of two elements is .a:state .b, with both in one component. | write `.a:state .b`, both classes in one component |
| `KCSS0035` | Selector {selector} cannot be built: {reason}. Hint: pass the state to the child as a prop. | keep `.a` and `.b` in one component, or pass the state to the child as a prop |
| `KCSS0032` | data-theme: {reason} | a literal or a union of declared names on an HTML tag; see Themes |
<!-- /gen -->
