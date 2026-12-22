# Статический эмиттер Compose v2 и единый импорт `@plasma-media/kiln`

> **Цель:** спроектировать статический эмиттер Compose с единым flex-контейнером `KilnFlex` (`MeasurePolicy`), предвычисленными стилями и вариантами, штатными `BasicText`/`AsyncImage`/`Lazy*` и единым импортом `@plasma-media/kiln`.
> **Статус:** действует
> **Обновлено:** 2026-12-22 · **Решения:** 2026-12-19, 2026-12-20, 2026-12-21, 2026-12-22
> **Связанные:** [решения](../decisions.md), [интерфейс](ui.md), [CSS](css.md), [раскладка](layout.md), [отрисовка](paint.md), [фокус](focus.md), [разбор KILN-09c](../reviews/KILN-09c.md)

## 1. Причина переработки и принятая архитектура

В замере на ТВ ([KILN-09c](../reviews/KILN-09c.md)) сгенерированная Главная (`bench/ui-proto/kiln-home`) отставала от ручного Compose (`bench/ui-proto/reference-compose`) в 4–5 раз по прокрутке (gfxinfo p95 550 против 113 мс) и на +1,1 с по холодному READY. Причина архитектурная:

1. `packages/cli/src/ui-compose.ts` эмитировал интерпретатор дерева `LayoutNode`: каждая рекомпозиция заново строила списки `LayoutNode`, прогоняла строковый каскад (`KilnUiStyle.kt`), пересчитывала весь экран через `FlexLayout.kt` и `SubcomposeLayout` (`KilnLayout.kt`).
2. Все функции `Ui_*` возвращали `List<LayoutNode>`, из-за чего компилятор Compose не генерировал для них restart/skip-группы.

По решению владельца от 2026-12-22 («Compose: единый flex-контейнер Kiln, CSS без урезаний», [docs/decisions.md](../decisions.md)):
- В сгенерированном Compose **нет дерева `LayoutNode`, нет `SubcomposeLayout`, нет строкового поиска стилей и каскада во время работы**.
- Каждый flex-контейнер в сгенерированном коде — один и тот же composable **`KilnFlex`** с мемоизированным `MeasurePolicy` по правилам CSS Flexbox (устроен так же, как штатные `Row`/`Column` в Compose Foundation), работающий **только на прямых `Measurable`-детях** одного контейнера. Все параметры контейнера (`KilnFlexContainerStyle`) и дочерних элементов (`Modifier.kilnFlexItem(KilnFlexItemData)`) вычисляются **компилятором** в константы.
- `Row`/`Column` и `KilnFlex` не смешиваются: один контейнер для всех flex-элементов гарантирует единое поведение на всех экранах.
- Текст, изображения, поля ввода и виртуализированные списки — штатный Compose: `BasicText`, `AsyncImage`/`Image`, `BasicTextField`, `LazyRow`/`LazyColumn`.
- **Полный каталог CSS сохраняется без урезаний** (97 свойств в [spec/css/catalog.json](../../spec/css/catalog.json)). Единственное ограничение: `position: absolute` разрешён только внутри прямого родителя с `position: relative` или `position: absolute` (иначе ошибка компиляции `KCSS0002` с подсказкой).
- Допустимое расхождение с Chromium: прямоугольники элементов ±4 dp; текст — тот же шрифт Inter 4.1 и размер, перенос строк может отличаться на одно слово из-за шейпинга.
- По второму решению 2026-12-22 («единый импорт»): весь пользовательский код экранов, маршрутов и логики импортирует API только из `@plasma-media/kiln`.

DOM/Solid-эмиттер функционально не меняется — обновляется только разрешение единого импорта `@plasma-media/kiln`.

## 2. Соответствие элементов TSX → Compose v2

| Элемент / конструкция TSX | Compose v2 | Примечания |
| --- | --- | --- |
| `Box` | `KilnFlex(modifier, style) { ... }` | При `display: none` ветка не эмитируется (при динамическом `display: none` — `if (!hidden)`) |
| `Text` | `BasicText(text, modifier, style, softWrap, overflow, maxLines)` | Шрифт Inter 4.1 из `LocalKilnFontFamily`; при `heading` добавляется `Modifier.semantics { heading() }`; `BasicText` использует `PlatformTextStyle(includeFontPadding = false)` и `LineHeightStyle(Center, Trim.None, Mode.Tight)`; `Hyphens`/`LineBreak`/`TextOverflow.Ellipsis` — штатные |
| `Image` | `KilnImageContent(src, alt, contentScale, modifier, onLoad, onError)` → `AsyncImage` / `LocalKilnImage` | `object-fit: cover` → `ContentScale.Crop`, `contain` → `ContentScale.Fit` |
| `Button` | `KilnFlex(modifier.kilnButton(...), style) { ... }` | `Modifier.kilnButton` вешает `onFocusChanged`, `focusRequester`, `kilnFocusTarget` (или `focusable`+`clickable`+`onKeyEvent`), `testTag`, `semantics { role = Role.Button }`. Если `children` пустой и задан `title`, внутри рендерится `BasicText(title, ...)` |
| `Input` | `BasicTextField(value, onValueChange, modifier, enabled, singleLine = true, ...)` | `placeholder` внутри `decorationBox` |
| `Scroll` | `KilnFlex(modifier.verticalScroll/horizontalScroll(rememberScrollState()), style)` | Без промежуточного `kilnUiMount` |
| `VirtualList` | `KilnVirtualList(...)` → напрямую `LazyRow` / `LazyColumn` с `rememberLazyListState(cacheWindow = LazyLayoutCacheWindow(...))`, `contentPadding`, `Arrangement.spacedBy`, `itemsIndexed(key, contentType)` | Возвращает `Unit`; overscan/prefetch через штатный `LazyLayoutCacheWindow` (`dp` или доля вьюпорта); элементы рендерят composable напрямую, без `LayoutNode` и `kilnUiMount` |
| `Overlay` | `KilnFlex(modifier.kilnFlexItem(OverlayItemData)..., style)` + `KilnModalOverlayEffect(id, modal)` | Позиционируется на весь родительский `KilnFlex` (`inset: 0`), при `modal = true` открывает modal scope в `KilnFocus` и перехватывает клики |
| `FocusGroup` | `KilnFocusGroupHost(...)` + `KilnFlex(modifier.kilnFocusGroup(), style)` (если не `display: none`) | Для `display: none` (зоны рядов в `Home.tsx`) вызывает только `KilnFocusGroupHost` без layout-узла |
| `Show` | `KilnScope { if (kilnUiTruthy(cond)) { ... } else { ... } }` (при `keyed`: `key(kilnUiIdentity(cond))`; при `:leaving`: `KilnShowPresence(...)`) | `KilnScope` изолирует чтение сигнала от родительского компонента |
| `Switch` / `Match` | `KilnScope { when { ... } }` с `key(index)` | То же изолированное чтение |
| `For` | `KilnFor(items, selector, fallback) { item, index -> ... }` (возвращает `Unit`) | Проверяет дубли ключей `K201`, использует `key(k)` |
| `Loading` / `Errored` | `KilnLoading(...)` / `KilnErrored(...)` (возвращают `Unit`) | Семантика `keepPrevious`, перехват ошибок и `resetEpoch` сохраняются |
| Компонент TSX `Foo(props)` | `@Composable internal fun Ui_Foo(prop1: T1, ...)` (и `@Composable fun Screen_Foo(...)` для экспортируемых) | Возвращает `Unit` → restartable + skippable |

## 3. Единый flex-контейнер `KilnFlex` (`MeasurePolicy`) и соответствие CSS

### 3.1 Устройство `KilnFlex`

`KilnFlex` повторяет паттерн `Row`/`Column` из Compose Foundation:

```kotlin
@Composable
inline fun KilnFlex(
    modifier: Modifier = Modifier,
    style: KilnFlexContainerStyle = KilnFlexContainerStyle.Default,
    content: @Composable () -> Unit = {},
) {
    val measurePolicy = rememberKilnFlexMeasurePolicy(style)
    Layout(content = content, modifier = modifier, measurePolicy = measurePolicy)
}
```

- `KilnFlexContainerStyle` — `@Immutable data class`, хранит предвычисленные свойства контейнера: `direction`, `wrap`, `justifyContent`, `alignItems`, `alignContent`, `rowGapDp`, `columnGapDp`, `padding` (`LayoutEdges<LayoutLength>`, включая `%` от ширины контейнера), `border` (`LayoutEdges<Double>`), `boxSizing`, `width`/`height`/`min*`/`max*`/`aspectRatio`.
- `rememberKilnFlexMeasurePolicy(style)` возвращает синглтон `DefaultKilnFlexMeasurePolicy` для `Default` и мемоизированный `remember(style) { KilnFlexMeasurePolicy(style) }` для остальных — **экземпляр `MeasurePolicy` не пересоздаётся при рекомпозиции**.
- Каждый прямой ребёнок передаёт свои item-свойства через лёгкий `ParentDataModifier` — `Modifier.kilnFlexItem(data: KilnFlexItemData)` (`@Immutable data class`, константа уровня файла): `grow`, `shrink`, `basis`, `alignSelf`, `width`/`height`/`min*`/`max*`, `margin` (включая отрицательные и `auto`), `boxSizing`, `aspectRatio`, `position`, `inset`, `zIndex`, `overflowHidden`.
- `KilnFlexMeasurePolicy` работает **исключительно по списку прямых `Measurable`-детей**:
  - **Быстрый путь A (пустой контейнер или только `position: absolute` дети — как `home-root`, `PosterCard`, `heroBackdrop`):** пропускает flex-солвер, сразу измеряет каждого ребёнка по его `inset`/`width`/`height`/`align` и размещает с `place(x, y, zIndex)` — на уровне стоимости `Box`.
  - **Быстрый путь B (однострочный `nowrap` flex без `flex-grow`/`flex-shrink`-переполнения — как `heroText`, `rowBlock`, `rail`):** один проход измерения каждого `Measurable`, раскладка с `gap`, `justifyContent`, `alignItems`, `margin` (включая `auto`) и `place(x, y, zIndex)` — сравнимо со штатным `Row`/`Column`.
  - **Полный CSS Flexbox Level 1 (`wrap`, `grow`, `shrink`, `basis`, `min/max` refreeze, `auto`-margins, `aspect-ratio`, `content-box`, `baseline`, `RTL`):** использует алгоритм `FlexLayout` поверх `Measurable` и его `minIntrinsicWidth`/`maxIntrinsicWidth`/`minIntrinsicHeight`/`maxIntrinsicHeight`, измеряя каждый `Measurable` строго **один раз** за проход `measure()`.
  - Реализует `minIntrinsicWidth`, `maxIntrinsicWidth`, `minIntrinsicHeight`, `maxIntrinsicHeight`, чтобы вложенные `KilnFlex` корректно сообщали свои размеры родителям без двойного измерения.
  - При `position: absolute` дети размещаются относительно padding-box контейнера (после `border`, до `padding`), а in-flow дети — внутри content-box (после `border + padding`).

### 3.2 Соответствие свойств каталога CSS → Compose v2

| Группа свойств CSS | Выражение в Compose v2 | Расхождение с Chromium |
| --- | --- | --- |
| `display`, `flex-direction`, `flex-wrap`, `flex`, `flex-grow`, `flex-shrink`, `flex-basis`, `justify-content`, `align-items`, `align-self`, `align-content`, `gap`, `row-gap`, `column-gap` | `KilnFlexContainerStyle` + `Modifier.kilnFlexItem(KilnFlexItemData)` в `KilnFlex` (`MeasurePolicy`); `display: none` не эмитируется | ≤ 1–2 dp (порог ±4 dp) |
| `width`, `height`, `min-*`, `max-*` (`px`, `%`, `calc()`), `margin*` (`px`, отрицательные, `auto`), `padding*` (`px`, `%`), `box-sizing` (`border-box`, `content-box`), `aspect-ratio` | Поля `KilnFlexContainerStyle` / `KilnFlexItemData` + штатные `Modifier.width`/`height`/`size` на листовых/корневых узлах | ≤ 1–2 dp (порог ±4 dp) |
| `position: static \| relative \| absolute`, `top`/`right`/`bottom`/`left`/`inset` (`px`, `%`, `calc()`), `z-index` | `KilnFlexItemData` (`position`, `inset`, `zIndex`) → `place(x, y, zIndex)` в `KilnFlex` (единственное ограничение: `position: absolute` только в прямом родителе `relative`/`absolute`, иначе `KCSS0002`) | ≤ 1 dp (порог ±4 dp) |
| `overflow: hidden \| visible`, `direction: ltr \| rtl` | `Modifier.clip(shape)` / `Modifier.clipToBounds()`; `CompositionLocalProvider(LocalLayoutDirection provides ...)` | 0 dp |
| Типографика (`font-*`, `line-height`, `letter-spacing`, `color`, `text-align`, `text-decoration`, `text-transform`, `white-space`, `text-overflow`, `word-break`, `overflow-wrap`, `-webkit-line-clamp`) | Штатный `BasicText` с Inter 4.1 (`LocalKilnFontFamily`), предвычисленным `TextStyle` (`includeFontPadding = false`, `LineHeightStyle(Center, Trim.None, Mode.Tight)`, `LineBreak`, `Hyphens`), `maxLines`, `softWrap`, `TextOverflow.Ellipsis`; без `KilnTextEnvironment`/`TextMeasurer`/`Paragraph`; наследование через `LocalKilnTextStyle` только при явных декларациях на предке | 10/12 кейсов: 0.00 dp; макс. 3.00 dp (`text-detail-title`), baseline ≤ 2 dp (порог ±4 dp) |
| `background-color`, `background-image`, `background-position/size/repeat` | Статический цвет/простой осевой градиент → константный `Modifier.background(Color/Brush, shape)`; анимированный цвет → `drawBehind { drawRoundRect(state.value) }`; сложные/радиальные/многослойные → `Modifier.kilnBackgroundLayers(...)` | Δ ≤ 3/255 |
| `border*`, `border-radius` | Равномерная `solid` рамка → `Modifier.border(w.dp, color, shape)` (только при `w > 0 && alpha > 0`); раздельные стороны / `dashed` → `Modifier.kilnBorder(...)`; радиус → `RoundedCornerShape` / `CircleShape` / `KilnCorners` | Δ ≤ 3/255 |
| `box-shadow` (внешний и `inset`) | Штатные `Modifier.dropShadow(shape, Shadow(radius, color, spread, offset))` и `Modifier.innerShadow(shape, Shadow(...))` (Compose 1.12.1; несколько теней — цепочка модификаторов; анимированные — лямбда-перегрузка `ObserverModifierNode`); собственный `KilnShadowCache` не нужен | `inset-rim`: Δ=0; `shadow`: Δ=0; `shadow-soft`: Δ=1/255 (порог ≤ 3) |
| `opacity`, `transform`, `transform-origin` | `Modifier.graphicsLayer { alpha = ...; scaleX = ...; scaleY = ...; translationX = ...; translationY = ...; rotationZ = ...; transformOrigin = ... }` (для анимируемых — чтение `State.value` внутри лямбды) | Δ ≤ 3/255 |
| `mask-image`, `filter`, `clip-path`, `object-fit`, `pointer-events`, `visibility`, `outline` | `Modifier.kilnMaskImage`, `Modifier.kilnFilter`, `Modifier.kilnClipPolygon`, `ContentScale.Crop/Fit`, отключение pointer/focus, `graphicsLayer { alpha = 0f }` | Δ ≤ 3/255 |
| `transition`, `@starting-style`, `@keyframes`, `:leaving` | Штатные `animate*AsState` / `updateTransition` с `tween` и `CubicBezierEasing`, `@keyframes` → `keyframes {}` / `infiniteRepeatable`, `:leaving` → `AnimatedVisibility` / `Transition`, чтение анимируемых значений внутри `graphicsLayer {}`/`drawBehind {}`, учёт `LocalKilnReducedMotion` | 8/8 базовых кейсов `motion.fixtures.json`: скаляры ≤ 0.012 px, цвет Δ ≤ 1/255 |

### 3.3 Аудит штатных API Compose 1.12.1 и результаты пробы против Chromium golden

Перед реализацией рантайма проведена проба штатных API Compose 1.12.1 (`foundation-layout:1.12.1`, `foundation:1.12.1`, `ui:1.12.1`, `ui-graphics:1.12.1`, `animation-core:1.12.1`) на эталонных фикстурах `packages/test-harness/fixtures.json`, `motion.fixtures.json` и `chromium.golden.json`.

#### Сводка по штатным заменам (Compose 1.12.1)

| Подсистема | Свой код (до) | Штатный API Compose 1.12.1 | Замер против Chromium golden | Решение |
| --- | --- | --- | --- | --- |
| **Тени (`box-shadow`)** | `KilnShadowCache` (bitmap + `BlurMaskFilter` в `KilnPaint.kt`) | `Modifier.dropShadow(shape, Shadow(radius, color, spread, offset))` и `Modifier.innerShadow(...)` (`androidx.compose.ui.draw`, `androidx.compose.ui.graphics.shadow.Shadow`; кэширование внутри `AndroidShadowContext`) | `paint-poster-inset-rim`: Δ=0/255; `paint-poster-shadow`: Δ=0/255; `paint-poster-shadow-soft` (`radius = blur.dp`): Δ=1/255 (порог ≤ 3) | **Заменить на штатные `dropShadow`/`innerShadow`**; `KilnShadowCache` удалить (снимает Q4) |
| **Анимации и переходы** | `KilnTransition`, `KilnAnimation`, `interpolate*` (`KilnMotion.kt`, `KilnAnimatedStyle.kt`) | `animate*AsState`, `updateTransition`, `tween(CubicBezierEasing)`, `keyframes {}`, `infiniteRepeatable`, `AnimatedVisibility` / `Transition`, чтение в `graphicsLayer {}` / `drawBehind {}` | `hero-crossfade`: 0.0000; `hero-scrim-fade`: 0.0000; `poster-width`: 0.0000 px; `navigation-width` (`ease-in-out`): 0.0117 px; `button-focus-plate` (`Color.VectorConverter(Srgb)`): Δ=1/255; `hero-delayed`: 0.0000; `poster-negative-delay`: 0.0000; `hero-keyframes`: 0.0000 | **Заменить на штатный Compose Animation** (примечание: CSS reversing shortening factor и `fill-mode: backwards` с задержкой не встроены в `animate*AsState`, для `:leaving` в `<Show>` — `AnimatedVisibility`, в `<For>` — `Transition`) |
| **Текст** | `KilnTextEnvironment`, `TextMeasurer`, `Paragraph` в `KilnText.kt` | `BasicText` с предвычисленным `TextStyle` (`LineHeightStyle(Center, Trim.None, Mode.Tight)`, `PlatformTextStyle(includeFontPadding = false)`, `TextOverflow.Ellipsis`, `maxLines`, `Hyphens`, `LineBreak`) | 10/12 кейсов `text-*`: **0.00 dp** rect, **0.00 dp** baseline; `text-hero-title`: 1.00 dp / 1.00 dp; `text-detail-title`: **3.00 dp** rect (95 vs 92 dp) / 2.00 dp baseline (все ≤ 4 dp) | **Заменить на `BasicText`**; оставить только 6-строчный хелпер `kilnCollapseWhitespace` для CSS `white-space: normal`/`pre-line` и `text-transform: uppercase` |
| **VirtualList overscan/prefetch** | Свой подсчёт `prefetchCount` + `LazyListPrefetchStrategy(nestedPrefetchItemCount)` | `@ExperimentalFoundationApi` `LazyLayoutCacheWindow(ahead: Dp, behind: Dp)` / `LazyLayoutCacheWindow(aheadFraction, behindFraction)` в `rememberLazyListState(cacheWindow = ...)` | Сохраняет видимое поведение и кэш-окно впереди/позади | **Заменить prefetch-стратегию на `LazyLayoutCacheWindow`** (`overscan`/`prefetch` × `itemSize`/`estimatedItemSize` в dp, либо доля вьюпорта); сохранить `KilnVirtualAnchorTracker`, проверку `K201` и `KilnVirtualListRegistry` (двухэтапное восстановление фокуса Back) |
| **Flex-контейнер** | `FlexLayout.kt` + `KilnLayout.kt` (`SubcomposeLayout` + дерево `LayoutNode`) | `@ExperimentalFlexBoxApi` `androidx.compose.foundation.layout.FlexBox` vs единый `KilnFlex` (`MeasurePolicy` по прямым `Measurable`-детям) | `FlexBox` прошёл **31/59** (≤ 1 dp и ≤ 4 dp), **26/57 валидных кейсов > 4 dp** (включая `phone-360` Δ=486 dp, `phone-411` Δ=562.5 dp; подробная таблица ниже) | **Свой единый `KilnFlex` (`MeasurePolicy`)** — `FlexBox` не покрывает 9 структурных CSS-возможностей без изменения смысла |
| **Фокус** | `KilnFocus.kt`, `KilnFocusModifier.kt`, `KilnFocusRows.kt` | Штатные `focusGroup`, `focusProperties`, `focusRestorer`, `FocusRequester`, `BringIntoViewSpec` | — | Оставить `KilnFocus` для виртуализированных списков и детерминированных сценариев; дублирование с Compose 2D-поиском зафиксировано ниже |
| **Grid** | Не реализуется | Compose 1.12.1 содержит экспериментальный `androidx.compose.foundation.layout.Grid` (`@ExperimentalGridApi`, `GridTrackSize`, `GridFlow`) | — | Вне области по решению владельца; зафиксировано для справки |

#### Проба `androidx.compose.foundation.layout.FlexBox` (1.12.1) на всех 59 layout-кейсах Chromium golden

Проба запускала все 59 layout-кейсов `packages/test-harness/fixtures.json` через официальный `FlexBox` с максимально честным compile-time понижением: явный `alignSelf` вместо `FlexAlignSelf.Auto` (обход бага 1.12.1 в `FlexBoxMeasurePolicy.measureFlexItems`, где `alignContent == Stretch` растягивает всех `Auto`-детей даже при `alignItems = Start/Center`), `alignSelf(Start)` для детей с явным cross-size под `align-items: stretch`, `alignContent(Start)` для `nowrap`, `Modifier.flex { grow; shrink; basis(dp / Percent); alignSelf }`, `Box`-обёртка для `position: absolute` детей.

**Итог пробы `FlexBox`: 31 / 59 PASS (≤ 1 dp и ≤ 4 dp), 28 / 59 FAIL (26 / 57 валидных кейсов FAIL после исключения 2 запрещённых правилом `KCSS0002` кейсов #37 и #51).**

| # | Кейс (`fixtures.json`) | Макс. Δ (dp) | Probes | Статус | Отсутствующая/расходящаяся фича в `FlexBox` |
| --- | --- | ---: | --- | --- | --- |
| 1 | `grow-weighted` | 0.33 | — | PASS | — |
| 2 | `grow-factors-under-one` | 0.00 | — | PASS | — |
| 3 | `shrink-scaled-by-base` | 0.00 | — | PASS | — |
| 4 | `shrink-factors-under-one` | 0.00 | — | PASS | — |
| 5 | `grow-refreeze-at-max` | **20.00** | — | FAIL | Нет `min`/`max` в `FlexConfigScope` и цикла refreeze; `FlexBox` измеряет `Constraints.fixed(targetMain)` поверх `widthIn(max)` |
| 6 | `shrink-refreeze-at-min` | 0.00 | — | PASS | — |
| 7 | `conflicting-min-and-max` | **10.00** | — | FAIL | Нет разрешения конфликта `min-width > max-width` и зажимания `basis` по `min`/`max` |
| 8 | `basis-overrides-width` | 0.00 | — | PASS | — |
| 9 | `zero-percent-definite` | 0.00 | — | PASS | — |
| 10 | `zero-percent-indefinite` | 0.00 | — | PASS | — |
| 11 | `content-basis` | 0.00 | — | PASS | — |
| 12 | `automatic-min-visible` | 0.00 | — | PASS | — |
| 13 | `automatic-min-hidden` | **60.00** | — | FAIL | Безусловно ограничивает shrink по `minIntrinsicWidth`; нет обнуления automatic min-size при `overflow: hidden` |
| 14 | `row-wrap-stretch` | 0.00 | — | PASS | — |
| 15 | `row-wrap-space-between` | 1.00 | — | PASS | — |
| 16 | `row-wrap-space-around` | 0.75 | — | PASS | — |
| 17 | `column-wrap-gap` | 0.00 | — | PASS | — |
| 18 | `wrap-single-line-align-content` | **96.00** | — | FAIL | Игнорирует `alignContent` на однострочном `wrap`-контейнере; также отсутствует `FlexAlignContent.SpaceEvenly` |
| 19 | `justify-space-evenly` | 0.00 | — | PASS | `gap` + `space-evenly` работает |
| 20 | `justify-center-overflow` | 0.00 | — | PASS | — |
| 21 | `main-auto-margins` | **41.67** | — | FAIL | Нет `margin: auto` на главной оси |
| 22 | `cross-auto-margins` | **100.00** | — | FAIL | Нет `margin: auto` на поперечной оси |
| 23 | `cross-align-self-and-stretch` | **28.00** | — | FAIL | `Constraints.fixed` при `Stretch` игнорирует `max-height: 85px` (`c` получает 113 dp вместо 85 dp) |
| 24 | `baseline` | **5.00** | — | FAIL | `FirstBaseline` не синтезирует CSS-baseline по нижнему **margin**-краю не-текстового блока (отличается на `margin-bottom: 5px`) |
| 25 | `percent-calc` | **65.00** | — | FAIL | Нет `calc(A% ± Bpx)` и `%` на `padding`/`max-height` |
| 26 | `indefinite-percent-cross` | **454.00** | — | FAIL | `fillMaxHeight(f)` разрешается от вьюпорта вместо CSS-правила «`%` при неопределённой высоте родителя = `auto`» |
| 27 | `content-and-border-box` | 0.00 | — | PASS | (При compile-time сложении фиксированного `padding+border`) |
| 28 | `border-padding-floor` | **18.00** | — | FAIL | `Modifier.height(8.dp).padding(13.dp)` не поднимает border-box до `padding+border = 26dp` (понижаемо лишь для фиксированных dp, не для `%`-padding) |
| 29 | `percentage-padding-uses-width` | **24.00** | — | FAIL | Нет `%`-padding (в CSS всегда от ширины containing block, даже в `column`) |
| 30 | `aspect-width-and-height` | **27.00** | — | FAIL | `FlexBox` запрашивает `maxIntrinsicWidth` до измерения поперечной высоты — `height: 36px; aspect-ratio: 3/2` даёт неверный main-размер |
| 31 | `aspect-both-explicit` | 0.00 | — | PASS | — |
| 32 | `relative-offset` | 0.00 | — | PASS | — |
| 33 | `absolute-inset-stretches` | **11.39** | — | FAIL | Нет out-of-flow `position: absolute` и `%`-inset (`top: 10%`) |
| 34 | `absolute-end-and-explicit-size` | 0.00 | — | PASS | (Через обёртку `Box`) |
| 35 | `absolute-static-position` | **90.00** | — | FAIL | `Box`-обёртка не знает flex static position (`justify-content: center; align-items: end`) |
| 36 | `absolute-intrinsic-inset` | 0.00 | — | PASS | (Через обёртку `Box`) |
| 37 | `absolute-skips-static-ancestor` | **130.00** | — | N/A (`KCSS0002`) | Запрещено утверждённым правилом: `position: absolute` требует прямого `relative`/`absolute` родителя |
| 38 | `display-variants` | **40.00** | — | FAIL | Нет семантики `display: block` / `inline-block` / `inline-flex` внутри flex |
| 39 | `positioned-stacking` | 0.00 | OK | PASS | (Через обёртку `Box` + `zIndex`) |
| 40 | `overflow-clip` | 0.00 | OK | PASS | — |
| 41 | `rtl-axes` | **8.00** | — | FAIL | Физический `margin-right` в RTL (можно понизить через `absolutePadding`, но требует отслеживания physical vs logical) |
| 42 | `phone-360` | **486.00** | — | FAIL | Реальный макет Plasma: `width: calc(50% - 6px)` + `aspect-ratio: 2/3` внутри `flex-wrap: wrap` |
| 43 | `phone-411` | **562.50** | — | FAIL | Реальный макет Plasma: `width: calc(50% - 6px)` + `aspect-ratio: 2/3` внутри `flex-wrap: wrap` |
| 44 | `plasma-tv-home` | 0.00 | — | PASS | (Через обёртку `Box` для `position: absolute` рейла) |
| 45 | `plasma-tv-poster-expanded` | 0.00 | — | PASS | (Через обёртку `Box`) |
| 46 | `nested-baseline` | **28.00** | — | FAIL | `FlexBox` не пробрасывает baseline от первого flex-ребёнка вверх |
| 47 | `indefinite-basis-falls-back-to-content` | 0.00 | — | PASS | — |
| 48 | `column-percent-after-stretch` | 0.00 | — | PASS | — |
| 49 | `absolute-auto-margins` | **75.00** | — | FAIL | Нет центрирования `position: absolute` через `margin: auto` |
| 50 | `nested-stacking-context` | 0.00 | OK | PASS | — |
| 51 | `absolute-escapes-intervening-clip` | 0.00 | FAIL | N/A (`KCSS0002`) | Запрещено утверждённым правилом `KCSS0002` |
| 52 | `absolute-clipped-by-containing-box` | 0.00 | OK | PASS | — |
| 53 | `absolute-dual-inset-alignment` | **90.00** | — | FAIL | Нет выравнивания `align-self` у `absolute`-ребёнка между двумя inset |
| 54 | `absolute-negative-auto-margins` | **100.00** | — | FAIL | Нет отрицательных `margin: auto` у `absolute` |
| 55 | `absolute-insets-with-ratio` | **90.00** | — | FAIL | Нет `aspect-ratio` совместно с `inset` у `absolute` |
| 56 | `root-auto-inline-margins` | **60.00** | — | FAIL | Нет центрирования корневого элемента через `margin-left/right: auto` |
| 57 | `wrap-column-intrinsic-width` | 0.00 | — | PASS | — |
| 58 | `negative-stack-behind-root` | 0.00 | FAIL | FAIL | Отрицательный `z-index` у `absolute`-ребёнка не может уйти под фон родительского `Box` |
| 59 | `negative-stack-inside-root-context` | 0.00 | OK | PASS | — |

**Вывод по правилу выбора:** `androidx.compose.foundation.layout.FlexBox` 1.12.1 хорошо реализует базовый flex (`grow`, `shrink`, `basis`, `order`, `gap` + `space-*`, `wrap` с несколькими строками), но проваливает **26 из 57** валидных кейсов Chromium golden (> 4 dp), включая реальные мобильные макеты Plasma (`phone-360`, `phone-411`), из-за 9 структурных пробелов (отсутствие `min`/`max` refreeze, `overflow: hidden` min-size=0, однострочный `align-content`, `margin: auto`/отрицательные margin, `calc(% ± px)` и `%`-padding/inset, `aspect-ratio` внутри flex, не-текстовый/вложенный `baseline`, полноценный `position: absolute` с `z-index`-чередованием и static position, `display`-варианты), которые нельзя понизить при компиляции без потери CSS-семантики. Поэтому единым flex-контейнером выбирается собственный **`KilnFlex` (`MeasurePolicy`)**, а для теней, текста, анимаций и кэш-окна `VirtualList` используются штатные API Compose 1.12.1.

#### Аудит `KilnFocus` относительно Compose 2D focus search

`KilnFocus` уже использует штатные `focusGroup()`, `focusRestorer()`, `focusProperties { canFocus = ... }`, `FocusRequester`, `onFocusChanged` и `BringIntoViewSpec`. Места, где `KilnFocus` дублирует встроенный 2D-поиск Compose (`focusProperties { up / down / left / right }`):
1. `Modifier.kilnFocusKeys` перехватывает все стрелки в `onPreviewKeyEvent` и запускает `KilnFocus.navigateFrom` (линейный обход индексов для `Shelf`/`Grid`/`Rail` и переходы по `group.edges`), вместо делегирования 2D-перемещения между смонтированными узлами Compose `FocusOwner` + `focusProperties { up/down/left/right }`.
2. Режим `FocusKind.Spatial` в `KilnFocus.navigateFrom` вручную считает евклидово расстояние по `FocusTarget.centerX`/`centerY`, что дублирует встроенный геометрический 2D-поиск Compose.
3. `KilnFocus.memory[zone]` для `Shelf` частично пересекается со штатным `focusRestorer()`.

Причина сохранения `KilnFocus`: штатные `focusRestorer()` и 2D-поиск работают только по смонтированным composable-узлам и не покрывают виртуализированные off-screen карточки (`LazyRow`/`LazyColumn` с отложенной материализацией и отменой по `epoch`/`revision`/`generation`), сохранение индекса колонки `Grid` при переходе между строками, возврат `Rail → content`, стек модальных `layers` и детерминированные headless-сценарии `spec/focus/scenarios` (общие с DOM).

#### Примечание о `Grid`

В `foundation-layout:1.12.1` присутствует экспериментальный `androidx.compose.foundation.layout.Grid` (`@ExperimentalGridApi`). CSS Grid остаётся вне области Kiln по решению владельца; наличие API зафиксировано для будущей переоценки.

## 4. Стратегия стилей, вариантов, `@media` и токенов

Вся работа каскада переносится из рантайма в компилятор (`packages/cli/src/compose-styles.ts` + `ui-compose.ts`):

1. **Статические элементы (~85% узлов экрана).** Если у элемента нет условных классов, псевдосостояний, `@media` и анимаций, компилятор вычисляет каскад один раз при сборке и эмитирует константы уровня файла: `private val __kilnMod_...`, `private val __kilnFlex_...`, `private val __kilnItem_...`, `private val __kilnText_...`. Ноль аллокаций, ноль `MutableInteractionSource`, ноль парсинга строк в рантайме.
2. **Предвычисленные варианты динамических состояний.**
   - Для `:focus-visible` (как `.card`, `.railItem`) генерируются ровно два предвычисленных варианта (`base` и `focusVisible`) и локальный `isFocused`; `focusHost.controller.focusVisible` читается только при `isFocused == true`, чтобы соседи не инвалидировались.
   - Для `:hover`, `:active`, `:disabled`, `:leaving` и условных классов (`[s.rail, { [s.railExpanded]: railOpen() }]`) компилятор эмитирует переключение между предвычисленными вариантами, подключая `MutableInteractionSource` только если класс реально использует `:hover` или `:active`.
   - Для `@media` (`min-width`, `max-width`, `min-height`, `max-height`, `prefers-reduced-motion`) компилятор генерирует ветвления по `LocalConfiguration.current` / `LocalKilnReducedMotion.current` только для элементов, чьи классы имеют `@media`-правила.
3. **Анимации без рекомпозиций.** `scale`, `opacity`, `translate`, `rotate`, `background-color` (включая `shimmer` и `pulse`) читают `State.value` внутри `Modifier.graphicsLayer {}` / `Modifier.drawBehind {}` → **0 рекомпозиций на кадр анимации**. Layout-анимации (`width`/`height`, например `.rail` 80 → 260 dp или `.poster` 112 → 299 dp) используют `animateDpAsState` и передают `Dp` в модификатор размера.
4. **Токены (`var(--...)`).** В v1 разрешаются `css-compiler` на этапе сборки в Kotlin-константы; при добавлении второй темы заменяются ссылками на `LocalKilnTheme.current`.

## 5. Реактивность, стабильность и skip

1. **Restartable + Skippable.** Все `Screen_*` и `Ui_*` возвращают `Unit`.
2. **Прямые стабильные параметры.** Пользовательский компонент принимает прямые значения (`baseUrl: String`, `item: FixtureItem`, `rowIndex: Double`, `onFocusCard: (String) -> Unit`). Если проп читается внутри `createMemo` или `createEffect` в теле компонента, оборачивается в `rememberUpdatedState(prop)` (сохраняет `r4_effectRerunsOnPropChangeAtRecomposition`).
3. **Изоляция чтений сигналов (`KilnScope`).** Динамические ветки (`Show`, `Switch`, `For`, узлы с условными классами) оборачиваются в не-`inline` `@Composable fun KilnScope(content: @Composable () -> Unit) = content()`. При перемещении фокуса `r0i0 → r0i1` перекомпоновываются только `Ui_PosterCard("r0i0")`, `Ui_PosterCard("r0i1")` и `KilnScope`-ветки Hero (**≤ 2 карточки + hero**), а `Ui_Home`, `VirtualList` и `Rail` не перекомпоновываются.
4. **Контракт `flush` (решение 2026-12-22, вариант A).** `KilnUiReactive.kt` сохраняется без изменения семантики.

## 6. Единый импорт `@plasma-media/kiln`

- `packages/cli/package.json` (`@plasma-media/kiln`) экспортирует единые типы `"."` (`./types/index.d.ts`), `"./prelude"` (`./types/prelude.d.ts`) и внутренний `"./cli"` (`./src/index.ts` для `vite-plugin`).
- Импорты из `@plasma-media/kiln-primitives`, `@kiln/logic`, `@plasma-media/kiln-runtime-web*` в пользовательском коде диагностируются ошибкой `KFR0006` с подсказкой заменить на `@plasma-media/kiln`.
- Все экраны, фикстуры, `bench/ui-proto/kiln-home`, тесты и `docs/dev/*.md` переведены на `@plasma-media/kiln`.

## 7. Судьба `FlexLayout` / `KilnLayout` / каскада и план миграции тестов

- **Из production-рантайма (`packages/runtime-compose/src/main`) убираются:** `KilnLayout.kt` (`LayoutNode`, `SubcomposeLayout`, дерево `KilnLayout`), `FlexLayout.kt` (дерево `LayoutNode`), `KilnUiStyle.kt` (рантайм-парсер CSS и `KilnUiRule`), `KilnText.kt` (`KilnTextEnvironment`/`TextMeasurer`/`Paragraph`), `KilnMotion.kt` / `KilnAnimatedStyle.kt` (ручной таймлайн `KilnTransition`/`KilnAnimation`/`interpolate*`), `KilnShadowCache` в `KilnPaint.kt`, `kilnUiNode` / `kilnUiMount`.
- **Заменяются на:** `KilnFlex.kt` (`KilnFlex`, `KilnFlexContainerStyle`, `KilnFlexItemData`, `KilnFlexMeasurePolicy` по прямым `Measurable`-детям), `KilnRuntimeV2.kt` (`KilnScreenHost`, `KilnScope`, `KilnFocusGroupHost`, `Modifier.kilnButton`, `KilnLoading`, `KilnErrored`, `KilnFor`, `KilnShowPresence`, `KilnVirtualList` с `LazyLayoutCacheWindow`, `LocalKilnFontFamily`, `LocalKilnReducedMotion`), штатные `BasicText`, `Modifier.dropShadow`/`innerShadow`, `animate*AsState`/`updateTransition`/`keyframes`/`AnimatedVisibility`.
- **Миграция тестов:**
  - `LayoutParityTest.kt` переводится с `KilnLayout(LayoutNode)` на `KilnFlex` + `BasicText` + `Modifier.kilnFlexItem(...)` + `Modifier.dropShadow`/`innerShadow`/`kilnBorder`/`kilnBackgroundLayers` (проверяет все кейсы `fixtures.json`, кроме 2 кейсов с `static`-предком для `position: absolute`, против `chromium.golden.json` с порогом ≤ 4 dp!).
  - `Kiln08bParityTest.kt`, `DeclarativeFocusGroupTest.kt`, `FocusScenarioTest.kt`, `FocusPaintTest.kt`, `KilnFocusModifierTest.kt`, `MaskImageTest.kt`, `ShadowAndTextCacheTest.kt`, `KilnImageTest.kt`, `MotionParityTest.kt` переводятся на `KilnFlex`, `BasicText`, `dropShadow`/`innerShadow`, Compose Animation и `Unit`-API v2.
  - `RoborazziVisualGoldenTest.kt` и `UiTraceTest.kt` запускаются на сгенерированных v2 экранах с прежними порогами.
  - **Новые регрессионные тесты (шаг 4):**
    1. Счётчик рекомпозиций на реальной сгенерированной `Screen_Home`: ≤ 2 карточки + hero на одно перемещение фокуса.
    2. Проверка, что `MeasurePolicy` в `KilnFlex` мемоизируется и не пересоздаётся на рекомпозиции (`assertSame`).
    3. Бенчмарк-тест времени `measure` у `KilnFlex` против штатного `Row` на том же наборе детей.
    4. Golden/grep-проверка отсутствия `LayoutNode`/`KilnLayout`/`KilnUiRule`/`kilnUiNode`/`FlexLayout`/`SubcomposeLayout`/`KilnShadowCache` в сгенерированном Kotlin.
    5. Отчёты Compose compiler: все сгенерированные `@Composable` — `restartable skippable`, параметры `stable`.

## 8. Пример сгенерированного Kotlin: ДО и ПОСЛЕ

### 8.1 `PosterCard` — ДО

```kotlin
@Composable
internal fun Ui_PosterCard(
    __kiln_prop_baseUrl: () -> String,
    __kiln_prop_item: () -> FixtureItem,
    __kiln_prop_rowIndex: () -> Double,
    __kiln_prop_onFocusCard: () -> (String) -> Unit,
    __kiln_prop_onRow0PosterLoaded: () -> (String) -> Unit,
): List<LayoutNode> {
    // На каждую рекомпозицию: buildList<LayoutNode>, поиск в 28 правилах __kilnStyles,
    // парсинг строк CSS, нет restart/skip-группы.
    ...
    return listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull("kiln_c_f130f4..."), ...))
}
```

### 8.2 `PosterCard` — ПОСЛЕ

```kotlin
private val __kilnFlex_card = KilnFlexContainerStyle(isPositioned = true)
private val __kilnItem_card = KilnFlexItemData(
    width = LayoutLength(150.0),
    height = LayoutLength(225.0),
    position = LayoutPosition.Relative,
    overflowHidden = true,
)
private val __kilnItem_card_focus = __kilnItem_card.copy(zIndex = 2f)
private val __kilnShape_card = RoundedCornerShape(8.dp)
private val __kilnShadow_card_focus = Shadow(radius = 48.dp, color = Color(0x99000000), spread = 0.dp, offset = DpOffset(0.dp, 16.dp))
private val __kilnItem_fillAbs = KilnFlexItemData(
    position = LayoutPosition.Absolute,
    inset = LayoutEdges(LayoutLength(0.0)),
)
private val __kilnItem_captionScrim = KilnFlexItemData(
    height = LayoutLength(124.0),
    position = LayoutPosition.Absolute,
    inset = LayoutEdges(null, LayoutLength(0.0), LayoutLength(0.0), LayoutLength(0.0)),
)
private val __kilnBrush_captionScrim = Brush.verticalGradient(0f to Color.Transparent, 1f to Color(0xE60A0A0F))
private val __kilnMod_captionScrim = Modifier.kilnFlexItem(__kilnItem_captionScrim).background(__kilnBrush_captionScrim)
private val __kilnItem_captionText = KilnFlexItemData(
    position = LayoutPosition.Absolute,
    inset = LayoutEdges(null, LayoutLength(8.0), LayoutLength(8.0), LayoutLength(8.0)),
)
private val __kilnText_captionText = TextStyle(
    fontSize = 12.sp,
    fontWeight = FontWeight(700),
    color = Color(0xE6FFFFFF),
    textAlign = TextAlign.Center,
    platformStyle = KilnDefaultPlatformTextStyle,
)

@Composable
internal fun Ui_PosterCard(
    baseUrl: String,
    item: FixtureItem,
    rowIndex: Double,
    onFocusCard: (String) -> Unit,
    onRow0PosterLoaded: (String) -> Unit,
) {
    val __prop_baseUrl = rememberUpdatedState(baseUrl)
    val __prop_item = rememberUpdatedState(item)
    val (loaded, setLoaded) = kilnUi_createSignal(false)
    val posterUrl = kilnUi_createMemo { resolveFixtureUrl(__prop_baseUrl.value, __prop_item.value.poster) }

    val focusHost = LocalKilnUiFocus.current
    val reduced = LocalKilnReducedMotion.current
    var isFocused by remember { mutableStateOf(false) }
    val focusVisible = isFocused && (focusHost == null || focusHost.controller.focusVisible)
    val scaleState = animateFloatAsState(
        targetValue = if (focusVisible) 1.1f else 1f,
        animationSpec = if (reduced) snap() else tween(150, 0, KilnEase),
        label = "card-scale",
    )

    KilnFlex(
        style = __kilnFlex_card,
        modifier = Modifier
            .kilnFlexItem(if (focusVisible) __kilnItem_card_focus else __kilnItem_card)
            .size(150.dp, 225.dp)
            .kilnButton(
                id = item.id,
                onFocusChange = { isFocused = it },
                onFocus = { onFocusCard(item.id) },
                onClick = {},
            )
            .graphicsLayer {
                scaleX = scaleState.value
                scaleY = scaleState.value
            }
            .then(if (focusVisible) Modifier.dropShadow(__kilnShape_card, __kilnShadow_card_focus) else Modifier)
            .clip(__kilnShape_card)
            .background(Color(0xFF1A1A23), __kilnShape_card)
            .then(if (focusVisible) Modifier.border(3.dp, Color(0xFFFFFFFF), __kilnShape_card) else Modifier),
    ) {
        KilnScope {
            if (!loaded()) {
                val shimmerColor = rememberKilnInfiniteColorKeyframes(
                    durationMs = 1200,
                    reduced = reduced,
                    fallback = Color(0xFF1A1A23),
                    0f to Color(0xFF1A1A23),
                    0.5f to Color(0xFF24242F),
                    1f to Color(0xFF1A1A23),
                )
                KilnFlex(
                    modifier = Modifier.kilnFlexItem(__kilnItem_fillAbs).drawBehind { drawRect(shimmerColor.value) },
                )
            }
        }
        KilnImageContent(
            src = posterUrl(),
            alt = item.title,
            contentScale = ContentScale.Crop,
            modifier = Modifier.kilnFlexItem(__kilnItem_fillAbs),
            onLoad = {
                setLoaded(true)
                if (rowIndex == 0.0) onRow0PosterLoaded(item.id)
            },
        )
        KilnFlex(modifier = __kilnMod_captionScrim)
        BasicText(
            text = item.title,
            modifier = Modifier.kilnFlexItem(__kilnItem_captionText),
            style = __kilnText_captionText.copy(fontFamily = LocalKilnFontFamily.current),
            maxLines = 3,
            overflow = TextOverflow.Clip,
        )
    }
}
```

### 8.3 Ряд Главной — ПОСЛЕ

```kotlin
KilnScope {
    KilnVirtualList(
        items = rows(),
        keyed = { row: FixtureRow -> row.id },
        direction = "vertical",
        estimatedItemSize = 284.0,
        overscan = 1.0,
        prefetch = 2.0,
        id = "home-rows",
        modifier = __kilnMod_rowsList,
        contentPadding = __kilnPad_rowsList,
        itemSpacing = 32.dp,
    ) { row, rowIdx ->
        KilnFlex(
            style = __kilnFlex_rowBlock,
            modifier = __kilnMod_rowBlock.testTag("row-block-" + row().id),
        ) {
            BasicText(
                text = row().title,
                modifier = __kilnMod_rowTitle,
                style = __kilnText_rowTitle.copy(fontFamily = LocalKilnFontFamily.current),
            )
            KilnVirtualList(
                items = row().items,
                keyed = { item: FixtureItem -> item.id },
                direction = "horizontal",
                itemSize = 166.0,
                overscan = 2.0,
                prefetch = 4.0,
                id = "row-" + row().id,
                modifier = __kilnMod_rowItems,
                contentPadding = __kilnPad_rowItems,
                itemSpacing = 16.dp,
            ) { item, _ ->
                Ui_PosterCard(
                    baseUrl = baseUrl(),
                    item = item(),
                    rowIndex = rowIdx(),
                    onFocusCard = handleFocusCard,
                    onRow0PosterLoaded = handleRow0PosterLoaded,
                )
            }
        }
    }
}
```

## 9. Риски

1. **Двойное измерение `Measurable` в Compose запрещено.** В `KilnFlexMeasurePolicy` запросы размеров до финального `measure()` выполняются только через `minIntrinsicWidth`/`maxIntrinsicWidth`/`minIntrinsicHeight`/`maxIntrinsicHeight`; `measurable.measure(constraints)` вызывается ровно один раз на ребёнка.
2. **Порядок `border`, `clip`, `box-shadow` и `graphicsLayer`.** `graphicsLayer` (масштаб фокуса) и `kilnBoxShadow` должны применяться до `clip(RoundedCornerShape(...))`, чтобы тень не обрезалась.
3. **Размеры карточек внутри `LazyRow`/`LazyColumn`.** Внутри `LazyRow` ребёнок `Ui_PosterCard` получает `Constraints` от `LazyRow` (а не от `KilnFlex`), поэтому компилятор вешает явные `Modifier.width`/`height`/`size` на корневой элемент компонента (как `Modifier.size(150.dp, 225.dp)` на `PosterCard`) в дополнение к `kilnFlexItem`.
4. **Стабильность параметров в отчётах Compose.** Списки из `packages/logic` имеют тип `MutableList<T>`. На `Screen_Home` и `Ui_PosterCard` все параметры стабильны (`String`, `FixtureItem`, `Double`, функции); для всех сгенерированных экранов проверяем отчёты компилятора на шаге 4.

## Открытые вопросы

Нет (все вопросы Q1–Q4 закрыты решениями владельца и координатора от 2026-12-22).
