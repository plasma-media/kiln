# Ответ на каждое значение каталога CSS (KILN-25)

> **Цель:** для каждого свойства и значения — совпадает с Chromium (и чем доказано) или ошибка сборки.
> **Статус:** действует; таблицу строит `conformance/compose/css-answers.test.ts`, руками не править
> **Связанные:** [отличия от веба](compose-differences.md), [CSS](css.md)

`pair` — статический кейс Chromium/Robolectric (`conformance/variants.cases.mjs`, `fixtures.json`), `motion pair` и
`differs` — известное отличие, остальное сверено парой.
`scroll pair` — такие же пары для движения и прокрутки, `behaviour` — тест поведения без пары, `mapping` — проверено
только понижение в Compose. Значения-числа представляют свой вид (любая длина в тех же единицах). Что пара не
сравнивает (рисунок штрихов, профиль размытия, начертание букв) — в [отличиях](compose-differences.md), раздел 5.

| Свойство | Значение | Ответ |
| --- | --- | --- |
| `align-content` | `start` | pair: `layout column-wrap-gap` |
| `align-content` | `end` | pair: `layout wrap-single-line-align-content` |
| `align-content` | `center` | pair: `css-align-content-center` |
| `align-content` | `stretch` | pair: `css-align-content-stretch` |
| `align-content` | `space-between` | pair: `layout row-wrap-space-between` |
| `align-content` | `space-around` | pair: `layout row-wrap-space-around` |
| `align-content` | `space-evenly` | pair: `css-align-content-space-evenly` |
| `align-content` | `flex-start` | pair: `negative-margin-in-flexbox` |
| `align-content` | `flex-end` | pair: `css-align-content-flex-end` |
| `align-items` | `start` | pair: `absolute-child-size-center` |
| `align-items` | `end` | pair: `overflow-column-in-row-end` |
| `align-items` | `center` | pair: `row-centers-a-taller-child` |
| `align-items` | `stretch` | pair: `overflow-column-in-row-stretch` |
| `align-items` | `baseline` | pair: `flex-baseline-row` |
| `align-items` | `flex-start` | pair: `negative-margin-cross-start` |
| `align-items` | `flex-end` | pair: `negative-margin-cross-end` |
| `align-self` | `auto` | pair: `css-align-self-auto` |
| `align-self` | `start` | pair: `css-align-self-start` |
| `align-self` | `end` | pair: `layout cross-align-self-and-stretch` |
| `align-self` | `center` | pair: `layout absolute-dual-inset-alignment` |
| `align-self` | `stretch` | pair: `layout cross-align-self-and-stretch` |
| `align-self` | `baseline` | pair: `flex-baseline-align-self` |
| `align-self` | `flex-start` | pair: `css-align-self-flex-start` |
| `align-self` | `flex-end` | pair: `component-item-align-self` |
| `animation` | `none` | pair: `css-animation-none` |
| `animation-delay` | `100ms` | motion pair: `motion.fixtures.json` |
| `animation-direction` | `normal` | initial value, as if not written |
| `animation-direction` | `reverse` | motion pair: `motion.fixtures.json` |
| `animation-direction` | `alternate` | motion pair: `motion.fixtures.json` |
| `animation-direction` | `alternate-reverse` | motion pair: `motion.fixtures.json` |
| `animation-duration` | `100ms` | motion pair: `motion.fixtures.json` |
| `animation-fill-mode` | `none` | initial value, as if not written |
| `animation-fill-mode` | `forwards` | motion pair: `motion.fixtures.json` |
| `animation-fill-mode` | `backwards` | motion pair: `motion.fixtures.json` |
| `animation-fill-mode` | `both` | motion pair: `motion.fixtures.json` |
| `animation-iteration-count` | `2` | motion pair: `motion.fixtures.json` |
| `animation-iteration-count` | `infinite` | behaviour: `MotionV2ParityTest.kt` |
| `animation-name` | `none` | pair: `css-animation-name-none` |
| `animation-play-state` | `running` | initial value, as if not written |
| `animation-play-state` | `paused` | behaviour: `MotionV2ParityTest.kt` |
| `animation-timing-function` | `linear` | motion pair: `motion.fixtures.json` |
| `animation-timing-function` | `ease` | motion pair: `motion.fixtures.json` |
| `animation-timing-function` | `ease-in-out` | motion pair: `motion.fixtures.json` |
| `animation-timing-function` | `cubic-bezier(0.2, 0, 0, 1)` | motion pair: `motion.fixtures.json` |
| `animation-timing-function` | `steps(4)` | build error KCSS0002 |
| `aspect-ratio` | `auto` | pair: `css-aspect-ratio-auto` |
| `aspect-ratio` | `2` | pair: `component-item-aspect-ratio` |
| `aspect-ratio` | `4 / 3` | pair: `css-aspect-ratio-4-3` |
| `background` | `#ff0000` | pair: `css-background-0000ff` |
| `background` | `linear-gradient(90deg, #ff0000, #00ff00)` | pair: `css-background-linear-gradient-90deg-ff0000-00ff00` |
| `background-color` | `#ff0000` | pair: `absolute-child-size-center` |
| `background-image` | `none` | pair: `css-background-image-none` |
| `background-image` | `linear-gradient(90deg, #ff0000, #00ff00)` | pair: `css-background-image-linear-gradient-90deg-ff0000-00ff00` |
| `background-image` | `radial-gradient(#ff0000, #00ff00)` | pair: `css-background-image-radial-gradient-ff0000-00ff00` |
| `background-position` | `center` | pair: `css-background-position-center` |
| `background-position` | `left top` | pair: `css-background-position-left-top` |
| `background-position` | `25% 75%` | pair: `css-background-position-25pc-75pc` |
| `background-repeat` | `repeat` | pair: `css-background-repeat-repeat` |
| `background-repeat` | `no-repeat` | pair: `css-background-position-center` |
| `background-size` | `auto` | pair: `css-background-size-auto` |
| `background-size` | `cover` | pair: `css-background-size-cover` |
| `background-size` | `contain` | pair: `css-background-size-contain` |
| `background-size` | `10px 10px` | pair: `css-background-size-10px-10px` |
| `background-size` | `50% 50%` | pair: `css-background-size-50pc-50pc` |
| `border` | `2px solid #0000ff` | pair: `css-border-2px-solid-0000ff` |
| `border` | `none` | pair: `css-border-none` |
| `border` | `0` | pair: `focus-visible-paint` |
| `border-bottom` | `4px solid #0000ff` | pair: `css-border-bottom-4px-solid-0000ff` |
| `border-color` | `#ff0000` | pair: `hover-active-focus-disabled` |
| `border-left` | `4px solid #0000ff` | pair: `css-border-left-4px-solid-0000ff` |
| `border-radius` | `10px` | pair: `focus-visible-paint` |
| `border-radius` | `10%` | pair: `css-border-radius-10pc` |
| `border-style` | `none` | pair: `css-border-style-none` |
| `border-style` | `solid` | pair: `css-border-style-solid` |
| `border-style` | `dashed` | differs: рисунок штрихов; pair: `css-border-style-dashed` |
| `border-top` | `4px solid #0000ff` | pair: `css-border-top-4px-solid-0000ff` |
| `border-top-color` | `#ff0000` | pair: `css-border-top-color-00ff00` |
| `border-width` | `10px` | pair: `css-border-width-10px` |
| `bottom` | `auto` | pair: `layout positioned-stacking` |
| `bottom` | `10px` | pair: `position-by-media` |
| `bottom` | `50%` | pair: `css-bottom-50pc` |
| `bottom` | `calc(100% - 100px)` | pair: `css-bottom-calc-100pc-90px` |
| `box-shadow` | `none` | pair: `css-box-shadow-none` |
| `box-shadow` | `0 0 10px #0000ff` | differs: профиль размытия; pair: `css-box-shadow-0-0-10px-0000ff` |
| `box-shadow` | `inset 0 0 10px #0000ff` | differs: профиль размытия; pair: `css-box-shadow-inset-0-0-10px-0000ff` |
| `box-shadow` | `0 4px 0 4px #0000ff` | pair: `css-box-shadow-0-4px-0-4px-0000ff` |
| `box-sizing` | `border-box` | pair: `css-box-sizing-border-box` |
| `box-sizing` | `content-box` | pair: `layout content-and-border-box` |
| `caret-color` | `auto` | initial value, as if not written |
| `caret-color` | `#ff0000` | behaviour: `CaretTest.kt` |
| `clip-path` | `none` | pair: `css-clip-path-none` |
| `clip-path` | `polygon(0 0, 100% 0, 50% 100%)` | pair: `css-clip-path-polygon-0-0-100pc-0-50pc-100pc` |
| `color` | `#ff0000` | pair: `inherit-container-text` |
| `column-gap` | `10px` | pair: `component-item-shrinking-basis` |
| `display` | `flex` | pair: `display-none-by-media-and-class` |
| `display` | `inline-flex` | pair: `overflow-inline-flex-width` |
| `display` | `block` | pair: `block-kinds` |
| `display` | `inline-block` | pair: `layout display-variants` |
| `display` | `none` | pair: `display-none-by-media-and-class` |
| `filter` | `none` | pair: `css-filter-none` |
| `filter` | `brightness(50%)` | pair: `css-filter-brightness-50pc` |
| `filter` | `saturate(0)` | pair: `css-filter-saturate-0` |
| `flex` | `none` | pair: `css-flex-none` |
| `flex` | `auto` | pair: `css-flex-auto` |
| `flex` | `1` | pair: `component-item-flex-zero-basis` |
| `flex` | `2 0 10px` | pair: `css-flex-2-0-10px` |
| `flex-basis` | `auto` | pair: `css-flex-basis-auto` |
| `flex-basis` | `10px` | pair: `flex-clip-basis-row` |
| `flex-basis` | `50%` | pair: `layout basis-overrides-width` |
| `flex-basis` | `calc(100% - 100px)` | pair: `css-flex-basis-calc-100pc-100px` |
| `flex-direction` | `row` | pair: `absolute-child-size-center` |
| `flex-direction` | `column` | pair: `absolute-child-size-center` |
| `flex-grow` | `2` | pair: `overflow-growing-column-in-row` |
| `flex-shrink` | `2` | pair: `absolute-child-size-center` |
| `flex-wrap` | `nowrap` | pair: `css-flex-wrap-nowrap` |
| `flex-wrap` | `wrap` | pair: `negative-margin-in-flexbox` |
| `font` | `20px monospace` | build error KCSS0002 |
| `font` | `italic bold 20px/30px monospace` | build error KCSS0002 |
| `font-family` | `monospace` | build error KCSS0002 |
| `font-size` | `20px` | pair: `inherit-container-text` |
| `font-style` | `normal` | pair: `css-font-style-normal` |
| `font-style` | `italic` | pair: `css-font-style-italic` |
| `font-variant-numeric` | `normal` | pair: `css-font-variant-numeric-normal` |
| `font-variant-numeric` | `tabular-nums` | pair: `css-font-variant-numeric-tabular-nums` |
| `font-weight` | `normal` | pair: `css-font-weight-normal` |
| `font-weight` | `bold` | pair: `css-font-weight-bold` |
| `font-weight` | `600` | pair: `inherit-container-text` |
| `gap` | `10px` | pair: `negative-margin-gap` |
| `height` | `auto` | pair: `css-aspect-ratio-auto` |
| `height` | `10px` | pair: `absolute-child-size-center` |
| `height` | `50%` | pair: `component-item-percent` |
| `height` | `calc(100% - 100px)` | pair: `css-height-calc-100pc-100px` |
| `inset` | `auto` | pair: `css-inset-auto` |
| `inset` | `10px` | pair: `css-inset-10px` |
| `inset` | `50%` | pair: `css-inset-25pc` |
| `inset` | `calc(100% - 100px)` | pair: `css-inset-calc-100pc-110px` |
| `justify-content` | `start` | pair: `css-justify-content-start` |
| `justify-content` | `end` | pair: `parent-padding-and-justify-by-class` |
| `justify-content` | `center` | pair: `media-max-width-siblings` |
| `justify-content` | `space-between` | pair: `negative-margin-in-fitting-flexbox` |
| `justify-content` | `space-around` | pair: `css-justify-content-space-around` |
| `justify-content` | `space-evenly` | pair: `layout justify-space-evenly` |
| `justify-content` | `flex-start` | pair: `css-justify-content-flex-start` |
| `justify-content` | `flex-end` | pair: `flex-baseline-justify-inside` |
| `left` | `auto` | pair: `absolute-insets-by-media` |
| `left` | `10px` | pair: `absolute-insets-by-media` |
| `left` | `50%` | pair: `css-left-50pc` |
| `left` | `calc(100% - 100px)` | pair: `css-left-calc-100pc-90px` |
| `letter-spacing` | `normal` | pair: `css-letter-spacing-normal` |
| `letter-spacing` | `2px` | pair: `inherit-container-text` |
| `line-height` | `normal` | pair: `css-line-height-normal` |
| `line-height` | `20px` | pair: `line-height-below-font` |
| `line-height` | `2` | pair: `inherit-container-text` |
| `margin` | `auto` | pair: `component-item-margins` |
| `margin` | `10px` | pair: `component-item-margins` |
| `margin` | `-10px` | pair: `negative-margin-column` |
| `margin-block` | `auto` | pair: `css-margin-block-auto` |
| `margin-block` | `10px` | pair: `css-margin-block-10px` |
| `margin-block` | `-10px` | pair: `negative-margin-tight-lines` |
| `margin-bottom` | `auto` | pair: `layout cross-auto-margins` |
| `margin-bottom` | `10px` | pair: `negative-margin-absolute` |
| `margin-bottom` | `-10px` | pair: `negative-margin-cross-end` |
| `margin-left` | `auto` | pair: `block-kinds` |
| `margin-left` | `10px` | pair: `component-item-in-horizontal-list` |
| `margin-left` | `-10px` | pair: `negative-margin-left` |
| `margin-right` | `auto` | pair: `block-kinds` |
| `margin-right` | `10px` | pair: `negative-margin-mixed-signs` |
| `margin-right` | `-10px` | pair: `negative-margin-right` |
| `margin-top` | `auto` | pair: `layout cross-auto-margins` |
| `margin-top` | `10px` | pair: `row-centers-a-taller-child` |
| `margin-top` | `-10px` | pair: `negative-margin-cross-start` |
| `mask-image` | `none` | pair: `css-mask-image-none` |
| `mask-image` | `linear-gradient(to right, #000000, #00000000)` | pair: `css-mask-image-linear-gradient-to-right-000000-00000000` |
| `max-height` | `none` | pair: `css-max-height-none` |
| `max-height` | `auto` | pair: `css-max-height-auto` |
| `max-height` | `10px` | pair: `flex-limit-max-column` |
| `max-height` | `50%` | pair: `flex-limit-max-percent-column` |
| `max-height` | `calc(100% - 100px)` | pair: `css-max-height-calc-100pc-100px` |
| `max-width` | `none` | pair: `css-max-width-none` |
| `max-width` | `auto` | pair: `css-max-width-auto` |
| `max-width` | `10px` | pair: `component-item-grow-with-max` |
| `max-width` | `50%` | pair: `component-item-percent-limits` |
| `max-width` | `calc(100% - 100px)` | pair: `css-max-width-calc-100pc-180px` |
| `min-height` | `auto` | pair: `css-min-height-auto` |
| `min-height` | `10px` | pair: `flex-limit-min-basis-column` |
| `min-height` | `50%` | pair: `component-item-percent-limits` |
| `min-height` | `calc(100% - 100px)` | pair: `css-min-height-calc-100pc-60px` |
| `min-width` | `auto` | initial value, as if not written |
| `min-width` | `10px` | pair: `overflow-alignment-by-media` |
| `min-width` | `50%` | pair: `css-min-width-50pc` |
| `min-width` | `calc(100% - 100px)` | pair: `css-min-width-calc-100pc-100px` |
| `object-fit` | `cover` | behaviour: `KilnImageTest.kt` |
| `object-fit` | `contain` | mapping: `Screen_Controls.kt` — no Chromium pair with a picture |
| `opacity` | `0.5` | pair: `hover-active-focus-disabled` |
| `outline` | `0` | pair: `css-outline-0` |
| `outline` | `none` | pair: `css-outline-none` |
| `overflow` | `hidden` | pair: `negative-margin-card-caption` |
| `overflow` | `visible` | pair: `css-overflow-visible` |
| `overflow-x` | `auto` | pair: `css-overflow-x-auto` |
| `overflow-y` | `auto` | pair: `block-scroll` |
| `overflow-wrap` | `normal` | differs: URL и имя файла переносятся после `/`, `.`, `_`; pair: `css-overflow-wrap-normal` |
| `overflow-wrap` | `anywhere` | pair: `overflow-wrap-anywhere-cyrillic` |
| `padding` | `10px` | pair: `overflow-painted-column` |
| `padding` | `10%` | pair: `css-padding-10pc` |
| `padding-bottom` | `10px` | pair: `layout content-and-border-box` |
| `padding-bottom` | `10%` | pair: `css-padding-bottom-10pc` |
| `padding-left` | `10px` | pair: `focus-visible-paint` |
| `padding-left` | `10%` | pair: `layout percentage-padding-uses-width` |
| `padding-right` | `10px` | pair: `layout content-and-border-box` |
| `padding-right` | `10%` | pair: `css-padding-right-10pc` |
| `padding-top` | `10px` | pair: `flex-baseline-text` |
| `padding-top` | `10%` | pair: `layout percent-calc` |
| `pointer-events` | `auto` | initial value, as if not written |
| `pointer-events` | `none` | behaviour: `strict.test.ts` — a plain element takes no pointer anyway; over a `Button` or an `Input` it is KCSS0024 |
| `position` | `static` | pair: `css-position-static` |
| `position` | `relative` | pair: `absolute-child-size-center` |
| `position` | `absolute` | pair: `absolute-child-size-center` |
| `right` | `auto` | pair: `layout positioned-stacking` |
| `right` | `10px` | pair: `position-by-media` |
| `right` | `50%` | pair: `css-right-50pc` |
| `right` | `calc(100% - 100px)` | pair: `css-right-calc-100pc-90px` |
| `row-gap` | `10px` | pair: `position-by-media` |
| `scroll-behavior` | `auto` | initial value, as if not written |
| `scroll-behavior` | `smooth` | behaviour: `behaviour-screens.mjs` |
| `scroll-padding` | `auto` | scroll pair: `scroll-screens.mjs` — the initial value |
| `scroll-padding` | `10px` | scroll pair: `scroll-screens.mjs` |
| `scroll-padding-bottom` | `auto` | initial value, as if not written |
| `scroll-padding-bottom` | `10px` | scroll pair: `scroll-screens.mjs` — through the shorthand which expands to it |
| `scroll-padding-left` | `auto` | initial value, as if not written |
| `scroll-padding-left` | `10px` | scroll pair: `scroll-screens.mjs` — through the shorthand which expands to it |
| `scroll-padding-right` | `auto` | initial value, as if not written |
| `scroll-padding-right` | `10px` | scroll pair: `scroll-screens.mjs` — through the shorthand which expands to it |
| `scroll-padding-top` | `auto` | initial value, as if not written |
| `scroll-padding-top` | `10px` | scroll pair: `scroll-screens.mjs` — through the shorthand which expands to it |
| `scroll-snap-align` | `none` | initial value, as if not written |
| `scroll-snap-align` | `start` | scroll pair: `scroll-screens.mjs` |
| `scroll-snap-align` | `center` | scroll pair: `scroll-screens.mjs` |
| `scroll-snap-align` | `end` | scroll pair: `scroll-screens.mjs` |
| `scroll-snap-type` | `none` | initial value, as if not written |
| `scroll-snap-type` | `x mandatory` | scroll pair: `scroll-screens.mjs` |
| `scroll-snap-type` | `y mandatory` | scroll pair: `scroll-screens.mjs` |
| `stop-color` | `#ff0000` | behaviour: `CompiledSvgGradientTest.kt` — class of `<stop>`, pixels against Chromium |
| `stop-opacity` | `0.5` | behaviour: `Gradients.module.css` — class of `<stop>`, pixels against Chromium in CompiledSvgGradientTest |
| `text-align` | `left` | pair: `overflow-wrap-normal-left` |
| `text-align` | `right` | pair: `inherit-text-align` |
| `text-align` | `center` | pair: `inherit-text-align` |
| `text-align` | `start` | pair: `css-text-align-start` |
| `text-align` | `end` | pair: `text-by-media-and-class` |
| `text-decoration` | `none` | pair: `css-text-decoration-none` |
| `text-decoration` | `underline` | pair: `css-text-decoration-underline` |
| `text-overflow` | `clip` | pair: `css-text-overflow-clip` |
| `text-overflow` | `ellipsis` | pair: `flex-clip-long-word-ellipsis` |
| `text-transform` | `none` | pair: `inherit-white-space-and-case` |
| `text-transform` | `uppercase` | pair: `inherit-white-space-and-case` |
| `top` | `auto` | pair: `css-top-auto` |
| `top` | `10px` | pair: `absolute-insets-by-media` |
| `top` | `50%` | pair: `layout absolute-inset-stretches` |
| `top` | `calc(100% - 100px)` | pair: `css-top-calc-100pc-90px` |
| `transform` | `none` | pair: `css-transform-none` |
| `transform` | `translate(10px, 0)` | pair: `focus-visible-paint` |
| `transform` | `scale(1.5)` | pair: `css-transform-scale-1-5` |
| `transform` | `rotate(30deg)` | pair: `css-transform-rotate-30deg` |
| `transform` | `skew(10deg)` | build error KCSS0002 |
| `transform` | `matrix(1, 0, 0, 1, 10, 0)` | build error KCSS0002 |
| `transform-origin` | `center` | pair: `css-transform-origin-center` |
| `transform-origin` | `left top` | pair: `css-transform-origin-left-top` |
| `transform-origin` | `25% 75%` | pair: `css-transform-origin-25pc-75pc` |
| `transition` | `none` | pair: `css-transition-none` |
| `transition` | `width 100ms linear` | motion pair: `motion.fixtures.json` |
| `transition-delay` | `100ms` | motion pair: `motion.fixtures.json` |
| `transition-duration` | `100ms` | motion pair: `motion.fixtures.json` |
| `transition-property` | `none` | pair: `css-transition-property-none` |
| `transition-property` | `width` | motion pair: `motion.fixtures.json` |
| `transition-property` | `transform` | motion pair: `motion.fixtures.json` |
| `transition-property` | `opacity` | motion pair: `motion.fixtures.json` |
| `transition-property` | `background-color` | motion pair: `motion.fixtures.json` |
| `transition-timing-function` | `linear` | motion pair: `motion.fixtures.json` |
| `transition-timing-function` | `ease` | motion pair: `motion.fixtures.json` |
| `transition-timing-function` | `ease-in-out` | motion pair: `motion.fixtures.json` |
| `transition-timing-function` | `cubic-bezier(0.2, 0, 0, 1)` | motion pair: `motion.fixtures.json` |
| `transition-timing-function` | `steps(4)` | build error KCSS0002 |
| `visibility` | `visible` | build error KCSS0024 |
| `visibility` | `hidden` | pair: `inherit-visibility` |
| `white-space` | `normal` | pair: `inherit-white-space-and-case` |
| `white-space` | `nowrap` | pair: `inherit-white-space-and-case` |
| `white-space` | `pre-line` | pair: `css-white-space-pre-line` |
| `width` | `auto` | pair: `overflow-stretching-column-in-row-start` |
| `width` | `10px` | pair: `absolute-child-size-center` |
| `width` | `50%` | pair: `component-item-percent` |
| `width` | `calc(100% - 100px)` | pair: `css-width-calc-100pc-100px` |
| `word-break` | `normal` | pair: `css-word-break-normal` |
| `word-break` | `break-all` | pair: `css-word-break-break-all` |
| `word-break` | `keep-all` | pair: `css-word-break-keep-all` |
| `z-index` | `auto` | pair: `css-z-index-auto` |
| `z-index` | `2` | pair: `component-root-z-index-by-state` |
