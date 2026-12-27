# CSS properties

Kiln accepts this list; anything else is `KCSS0001`, another value `KCSS0002`. A value list is CSS grammar: `|` = one of, `?` optional, `#` comma list.

<!-- gen:css-frame -->
- Selectors: `.class[:state] | .class:state .class [, ...]`. States: `:disabled`, `:focus-visible`, `:active`, `:hover`, `:focus`, `:focus-within`, `:leaving`. No combinators but the one space of `.class:state .class`, no `!important`.
- `@media` features: `min-width`, `max-width`, `min-height`, `max-height`, `prefers-reduced-motion`; join with `and`.
- At-rules: `@media`, `@keyframes`, `@starting-style`.
- Units: `ms`, `s`, `deg`, `%`, `px`, `em`, `rem`. `px` is dp on Android; font sizes are sp.
- Tokens: `var(--name)` from the theme file or `:root`.
<!-- /gen -->

<!-- gen:css -->
### Layout

- `align-content`: `start | end | center | stretch | space-between | space-around | space-evenly | flex-start | flex-end`
- `align-items`: `start | end | center | stretch | baseline | flex-start | flex-end`
- `align-self`: `auto | start | end | center | stretch | baseline | flex-start | flex-end`
- `aspect-ratio`: `auto | <positive-number> | <positive-number> / <positive-number>`
- `bottom`: `auto | <length-percent-calc>`
- `box-sizing`: `border-box | content-box`
- `column-gap`: `<nonnegative-length>`
- `display`: `flex | inline-flex | block | inline-block | none`
- `flex`: `none | auto | <nonnegative-number> [<nonnegative-number>] [auto | <nonnegative-length-percent-calc>] | auto | <nonnegative-length-percent-calc>`
- `flex-basis`: `auto | <nonnegative-length-percent-calc>`
- `flex-direction`: `row | column`
- `flex-grow`: `<nonnegative-number>`
- `flex-shrink`: `<nonnegative-number>`
- `flex-wrap`: `nowrap | wrap`
- `gap`: `<nonnegative-length>{1,2}`
- `height`: `auto | <nonnegative-length-percent-calc>`
- `inset`: `[auto | <length-percent-calc>]{1,4}`
- `justify-content`: `start | end | center | space-between | space-around | space-evenly | flex-start | flex-end`
- `left`: `auto | <length-percent-calc>`
- `margin`: `[auto | <length>]{1,4}`
- `margin-block`: `[auto | <length>]{1,2}`
- `margin-bottom`: `auto | <length>`
- `margin-left`: `auto | <length>`
- `margin-right`: `auto | <length>`
- `margin-top`: `auto | <length>`
- `max-height`: `none | auto | <nonnegative-length-percent-calc>`
- `max-width`: `none | auto | <nonnegative-length-percent-calc>`
- `min-height`: `auto | <nonnegative-length-percent-calc>`
- `min-width`: `auto | <nonnegative-length-percent-calc>`
- `padding`: `[<nonnegative-length-percent>]{1,4}`
- `padding-bottom`: `<nonnegative-length-percent>`
- `padding-left`: `<nonnegative-length-percent>`
- `padding-right`: `<nonnegative-length-percent>`
- `padding-top`: `<nonnegative-length-percent>`
- `position`: `static | relative | absolute`
- `right`: `auto | <length-percent-calc>`
- `row-gap`: `<nonnegative-length>`
- `top`: `auto | <length-percent-calc>`
- `width`: `auto | <nonnegative-length-percent-calc>`

### Animation

- `animation`: `none | <animation-item>#`
- `animation-delay`: `<signed-time>#`
- `animation-direction`: `[normal | reverse | alternate | alternate-reverse]#`
- `animation-duration`: `<time>#`
- `animation-fill-mode`: `[none | forwards | backwards | both]#`
- `animation-iteration-count`: `[<nonnegative-number> | infinite]#`
- `animation-name`: `[none | <keyframes-name>]#`
- `animation-play-state`: `[running | paused]#`
- `animation-timing-function`: `<easing>#`
- `transition`: `none | <transition-item>#`
- `transition-delay`: `<signed-time>#`
- `transition-duration`: `<time>#`
- `transition-property`: `none | <interpolable-property>#`
- `transition-timing-function`: `<easing>#`

### Paint

- `background`: `<background-layer>#`
- `background-color`: `<color>`
- `background-image`: `<image-layer>#`
- `background-position`: `<position>#`
- `background-repeat`: `[repeat | no-repeat]#`
- `background-size`: `<background-size>#`
- `border`: `<border-triple>`
- `border-bottom`: `<border-triple>`
- `border-color`: `[<color>]{1,4}`
- `border-left`: `<border-triple>`
- `border-radius`: `[<nonnegative-length-percent>]{1,4}`
- `border-style`: `[none | solid | dashed]{1,4}`
- `border-top`: `<border-triple>`
- `border-top-color`: `<color>`
- `border-width`: `[<nonnegative-length>]{1,4}`
- `box-shadow`: `none | <shadow>#`
- `clip-path`: `none | polygon(<polygon-coordinate> <polygon-coordinate>, <polygon-coordinate> <polygon-coordinate>, <polygon-coordinate> <polygon-coordinate> [, <polygon-coordinate> <polygon-coordinate>]*)` (expensive on TV)
- `outline`: `0 | none`
- `stop-color`: `<color>`
- `stop-opacity`: `<fraction>`

### Text

- `caret-color`: `auto | <color>`
- `color`: `<color>`
- `font`: `[normal | italic] [normal | bold | <font-weight-number>] <nonnegative-text-length> [/ normal | / <nonnegative-text-length> | / <nonnegative-number>] <font-family-list>`
- `font-family`: `<font-family-list>`
- `font-size`: `<nonnegative-text-length>`
- `font-style`: `normal | italic`
- `font-variant-numeric`: `normal | tabular-nums`
- `font-weight`: `normal | bold | <font-weight-number>`
- `letter-spacing`: `normal | <text-length>`
- `line-height`: `normal | <nonnegative-text-length> | <nonnegative-number>`
- `overflow-wrap`: `normal | anywhere`
- `text-align`: `left | right | center | start | end`
- `text-decoration`: `none | underline`
- `text-overflow`: `clip | ellipsis`
- `text-transform`: `none | uppercase`
- `white-space`: `normal | nowrap | pre-line`
- `word-break`: `normal | break-all | keep-all`

### Effects

- `filter`: `none | [brightness(<nonnegative-number-or-percent>) | saturate(<nonnegative-number-or-percent>)]+` (expensive on TV)
- `mask-image`: `none | linear-gradient([[<angle> | to left | to right | to top | to bottom]{1},] <stop>, <stop> [, <stop>]*)` (expensive on TV)
- `opacity`: `<fraction>`
- `transform`: `none | <transform-function>+`
- `transform-origin`: `<position>`

### Other

- `object-fit`: `cover | contain`
- `overflow`: `hidden | visible`
- `pointer-events`: `auto | none`
- `visibility`: `visible | hidden`
- `z-index`: `auto | <integer>`

### Scrolling

- `overflow-x`: `auto`
- `overflow-y`: `auto`
- `scroll-behavior`: `auto | smooth`
- `scroll-padding`: `[auto | <nonnegative-length>]{1,4}`
- `scroll-padding-bottom`: `auto | <nonnegative-length>`
- `scroll-padding-left`: `auto | <nonnegative-length>`
- `scroll-padding-right`: `auto | <nonnegative-length>`
- `scroll-padding-top`: `auto | <nonnegative-length>`
- `scroll-snap-align`: `none | start | center | end`
- `scroll-snap-type`: `none | x mandatory | y mandatory`
<!-- /gen -->

## Not available

<!-- gen:css-no -->
| CSS | state | instead |
| --- | --- | --- |
| `grid-template-columns`, `grid-template-rows`, `grid-column`, `justify-self`, `place-items`, `display:grid` | postponed | Grid and cell alignment are postponed; use flex. |
| `float`, `position:sticky` | rejected | Kiln does not support this way of positioning. |
| `::before`, `::after` | rejected | Use an explicit element. |
| `list-style`, `hyphens` | rejected | The property is not in the catalog. |
<!-- /gen -->

`display: -webkit-box` with `-webkit-box-orient: vertical`, `-webkit-line-clamp: N` and `overflow: hidden` limits text to N lines.

## A child by the state of its ancestor

`.a:STATE .b` styles `.b` while an element above it with `.a` is in `hover`, `active`, `focus`, `focus-visible`, `focus-within` or `disabled`. This is the only selector of two elements.

- Both are on HTML tags of **one component** (`Show`, `For`, `Switch`, `?:` and markup between a component's tags count). `.b` inside another component, or `.a` around its `{props.children}`: pass the state as a prop (`KCSS0035`).
- No chains, `>`, `+`, `~`, `:has()`, a state on `.b`, or `.a .b` without a state (`KCSS0034`).
- It beats the plain rules of `.b` and loses to the states of `.b` itself. Any ancestor `.a` counts.
- `hover` needs a pointer: a touch does not give it. A `<div>` takes `hover`, `active` and `focus-within`, not `focus`.
- `opacity: 0` hides a button but leaves it focusable, as in a browser: show it with `focus-within` for the remote.

```css
.card { display: flex; flex-direction: column; }
.actions { display: flex; opacity: 0; transition: opacity 150ms; }
.card:hover .actions, .card:focus-within .actions { opacity: 1; }
.open:focus-visible { outline: 0; border: 2px solid white; }
```

```tsx
import styles from "./Example.module.css";

export function Example(props: { open: string; remove: string }) {
  return <div class={styles.card}>
    <button class={styles.open}><span>{props.open}</span></button>
    <div class={styles.actions}><button class={styles.open}><span>{props.remove}</span></button></div>
  </div>;
}
```
