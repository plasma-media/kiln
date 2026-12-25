# States, motion and CSS errors

## Classes and states

`class` takes a string, an object `{ [styles.a]: condition }` or an array of both. A selector is one class with at most one state: `.card:focus-visible`, or `.field::placeholder` / `.field:focus::placeholder` (`color`, `opacity` only, on `<input>`). Top-level `@font-face` registers local `.ttf`/`.otf` fonts for the whole app (`font-family`, `src`, `font-weight`, `font-style`, `font-display`). Priority: `disabled` > `focus-visible` > `active` > `hover` > `focus` > base, then specificity, then order. No descendant selectors: add the class in TSX. Independent style conditions (affecting disjoint CSS properties) decompose automatically on Compose; more than 12 conditions competing for the same CSS property on one element is `KCSS0028`.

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

## CSS errors

<!-- gen:codes-KCSS -->
| code | message | do this |
| --- | --- | --- |
| `KCSS0001` | Property {property} is unsupported. | remove it, or use a property of the catalog |
| `KCSS0002` | Value {value} is invalid for {property}. | use a value of the property list |
| `KCSS0003` | Unit {unit} is invalid for {property}. | use a unit of the property |
| `KCSS0004` | Selector {selector} is unsupported. | one class with one state: `.card:focus`; add a class in TSX instead of a descendant selector |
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
| `KCSS0028` | Too many competing style conditions ({count}, limit is {limit}) on {properties}. Hint: combine mutually exclusive variants into one class or split the styles across a wrapper element. | combine competing class conditions in a helper/memo or split the element |
<!-- /gen -->
