# Статический эмиттер Compose v2 и единый импорт `@plasma-media/kiln`

> **Цель:** спроектировать статический эмиттер Compose с единым flex-контейнером `KilnFlex` (`MeasurePolicy`), предвычисленными стилями и вариантами, штатными `BasicText`/`AsyncImage`/`Lazy*` и единым импортом `@plasma-media/kiln`.
> **Статус:** действует
> **Обновлено:** 2026-12-28 (KILN-76) · **Решения:** 2026-12-19, 2026-12-20, 2026-12-21, 2026-12-22
> **Связанные:** [решения](../decisions.md), [интерфейс](ui.md), [CSS](css.md), [раскладка](layout.md), [отрисовка](paint.md), [фокус](focus.md), [разбор KILN-09c](../reviews/KILN-09c.md)

## 1. Причина переработки и принятая архитектура

В замере на ТВ ([KILN-09c](../reviews/KILN-09c.md)) сгенерированная Главная (`bench/ui-proto/kiln-home`) отставала от ручного Compose (`bench/ui-proto/reference-compose`) в 4–5 раз по прокрутке (gfxinfo p95 550 против 113 мс) и на +1,1 с по холодному READY. Причина архитектурная:

1. `targets/compose/emit/ui.ts` эмитировал интерпретатор дерева `LayoutNode`: каждая рекомпозиция заново строила списки `LayoutNode`, прогоняла строковый каскад (`KilnUiStyle.kt`), пересчитывала весь экран через `FlexLayout.kt` и `SubcomposeLayout` (`KilnLayout.kt`).
2. Все функции `Ui_*` возвращали `List<LayoutNode>`, из-за чего компилятор Compose не генерировал для них restart/skip-группы.

По решению владельца от 2026-12-22 («Compose: единый flex-контейнер Kiln, CSS без урезаний», [docs/decisions.md](../decisions.md)):
- В сгенерированном Compose **нет дерева `LayoutNode`, нет `SubcomposeLayout`, нет строкового поиска стилей и каскада во время работы**.
- Каждый flex-контейнер в сгенерированном коде — один и тот же composable **`KilnFlex`** с мемоизированным `MeasurePolicy` по правилам CSS Flexbox (устроен так же, как штатные `Row`/`Column` в Compose Foundation), работающий **только на прямых `Measurable`-детях** одного контейнера. Все параметры контейнера (`KilnFlexContainerStyle`) и дочерних элементов (`Modifier.kilnFlexItem(KilnFlexItemData)`) вычисляются **компилятором** в константы.
- Имена `Box`, `Text`, `Image`, `Button`, `Input`, `Scroll`, `Overlay` ниже — внутренние виды элементов компилятора; в TSX с KILN-26 пишут [теги HTML](ui.md#элементы).
- `KilnFlex` — единственный flex-контейнер (KILN-27: `FlexBox` и переключатель контейнера удалены). `Row`/`Column`/`Box` остаются там, где результат доказуемо равен CSS (правило A/C в §3.3); строки и колонки с отрицательным `margin` у детей и контейнеры, чью базовую линию читает родитель, всегда `KilnFlex`. `KCSS0014`–`0016` сняты.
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
| Типографика (`font-*`, `line-height`, `letter-spacing`, `color`, `text-align`, `text-decoration`, `text-transform`, `white-space`, `text-overflow`, `word-break`, `overflow-wrap`, `-webkit-line-clamp`) | Штатный `BasicText` с Inter 4.1 (`LocalKilnFontFamily`), предвычисленным `TextStyle` (`includeFontPadding = false`, `LineHeightStyle(Center, Trim.None, Mode.Tight)`, `LineBreak`, `Hyphens`), `maxLines`, `softWrap`, `TextOverflow.Ellipsis` (`-webkit-line-clamp` теперь тоже даёт `Ellipsis`, KILN-17-4); без `KilnTextEnvironment`/`TextMeasurer`/`Paragraph`; наследование через `LocalKilnTextStyle` только при явных декларациях на предке | 10/12 кейсов: 0.00 dp; макс. 3.00 dp (`text-detail-title`), baseline ≤ 2 dp (порог ±4 dp) |
| `background-color`, `background-image`, `background-position/size/repeat` | Статический цвет → константный `Modifier.background(Color, shape)`; чистый осевой градиент (без радиуса и дублей позиций) → `Modifier.kilnAxialGradient` (полоса-битмап, KILN-17-3), иначе `Modifier.background(Brush, shape)`; анимированный цвет → `drawBehind { drawRoundRect(state.value) }`; сложные/радиальные/многослойные → `Modifier.kilnBackgroundLayers(...)` | Δ ≤ 3/255 |
| `border*`, `border-radius` | Равномерная `solid` рамка → `Modifier.border(w.dp, color, shape)` (только при `w > 0 && alpha > 0`); раздельные стороны / `dashed` → `Modifier.kilnBorder(...)`; радиус → `RoundedCornerShape` / `CircleShape` / `KilnCorners` | Δ ≤ 3/255 |
| `box-shadow` (внешний и `inset`) | Штатные `Modifier.dropShadow(shape, Shadow(radius, color, spread, offset))` и `Modifier.innerShadow(shape, Shadow(...))` (Compose 1.12.1; несколько теней — цепочка модификаторов; анимированные — лямбда-перегрузка `ObserverModifierNode`); собственный `KilnShadowCache` не нужен | `inset-rim`: Δ=0; `shadow`: Δ=0; `shadow-soft`: Δ=1/255 (порог ≤ 3) |
| `opacity`, `transform`, `transform-origin` | `Modifier.graphicsLayer { alpha = ...; scaleX = ...; scaleY = ...; translationX = ...; translationY = ...; rotationZ = ...; transformOrigin = ... }` (для анимируемых — чтение `State.value` внутри лямбды); чистый `Image` с альфа-слоем получает `compositingStrategy = ModulateAlpha` (KILN-17-2) | Δ ≤ 3/255 |
| `mask-image`, `filter`, `clip-path`, `object-fit`, `pointer-events`, `visibility`, `outline` | `Modifier.kilnMaskImage`, `Modifier.kilnFilter`, `Modifier.kilnClipPolygon`, `ContentScale.Crop/Fit`, отключение pointer/focus, `graphicsLayer { alpha = 0f }` | Δ ≤ 3/255 |
| `transition`, `@starting-style`, `@keyframes`, `:leaving` | Штатные `animate*AsState` / `updateTransition` с `tween` и `CubicBezierEasing`, `@keyframes` → `keyframes {}` / `infiniteRepeatable`, `:leaving` → `AnimatedVisibility` / `Transition`, чтение анимируемых значений внутри `graphicsLayer {}`/`drawBehind {}`, учёт `LocalKilnReducedMotion` | 8/8 базовых кейсов `motion.fixtures.json`: скаляры ≤ 0.012 px, цвет Δ ≤ 1/255 |

### 3.3 Аудит штатных API Compose 1.12.1 и результаты пробы против Chromium golden

> **История.** Пробы ниже сравнивали штатный `FlexBox`. С KILN-27 на его месте `KilnFlex`; из этого раздела действуют условия выбора `Row`/`Column`/`Box`.

Перед реализацией рантайма проведена проба штатных API Compose 1.12.1 (`foundation-layout:1.12.1`, `foundation:1.12.1`, `ui:1.12.1`, `ui-graphics:1.12.1`, `animation-core:1.12.1`) на эталонных фикстурах `conformance/fixtures.json`, `motion.fixtures.json` и `chromium.golden.json`.

#### Сводка по штатным заменам (Compose 1.12.1)

| Подсистема | Свой код (до) | Штатный API Compose 1.12.1 | Замер против Chromium golden | Решение |
| --- | --- | --- | --- | --- |
| **Тени (`box-shadow`)** | `KilnShadowCache` (bitmap + `BlurMaskFilter` в `KilnPaint.kt`) | `Modifier.dropShadow(shape, Shadow(radius, color, spread, offset))` и `Modifier.innerShadow(...)` (`androidx.compose.ui.draw`, `androidx.compose.ui.graphics.shadow.Shadow`; кэширование внутри `AndroidShadowContext`) | `paint-poster-inset-rim`: Δ=0/255; `paint-poster-shadow`: Δ=0/255; `paint-poster-shadow-soft` (`radius = blur.dp`): Δ=1/255 (порог ≤ 3) | **Заменить на штатные `dropShadow`/`innerShadow`**; `KilnShadowCache` удалить (снимает Q4) |
| **Анимации и переходы** | `KilnTransition`, `KilnAnimation`, `interpolate*` (`KilnMotion.kt`, `KilnAnimatedStyle.kt`) | `animate*AsState`, `updateTransition`, `tween(CubicBezierEasing)`, `keyframes {}`, `infiniteRepeatable`, `AnimatedVisibility` / `Transition`, чтение в `graphicsLayer {}` / `drawBehind {}` | `hero-crossfade`: 0.0000; `hero-scrim-fade`: 0.0000; `poster-width`: 0.0000 px; `navigation-width` (`ease-in-out`): 0.0117 px; `button-focus-plate` (`Color.VectorConverter(Srgb)`): Δ=1/255; `hero-delayed`: 0.0000; `poster-negative-delay`: 0.0000; `hero-keyframes`: 0.0000 | **Заменить на штатный Compose Animation** (примечание: CSS reversing shortening factor и `fill-mode: backwards` с задержкой не встроены в `animate*AsState`, для `:leaving` в `<Show>` — `AnimatedVisibility`, в `<For>` — `Transition`) |
| **Текст** | `KilnTextEnvironment`, `TextMeasurer`, `Paragraph` в `KilnText.kt` | `BasicText` с предвычисленным `TextStyle` (`LineHeightStyle(Center, Trim.None, Mode.Tight)`, `PlatformTextStyle(includeFontPadding = false)`, `TextOverflow.Ellipsis`, `maxLines`, `Hyphens`, `LineBreak`) | 10/12 кейсов `text-*`: **0.00 dp** rect, **0.00 dp** baseline; `text-hero-title`: 1.00 dp / 1.00 dp; `text-detail-title`: **3.00 dp** rect (95 vs 92 dp) / 2.00 dp baseline (все ≤ 4 dp) | **Заменить на `BasicText`**; оставить только 6-строчный хелпер `kilnCollapseWhitespace` для CSS `white-space: normal`/`pre-line` и `text-transform: uppercase` |
| **VirtualList overscan/prefetch** | Свой подсчёт `prefetchCount` + `LazyListPrefetchStrategy(nestedPrefetchItemCount)` | `@ExperimentalFoundationApi` `LazyLayoutCacheWindow(ahead: Dp, behind: Dp)` / `LazyLayoutCacheWindow(aheadFraction, behindFraction)` в `rememberLazyListState(cacheWindow = ...)` | Сохраняет видимое поведение и кэш-окно впереди/позади | **Заменить prefetch-стратегию на `LazyLayoutCacheWindow`** (`overscan`/`prefetch` × `itemSize`/`estimatedItemSize` в dp, либо доля вьюпорта); сохранить `KilnVirtualAnchorTracker`, проверку `K201` и `KilnVirtualListRegistry` (двухэтапное восстановление фокуса Back) |
| **Flex-контейнер** | `FlexLayout.kt` + `KilnLayout.kt` (`SubcomposeLayout` + дерево `LayoutNode`) | `androidx.compose.foundation.layout.FlexBox` (1.12.1 и 1.13.1) vs `Row`/`Column` vs `KilnFlex` (`MeasurePolicy`) | Повторная проба с полными штатными понижениями: **48/59 (48/57 валидных)** на 1.12.1, **49/59 (49/57 валидных)** на 1.13.1; 5/6 реальных экранных кейсов; на глубине 5 у `FlexBox` 1216 intrinsic-вызовов против 0 у `Row`/`Column` (подробные таблицы ниже) | **На решении владельца** (старый вывод пробы отменён / superseded) |
| **Фокус** | `KilnFocus.kt`, `KilnFocusModifier.kt`, `KilnFocusRows.kt` | Штатные `focusGroup`, `focusProperties`, `focusRestorer`, `FocusRequester`, `BringIntoViewSpec` | — | Оставить `KilnFocus` для виртуализированных списков и детерминированных сценариев; дублирование с Compose 2D-поиском зафиксировано ниже |
| **Grid** | Не реализуется | Compose 1.12.1 содержит экспериментальный `androidx.compose.foundation.layout.Grid` (`@ExperimentalGridApi`, `GridTrackSize`, `GridFlow`) | — | Вне области по решению владельца; зафиксировано для справки |

#### Повторная проба `androidx.compose.foundation.layout.FlexBox` (1.12.1 и 1.13.1) с полными штатными понижениями

> [!NOTE]
> **Предыдущий вывод пробы `FlexBox` (31/59) признан устаревшим (superseded):** в первой пробе отбрасывалась `px`-часть `calc()`, не применялись `BoxWithConstraints`, `Spacer` для `margin: auto`, `absolutePadding` для RTL, `max` для border+padding floor и внешняя/внутренняя обёртка `widthIn`/`heightIn`. Ниже — повторная проба строго на штатных API Compose (без `Layout`, `MeasurePolicy`, `Modifier.layout`) на двух версиях библиотеки. **Выбор контейнера остаётся за владельцем.**

##### Версии `foundation-layout` и требования к обновлению

- **Текущая версия проекта:** `androidx.compose.foundation:foundation-layout:1.12.1` (`compose-bom:2026.09.00`). `FlexBox` помечен `@ExperimentalFlexBoxApi`.
- **Новейшая стабильная версия с стабильным `FlexBox`:** `androidx.compose.foundation:foundation-layout:1.13.1` (также `1.13.0` стабильна; поставляется в `androidx.compose:compose-bom:2026.12.00`, Google Maven `lastUpdated: 2026-12-16`). Аннотация `@ExperimentalFlexBoxApi` удалена — API стабильный; свойства `FlexConfigScope.flexBoxMainAxisMax` переименованы в `flexBoxMainAxisMaxPx`, добавлен `maxItemsInEachLine(Int)`.
- **Требования к обновлению на `1.13.0` / `1.13.1` (из `aar-metadata.properties` и `.pom`):**
  - `compileSdk`: **37.1** (`minCompileSdk=37`, `minCompileMinorSdk=1` — требует установки `platforms;android-37.1` в SDK Manager; локально сейчас установлена только `android-37.0`).
  - `AGP`: `>= 9.1.0` (в проекте уже `9.5.1` — обновление не требуется).
  - `Kotlin`: `kotlin-stdlib >= 2.2.20` (в проекте уже `2.4.21` — обновление не требуется).
  - Зависимости: `compose-bom:2026.12.00` (`foundation`/`foundation-layout`/`ui`/`runtime` `1.13.1`), `androidx.core:core:1.16.0`, `androidx.collection:collection-jvm:1.6.0`.
- Проект при пробе **не обновлялся**: прогон 1.13.1 выполнен через изолированный Gradle init-скрипт в scratch-каталоге (`-x checkDebugAarMetadata -x checkDebugUnitTestAarMetadata`).

##### Сводка по 59 layout-кейсам Chromium golden (`fixtures.json` / `chromium.golden.json`)

- **1.12.1:** без понижений **5 / 59** PASS (≤ 1 dp и ≤ 4 dp) → со штатными понижениями **48 / 59** PASS (**48 / 57** валидных кейсов после исключения запрещённых `KCSS0002` #37 и #51; **9 / 57** валидных кейсов FAIL).
- **1.13.1:** без понижений **7 / 59** PASS → со штатными понижениями **49 / 59** PASS (**49 / 57** валидных кейсов; **8 / 57** валидных кейсов FAIL). В 1.13.1 исправлены баг 1.12.1 с `alignContent == Stretch` (который растягивал `alignSelf = Auto` даже при `alignItems = Start/Center`) и однострочный `align-content` на `wrap`-контейнере (#18: 96 dp → 0.00 dp).

Применённые штатные понижения (без собственного `Layout`/`MeasurePolicy`/`Modifier.layout`):
- **`explicit-alignSelf`**: явный `alignSelf(Start)` для детей с заданным cross-size под `align-items: stretch` (и явный `alignSelf` вместо `Auto` + `alignContent(Start)` для `nowrap` на 1.12.1) — **общее** (для 1.13.1 нужно только правило «explicit cross-size не растягивается»).
- **`BoxWithConstraints` / `propagated-BWC-size`**: разрешение `%` и `calc(A% ± Bpx)` на `width`/`height`/`min`/`max`/`padding`/`inset` (с учётом того, что `%`-padding всегда от ширины, а при неопределённой высоте родителя `%`-высота = `auto`). **Критическая оговорка:** `BoxWithConstraints` (это `SubcomposeLayout`) **падает с `IllegalStateException: Asking for intrinsic measurements of SubcomposeLayout layouts is not supported`**, если является auto-sized ребёнком `FlexBox` (поскольку `FlexBox` вызывает `min/maxIntrinsic` на auto-sized детях). Поэтому ширина от `BoxWithConstraints` на корневом узле должна пробрасываться вниз (`propagated-BWC-size`) — это **условно общее** (работает только когда ширина предка определима сверху).
- **`computed-aspect-ratio`**: вычисление второй оси (`w / ratio` или `h * ratio`), когда одна ось известна — **условно общее** (работает при известной оси от dp/`BoxWithConstraints`, не работает когда ось приходит от контента или `flex-grow`/`shrink`).
- **`Spacer-auto-margin` / `cross-auto-alignSelf` / `root-Box-center`**: `Spacer(Modifier.flex { grow(1f); shrink(0f); basis(0.dp) })` для main-axis `margin: auto`, `alignSelf` для cross-axis `margin: auto`, `Box(fillMaxWidth(), TopCenter)` для корня — **условно общее** (`Spacer` ломается при ненулевом `gap`, т. к. добавляет лишний `gap`, и в `wrap`-контейнерах при переносе строк).
- **`Box-absolute`** (`Box-abs-static-align`, `Box-abs-auto-margin`, `Box-abs-dual-align`, `Box-abs-ratio`, `offset`, `wrapContentSize(unbounded = true)`): обёртка `Box` с `FlexBox` для flow-детей + позиционированные `Box` для `absolute`-детей — **частично общее / условное** (ломает чередование `z-index` между flow- и `absolute`-детьми; для переполнения dual-inset с `align-self` #53 и `aspect-ratio` #55 требует знания размеров родителя через `BoxWithConstraints`).
- **`border-pad-floor`**, **`content-box`**, **`min>max-clamp`**, **`absolutePadding-rtl`**: compile-time `max(size, padding+border)`, сложение `padding+border` для `content-box`, `max(min, max)`, `Modifier.absolutePadding` (с добавлением внешнего margin в `basis`) — **общие**.
- **`outer+inner-maxClamp`**: внешний `Box(Modifier.flex { ... })` + внутренний `widthIn`/`heightIn` — **частичное** (работает для cross-axis `stretch` + `max-height` #23, но **НЕ** работает для main-axis `flex-grow` + `max-width` #5 и `real-text-flex1-max-width`, т. к. `FlexBox` не перераспределяет освободившееся место между соседями).

| # | Кейс (`fixtures.json`) | 1.12.1 без (dp) | 1.12.1 с (dp) | 1.13.1 без (dp) | 1.13.1 с (dp) | Понижение (общее / условное) | Что не выражается / комментарий |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `grow-weighted` | 100.00 | 0.33 | 100.00 | 0.33 | `explicit-alignSelf` (общее) | PASS |
| 2 | `grow-factors-under-one` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 3 | `shrink-scaled-by-base` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 4 | `shrink-factors-under-one` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 5 | `grow-refreeze-at-max` | 100.00 | **20.00** | 100.00 | **20.00** | `outer+inner-maxClamp` (недостаточно) | **Не выражается:** `FlexBox` не делает refreeze по `max-width` — слот `a` остаётся 80 dp вместо 60 dp, `b`/`c` получают 80 вместо 90 dp |
| 6 | `shrink-refreeze-at-min` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 7 | `conflicting-min-and-max` | 100.00 | 0.00 | 100.00 | 0.00 | `min>max-clamp` (общее) | PASS |
| 8 | `basis-overrides-width` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 9 | `zero-percent-definite` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 10 | `zero-percent-indefinite` | 200.00 | 0.00 | 200.00 | 0.00 | `BoxWithConstraints` + `explicit-alignSelf` (общее) | PASS |
| 11 | `content-basis` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 12 | `automatic-min-visible` | 95.00 | 0.00 | 95.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 13 | `automatic-min-hidden` | 95.00 | **60.00** | 95.00 | **60.00** | `explicit-alignSelf` | **Не выражается:** `FlexBox` безусловно ограничивает shrink по `minIntrinsicWidth` (200 dp), игнорируя `overflow: hidden` (ожидается 140 dp) |
| 14 | `row-wrap-stretch` | 31.00 | 0.00 | 31.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 15 | `row-wrap-space-between` | 1.00 | 1.00 | 1.00 | 1.00 | `explicit-alignSelf` (общее) | PASS |
| 16 | `row-wrap-space-around` | 0.75 | 0.75 | 0.75 | 0.75 | `explicit-alignSelf` (общее) | PASS |
| 17 | `column-wrap-gap` | 11.00 | 0.00 | 11.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 18 | `wrap-single-line-align-content` | 96.00 | **96.00** | **0.00** | **0.00** | — | **Исправлено в 1.13.1** (на 1.12.1 — баг `FlexBox`; `FlexAlignContent.SpaceEvenly` отсутствует в обеих версиях) |
| 19 | `justify-space-evenly` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 20 | `justify-center-overflow` | 100.00 | 0.00 | 100.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 21 | `main-auto-margins` | 100.00 | 0.33 | 100.00 | 0.33 | `Spacer-auto-margin` (условное: только `gap=0`, `nowrap`) | PASS (в фикстуре `gap=0`) |
| 22 | `cross-auto-margins` | 100.00 | 0.00 | 100.00 | 0.00 | `cross-auto-alignSelf` (общее) | PASS |
| 23 | `cross-align-self-and-stretch` | 98.00 | 0.00 | 28.00 | 0.00 | `outer+inner-maxClamp` (общее для cross `stretch`) | PASS |
| 24 | `baseline` | 5.00 | **5.00** | 5.00 | **5.00** | — | **Не выражается:** `FirstBaseline` не синтезирует baseline по нижнему **margin**-краю не-текстового блока (ошибка = `margin-bottom: 5px`) |
| 25 | `percent-calc` | 96.00 | 0.00 | 96.00 | 0.00 | `BWC-pct-padding`, `BWC-calc`, `BWC-pct` (условное: не в auto-child `FlexBox`) | PASS |
| 26 | `indefinite-percent-cross` | 454.00 | 0.00 | 454.00 | 0.00 | `BoxWithConstraints` (условное: отслеживание definite H) | PASS |
| 27 | `content-and-border-box` | 80.00 | 0.00 | 16.00 | 0.00 | `content-box` (общее) | PASS |
| 28 | `border-padding-floor` | 100.00 | 0.00 | 100.00 | 0.00 | `border-pad-floor` (общее) | PASS |
| 29 | `percentage-padding-uses-width` | 118.00 | 0.00 | 24.00 | 0.00 | `BWC-pct-padding`, `content-box` (условное) | PASS |
| 30 | `aspect-width-and-height` | 126.00 | 0.00 | 223.00 | 0.00 | `computed-aspect-ratio` (условное: 1 ось известна) | PASS |
| 31 | `aspect-both-explicit` | 96.00 | 0.00 | 96.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 32 | `relative-offset` | 90.00 | 0.00 | 90.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 33 | `absolute-inset-stretches` | 204.00 | 0.39 | 204.00 | 0.39 | `Box-absolute`, `BWC-pct-inset` (условное) | PASS |
| 34 | `absolute-end-and-explicit-size` | 162.00 | 0.00 | 162.00 | 0.00 | `Box-absolute` (условное) | PASS |
| 35 | `absolute-static-position` | 80.00 | 0.00 | 0.00 | 0.00 | `Box-absolute`, `Box-abs-static-align` (условное) | PASS |
| 36 | `absolute-intrinsic-inset` | 160.00 | 0.00 | 160.00 | 0.00 | `Box-absolute` (условное) | PASS |
| 37 | `absolute-skips-static-ancestor` | 188.00 | 130.00 | 188.00 | 130.00 | `Box-absolute` | **N/A (`KCSS0002`):** запрещено утверждённым правилом |
| 38 | `display-variants` | 100.00 | **40.00** | 100.00 | **40.00** | `explicit-alignSelf` | **Не выражается:** `display: inline-flex` ребёнок в flex-строке схлопывается в `width=0` вместо `40` |
| 39 | `positioned-stacking` | 160.00 | 0.00 (OK) | 160.00 | 0.00 (OK) | `Box-absolute` (условное: без чередования `z-index` с flow) | PASS |
| 40 | `overflow-clip` | 30.00 | 0.00 (OK) | 30.00 | 0.00 (OK) | `explicit-alignSelf` (общее) | PASS |
| 41 | `rtl-axes` | 100.00 | 0.00 | 100.00 | 0.00 | `absolutePadding-rtl` + margin в `basis` (общее) | PASS |
| 42 | `phone-360` | 486.00 | **249.00** | 486.00 | **249.00** | `BoxWithConstraints`, `propagated-BWC-size`, `BWC-calc`, `computed-aspect-ratio` | **Не выражается при вложении `FlexBox(wrap)` в `FlexBox(Column)`:** `FlexBox.maxIntrinsicHeight(w)` не симулирует перенос строк и возвращает высоту 1 строки (237 dp вместо 486 dp), из-за чего `root` обрезает сетку до 1 ряда (317 вместо 566 dp). (При `Column` вместо `FlexBox` у `root` проблема пропадает.) |
| 43 | `phone-411` | 562.50 | **287.50** | 562.50 | **287.50** | То же | **Та же причина**, что #42: 355 вместо 642.5 dp (пропадает 2-й ряд карточек) |
| 44 | `plasma-tv-home` | 774.00 | 0.00 | 728.00 | 0.00 | `Box-absolute`, `explicit-alignSelf` (условное) | PASS |
| 45 | `plasma-tv-poster-expanded` | 774.00 | 0.00 | 728.00 | 0.00 | `Box-absolute`, `explicit-alignSelf` (условное) | PASS |
| 46 | `nested-baseline` | 56.00 | **28.00** | 28.00 | **28.00** | — | **Не выражается:** `FlexBox` не пробрасывает `FirstBaseline` от первого flex-ребёнка наружу |
| 47 | `indefinite-basis-falls-back-to-content` | 0.00 | 0.00 | 0.00 | 0.00 | `BoxWithConstraints` (условное) | PASS |
| 48 | `column-percent-after-stretch` | 0.00 | 0.00 | 0.00 | 0.00 | `propagated-BWC-size`, `BWC-pct` (условное) | PASS |
| 49 | `absolute-auto-margins` | 100.00 | 0.00 | 100.00 | 0.00 | `Box-absolute`, `Box-abs-auto-margin` (условное) | PASS |
| 50 | `nested-stacking-context` | 80.00 | 0.00 (OK) | 80.00 | 0.00 (OK) | `Box-absolute` (условное) | PASS |
| 51 | `absolute-escapes-intervening-clip` | 100.00 | 0.00 (FAIL) | 100.00 | 0.00 (FAIL) | `Box-absolute` | **N/A (`KCSS0002`):** запрещено утверждённым правилом |
| 52 | `absolute-clipped-by-containing-box` | 100.00 | 0.00 (OK) | 100.00 | 0.00 (OK) | `Box-absolute` + `offset` + `wrapContentSize(unbounded)` (условное) | PASS |
| 53 | `absolute-dual-inset-alignment` | 120.00 | 0.00 | 120.00 | 0.00 | `Box-absolute`, `Box-abs-dual-align` (под фикстуру/условное: требует известных размеров родителя и формулы зажима при переполнении) | PASS |
| 54 | `absolute-negative-auto-margins` | 40.00 | 0.00 | 40.00 | 0.00 | `Box-absolute`, `Box-abs-auto-margin` + `wrapContentSize(unbounded)` (условное) | PASS |
| 55 | `absolute-insets-with-ratio` | 200.00 | 0.00 | 470.00 | 0.00 | `Box-absolute`, `Box-abs-ratio`, `computed-aspect-ratio` (условное) | PASS |
| 56 | `root-auto-inline-margins` | 100.00 | 0.00 | 100.00 | 0.00 | `root-Box-center` (общее для корня) | PASS |
| 57 | `wrap-column-intrinsic-width` | 0.00 | 0.00 | 0.00 | 0.00 | `explicit-alignSelf` (общее) | PASS |
| 58 | `negative-stack-behind-root` | 80.00 | 0.00 (**FAIL probe**) | 80.00 | 0.00 (**FAIL probe**) | `Box-absolute` | **Не выражается в Compose:** `zIndex(-1f)` на ребёнке не уходит под `Modifier.background`/`drawBehind` родителя |
| 59 | `negative-stack-inside-root-context` | 80.00 | 0.00 (OK) | 80.00 | 0.00 (OK) | `Box-absolute` (условное) | PASS |

##### Реальные экранные кейсы (эталон: Chromium 145.0.7632.6, Inter 4.1)

| Кейс | 1.12.1 без (dp) | 1.12.1 с (dp) | 1.13.1 без (dp) | 1.13.1 с (dp) | Статус | Примечание |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| `real-title-flex1-min0-ellipsis` (длинный заголовок `flex: 1; min-width: 0; ellipsis` + бейдж 64 px) | 0.00 | 0.00 | 0.00 | 0.00 | **PASS** | `title=[0,0,244,24]`, `badge=[256,0,64,24]` |
| `real-title-flex1-overflow-hidden` (то же без `min-width: 0`, только `overflow: hidden`) | 0.00 | 0.00 | 0.00 | 0.00 | **PASS** | Проходит, т. к. `flex: 1` задаёт `basis: 0%` + `grow: 1` (текст не уходит в shrink) |
| `real-two-texts-row` (два текста в строке с `align-items: baseline` и ellipsis слева) | 1.00 | 1.00 | 1.00 | 1.00 | **PASS** | `right.y = 2` против `3` (Δ = 1 dp) |
| `real-text-flex1-max-width` (текстовый блок `flex: 1; max-width: 240px` + кнопка 100 px в строке 480 px) | **124.00** | **124.00** | **124.00** | **124.00** | **FAIL** | **Не выражается в `FlexBox`:** `action.x = 380` вместо `256` — даже с внешней обёрткой + внутренним `widthIn(max = 240.dp)` слот `FlexBox` занимает все 364 dp и отталкивает кнопку на +124 dp |
| `real-wrapping-chips` (строка 320 px с 6 чипами, `flex-wrap: wrap`, `gap: 8px`) | 0.00 | 0.00 | 0.00 | 0.00 | **PASS** | 2 строки чипов совпадают точно |
| `real-card-aspect-ratio` (карточка `150px` `2/3` с `absolute`-подписью + карточка `calc(50% - 8px)` `16/9` с бейджем) | 209.00 | 0.50 | 337.00 | 0.50 | **PASS** | Требует `BoxWithConstraints` + `computed-aspect-ratio` + `Box-absolute` |

**Итог по реальным экранным кейсам:** **5 / 6 PASS (≤ 1 dp)**; проваливается только **`real-text-flex1-max-width` (Δ = 124 dp)** на обеих версиях `FlexBox` (1.12.1 и 1.13.1).

##### Производительность и счётчики `measure()` / `intrinsic`-вызовов (`FlexBox` vs `Row`/`Column`/`Box`)

**Среда замера:** JVM Robolectric 4.16.1 (`sdk = 35`, `w960dp-h720dp-mdpi`), хост Linux `amd64`, 12 ядер CPU; 40 прогревочных проходов + 100 измеренных проходов (`view.measure` + `view.layout` с чередованием ширины на 1 px для обхода view-кэша), листья — `CountingLeaf` с подсчётом `measure` и всех 4 intrinsic-вызовов.

| Сценарий (одинаковые дети) | Движок | Leaf `measure()` | Intrinsic-вызовы (`minW/maxW/minH/maxH`) | 1.12.1 медиана (µs) | 1.12.1 среднее (µs) | 1.13.1 медиана (µs) | 1.13.1 среднее (µs) |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| `tv-poster-card` (150×225, 4 overlay-слоя) | `Box` | 4 | **0** (`0/0/0/0`) | 377.7 | 455.9 | 469.2 | 934.9 |
| `tv-poster-card` (150×225, 4 overlay-слоя) | `FlexBox+Box` | 4 | **0** (`0/0/0/0`) | 308.3 | 458.5 | 479.0 | 793.3 |
| `tv-home-row` (заголовок + ряд из 6 карточек, 25 листьев) | `Row+Column` | 5 (кэш неизм. карточек) | **0** (`0/0/0/0`) | 321.6 | 338.7 | 446.0 | 746.5 |
| `tv-home-row` (заголовок + ряд из 6 карточек, 25 листьев) | `FlexBox` | 25 | **74** (`48/25/1/0`) | 540.1 (**1.7×**) | 636.5 | 1446.7 (**3.2×**) | 1789.2 |
| `tv-home-hero` (заголовок, 3 чипа, текст, 2 кнопки; 7 листьев) | `Row+Column` | 7 | **0** (`0/0/0/0`) | 185.0 | 247.0 | 174.6 | 461.1 |
| `tv-home-hero` (7 листьев) | `FlexBox` | 7 | **27** (`10/5/7/5`) | 227.4 (**1.2×**) | 437.9 | 375.6 (**2.2×**) | 800.8 |
| Вложенность 1 (2 auto-листа) | `Row/Column` | 2 | **0** (`0/0/0/0`) | 83.7 | 176.5 | 109.9 | 277.3 |
| Вложенность 1 (2 auto-листа) | `FlexBox` | 2 | **4** (`2/2/0/0`) | 118.0 (**1.4×**) | 219.5 | 138.6 (**1.3×**) | 370.9 |
| Вложенность 3 (8 auto-листьев) | `Row/Column` | 8 | **0** (`0/0/0/0`) | 105.5 | 265.7 | 138.0 | 284.0 |
| Вложенность 3 (8 auto-листьев) | `FlexBox` | 8 | **96** (`32/32/16/16`) | 226.3 (**2.1×**) | 471.6 | 323.3 (**2.3×**) | 753.2 |
| Вложенность 5 (32 auto-листа) | `Row/Column` | 32 | **0** (`0/0/0/0`) | 161.7 | 300.6 | 191.0 | 314.2 |
| Вложенность 5 (32 auto-листа) | `FlexBox` | 32 | **1 216** (`384/384/224/224`) | 618.6 (**3.8×**) | 1098.8 | 828.7 (**4.3×**) | 1126.2 |

**Ключевые факты по производительности `FlexBox` (одинаково на 1.12.1 и 1.13.1):**
- Количество `measure()` на каждом листе = 1 (не умножается), но **`FlexBox` вызывает `minIntrinsic*` и `maxIntrinsic*` рекурсивно на каждом уровне вложенности** (`4 → 96 → 1 216` вызовов при глубине `1 → 3 → 5`, т. е. 38 intrinsic-вызовов на лист на глубине 5 против `0` у `Row`/`Column`), из-за чего время measure+layout растёт в **2–4.3×** относительно `Row`/`Column`.
- На `tv-home-row` с фиксированными `basis(150.dp)` `FlexBox` всё равно делает **74 intrinsic-вызова** (и ре-измеряет все 25 листьев при изменении ширины на 1 px), тогда как `Row+Column` делает **0 intrinsic-вызовов**.

- `VirtualList`: `LazyLayoutCacheWindow(ahead, behind)` в Compose `1.12.1` передавался через `rememberLazyListState(cacheWindow = ...)`, а в **`1.13.1`** (подтверждено по `foundation-android:1.13.1` `LazyDslKt`) этот overload `rememberLazyListState` стал `@Deprecated`, и `cacheWindow: LazyLayoutCacheWindow` передаётся **напрямую в `LazyRow(..., cacheWindow = ...)` и `LazyColumn(..., cacheWindow = ...)`**. После обновления на `1.13.1` (`KILN-11`) целевой код использует параметр `cacheWindow` на самом `LazyRow`/`LazyColumn`.

#### Повторная проба 3 (2026-12-22): stock-only правило A/B/C (`Row`/`Column` + `FlexBox` 1.13.1 + `Box`/`BoxWithConstraints`)

Чтобы убрать экспоненциальный рост intrinsic-вызовов вложенных `FlexBox` (`4 → 96 → 1 216`) и при этом остаться **строго на штатных компонентах Compose** (ноль кастомных `Layout`/`MeasurePolicy`/`Modifier.layout`), в `FlexBoxProbeTest.kt` проверено детерминированное правило выбора контейнера на этапе компиляции (`foundation-layout:1.13.1`, `compose-bom:2026.12.00`):

- **Правило C (`Box` / `BoxWithConstraints`):** `Box` — для пустых листьев и контейнеров с `position: absolute`-детьми; `BoxWithConstraints` — **только** на контейнере с определённым размером (никогда на auto-ребёнке `FlexBox`).
  - **KILN-76:** если сгенерированный код не читает измеренные размеры (ось дана числом, выражением предка или никому не нужна), на месте `BoxWithConstraints` остаётся `Box` в `KilnScope` ([расхождения](compose-differences.md)).
- **Правило A (`Row` / `Column`):** выбирается, когда раскладка гарантированно совпадает с CSS flex по точному статическому предикату (ниже). Единственный `flex: N` (`basis: 0`) ребёнок с `max-width`/`max-height` понижается в `Modifier.weight(N, fill = false).widthIn(max = ...)` / `.heightIn(max = ...)`.
- **Правило B (`FlexBox`):** во всех остальных случаях — когда реально могут сработать `wrap`, `shrink`, ненулевой `basis` при `grow`, `sum(grow) < 1`, переполнение фиксированного контейнера, `gap` + `space-*`, `auto`-margin + `gap`, cross-`stretch` при неопределённом cross-размере или не-текстовый `baseline`.

##### Точные статические условия для правила A (`Row` / `Column`)

Контейнер с непустым списком flow-детей получает `Row` (`flex-direction: row`) или `Column` (`flex-direction: column`) **тогда и только тогда**, когда выполняются **все** 8 условий:
1. `flex-wrap == nowrap`.
2. Нет комбинации `mainGap > 0` с `justify-content ∈ {space-between, space-around, space-evenly}` (`Arrangement.spacedBy` не комбинируется со `Space*`).
3. Нет комбинации `mainGap > 0` с `margin: auto` по главной оси (`Spacer(weight(1f))` добавил бы лишний зазор `gap`).
4. Нет ребёнка с эффективным `align: stretch` и `crossSize == auto` (без `aspect-ratio`), если поперечный размер контейнера неопределён (`Row`/`Column` с `fillMaxHeight()`/`fillMaxWidth()` растянулся бы до максимума родителя вместо максимума соседей).
5. Если задан `align-items: baseline` или `align-self: baseline`, все flow-дети — текстовые (`BasicText` предоставляет `FirstBaseline`).
6. Если **главный размер контейнера неопределён (`auto`)**: ни один flow-ребёнок не имеет `flex-grow > 0`. (Сжатие невозможно; `Row`/`Column` тождественен CSS flex.)
7. Если **главный размер контейнера определён**:
   - **(7a)** Если есть дети с `flex-grow > 0`, то `Σ(flex-grow) ≥ 1.0` (`Row.weight` нормализует веса к 100% свободного места).
   - **(7b)** У каждого ребёнка с `flex-grow > 0` `flex-basis` равен `0` (`0px` или `0%`), т. к. `Row.weight` распределяет остаток без учёта ненулевого `basis`.
   - **(7c)** `min`/`max` по главной оси у растущих детей допускается только в одном случае: **ровно один** растущий ребёнок, без `min-main > 0`, с `max-main` → `weight(N, fill = false).widthIn(max)` / `.heightIn(max)`.
   - **(7d)** Для всех нерастущих детей: либо все их главные размеры статически известны и их сумма с `gap` и `margin` **не превышает** определённый главный размер контейнера (`Σ ≤ definiteMain`), либо (если размер неизвестен) у них `flex-shrink == 0`, `justify-content ∉ {center, end}` и контейнер не требует клипинга переполнения с сохранением неклипнутой ширины ребёнка. **Важно:** любое известное переполнение (`Σ > definiteMain`) направляется в правило B (`FlexBox`) **даже при `flex-shrink: 0`**, т. к. штатный `Row`/`Column` зажимает переполняющего ребёнка до остатка `remainingSpace` вместо измерения в полную ширину и обрезки по `clipToBounds()` (см. `#40` ниже).
8. Внутри оборачивающего `FlexBox(wrap)` процентные/`calc`-размеры по главной оси округляются вниз до целого физического пикселя (`floor(dp * density) / density`), чтобы `Dp.roundToPx()` на нечётных ширинах вроде `411 dp` (`183.5 → 184 px`, `184+12+184 = 380 > 379`) не переносил 2-ю карточку на следующую строку.

##### Сводка прогона правила A/B/C на `foundation-layout:1.13.1`

- **59 эталонных layout-кейсов Chromium:** **52 / 59 PASS ≤ 1.00 dp** (**52 / 57 валидных кейсов PASS ≤ 1.00 dp**, 0 кейсов в полосе 1–4 dp). По сравнению с чистым `FlexBox` (49/57) исправлены **`#38 display-variants`** (0.00 dp), **`#42 phone-360`** (0.00 dp) и **`#43 phone-411`** (0.50 dp).
- **6 реальных экранных кейсов:** **6 / 6 PASS ≤ 1.00 dp** (включая **`real-text-flex1-max-width` = 0.00 dp** вместо 124 dp на чистом `FlexBox`).
- **Оставшиеся 5 валидных провалов (все — на стороне правила B / Compose, 0 провалов в реальных экранных и телефонных/ТВ-кейсах):**
  1. `#5 grow-refreeze-at-max` (**20.00 dp**): несколько `grow: 1` с `basis: 40px` и `max-width: 60px` на `a` → `FlexBox` не делает refreeze (`b` получает 80 вместо 90 dp).
  2. `#13 automatic-min-hidden` (**60.00 dp**): `overflow: hidden` при shrink → `FlexBox` безусловно ограничивает сжатие по `minIntrinsicWidth` (200 вместо 140 dp).
  3. `#24 baseline` (**5.00 dp**): не-текстовый `align-items: baseline` → `FlexBox` `FirstBaseline` не учитывает `margin-bottom: 5px`.
  4. `#46 nested-baseline` (**28.00 dp**): вложенный не-текстовый baseline → ни `FlexBox`, ни `Row` не пробрасывают baseline пустого вложенного блока наружу.
  5. `#58 negative-stack-behind-root` (прямоугольники 0.00 dp, paint probe **FAIL**): в Compose `zIndex(-1f)` на ребёнке не может рисоваться под `Modifier.background`/`drawBehind` родителя.
  *(Кейсы `#37` и `#51` — N/A по утверждённому запрету `KCSS0002`.)*

##### Выбор контейнера по правилу A/B/C и глубина вложенности `FlexBox`

| Кейс / экран | Выбранные контейнеры по узлам | Вложенных уровней `FlexBox` друг в друга (max depth) | Отклонение (dp) |
| --- | --- | ---: | ---: |
| **TV Home: карточка (`PosterCard`)** | `card=Box(abs-only)` | **0** (depth 0) | — |
| **TV Home: ряд (`HomeRow`)** | `rowBlock=Column(A)`, `rowItems=Row(A)` / `LazyRow`, `card=Box(abs-only)` | **0** (depth 0) | — |
| **TV Home: hero (`HomeHero`)** | `hero=Column(A)`, `metaRow=Row(A)`, `actionsRow=Row(A)` | **0** (depth 0) | — |
| `#44 plasma-tv-home` / `#45` (синтетика) | `root=FlexBox(unknown-size+shrink>0)`, `hero=Column(A)`, `shelf=Row(A)`, `rail=Column(A)` | **0** (depth 1) | 0.00 |
| `#42 phone-360` | `root=Column(A:indefinite-main-no-grow)`, `title=Box`, `rail=FlexBox(wrap)`, `a/b/c=Box` | **0** (depth 1) | 0.00 |
| `#43 phone-411` | `root=Column(A:indefinite-main-no-grow)`, `title=Box`, `rail=FlexBox(wrap)`, `a/b/c=Box` | **0** (depth 1) | 0.50 |
| `real-title-flex1-min0-ellipsis` | `row=Row(A:fixed+flex-zero-basis)`, `title=BasicText`, `badge=Box` | **0** (depth 0) | 0.00 |
| `real-title-flex1-overflow-hidden` | `row=Row(A:fixed+flex-zero-basis)`, `title=BasicText`, `badge=Box` | **0** (depth 0) | 0.00 |
| `real-two-texts-row` | `row=Row(A:fixed+flex-zero-basis)`, `left=BasicText`, `right=BasicText` | **0** (depth 0) | 1.00 |
| `real-text-flex1-max-width` | `row=Row(A:single-flex-max(weight,fill=false))`, `body=BasicText`, `action=Box` | **0** (depth 0) | 0.00 |
| `real-wrapping-chips` | `chips=FlexBox(wrap)`, `chip0..5=BasicText` | **0** (depth 1) | 0.00 |
| `real-card-aspect-ratio` | `row=Row(A:all-fixed-no-overflow)`, `poster=Box(abs-only)`, `backdrop=Box(abs-only)` | **0** (depth 0) | 0.50 |

**Главный итог по вложенности:** на **всех 59 layout-кейсах**, **всех 6 реальных кейсах** и **экране TV Home** максимальная глубина `FlexBox` равна **1** (на TV Home — **0**), то есть **вложенных `FlexBox` внутри `FlexBox` — ноль**.

##### Производительность правила A/B/C vs `Row`/`Column` vs `All-FlexBox` (`1.13.1`, один прогон JVM Robolectric, Linux `amd64`, 12 ядер, 40 warmup + 100 замеров)

| Сценарий | Движок | Max `FlexBox` depth | Leaf `measure()` | Intrinsic-вызовы (`minW/maxW/minH/maxH`) | Медиана (µs) | Среднее (µs) |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| `tv-poster-card` | Plain `Box` | 0 | 4 | **0** (`0/0/0/0`) | 321.9 | 329.9 |
| `tv-poster-card` | **Rule A/B/C (`Box`)** | **0** | 4 | **0** (`0/0/0/0`) | **244.6** | **253.3** |
| `tv-home-row` | Plain `Row+Column` | 0 | 5 | **0** (`0/0/0/0`) | 253.6 | 269.7 |
| `tv-home-row` | **Rule A/B/C (`Column+Row+Box`)** | **0** | 5 | **0** (`0/0/0/0`) | **184.6** | **199.3** |
| `tv-home-row` | All-`FlexBox` (depth 2) | 2 | 25 | 74 (`48/24/1/1`) | 375.5 | 390.2 |
| `tv-home-hero` | Plain `Row+Column` | 0 | 7 | **0** (`0/0/0/0`) | 118.4 | 130.4 |
| `tv-home-hero` | **Rule A/B/C (`Column+Row`)** | **0** | 7 | **0** (`0/0/0/0`) | **79.2** | **84.6** |
| `tv-home-hero` | All-`FlexBox` (depth 2) | 2 | 7 | 34 (`10/10/7/7`) | 182.6 | 175.7 |
| `phone-360-grid` | **Rule A/B/C (`Col+FlexBox[wrap]`)** | **1** | 4 | **3** (`3/0/0/0`, без рекурсии) | **401.4** | **406.6** |
| `nest-depth-1-auto` | Plain `Row/Column` | 0 | 2 | **0** (`0/0/0/0`) | 39.1 | 40.7 |
| `nest-depth-1-auto` | **Rule A/B/C (`Row/Column`)** | **0** | 2 | **0** (`0/0/0/0`) | **38.5** | **41.8** |
| `nest-depth-1-auto` | All-`FlexBox` (depth 1) | 1 | 2 | 4 (`2/2/0/0`) | 49.1 | 57.5 |
| `nest-depth-3-auto` | Plain `Row/Column` | 0 | 8 | **0** (`0/0/0/0`) | 47.5 | 54.0 |
| `nest-depth-3-auto` | **Rule A/B/C (`Row/Column`)** | **0** | 8 | **0** (`0/0/0/0`) | **42.9** | **57.2** |
| `nest-depth-3-auto` | All-`FlexBox` (depth 3) | 3 | 8 | 96 (`32/32/16/16`) | 72.9 | 80.5 |
| `nest-depth-5-auto` | Plain `Row/Column` | 0 | 32 | **0** (`0/0/0/0`) | 69.2 | 73.6 |
| `nest-depth-5-auto` | **Rule A/B/C (`Row/Column`)** | **0** | 32 | **0** (`0/0/0/0`) | **54.5** | **57.9** |
| `nest-depth-5-auto` | All-`FlexBox` (depth 5) | 5 | 32 | 1 216 (`384/384/224/224`) | 236.6 | 264.8 |

*(Разница ~15–25% между идентичными `Plain` и `Rule A/B/C` на `tv-*` — эффект прогрева JIT во время первого сценария; по коду и счётчикам `measure`/`intrinsic` они тождественны.)*

##### Аудит расхождений между правилом A и правилом B (где A и B дали бы разные прямоугольники)

Проба сравнила правило A с принудительным правилом B (`forceFlexBox = true`) на всех 26 кейсах, где сработало правило A:
1. **Единственный найденный случай, где `Row` расходился с CSS flex при разрешённом правиле A (закрыт уточнением условия 7d):** **`#40 overflow-clip` (Δ = 60.00 dp)** — контейнер `width: 120px; overflow: hidden` с ребёнком `width: 180px; flex-shrink: 0`. Штатный `Row` обрезал `maxWidth` ребёнка до `remainingSpace` (`120 dp`), тогда как `FlexBox` измерил его в `180 dp` и обрезал через `clipToBounds()`. После добавления запрета на любое переполнение в условие 7d `#40` уходит в `FlexBox` и даёт **0.00 dp**.
2. **4 случая, где правило A и правило B расходятся, причём правило A СОВПАДАЕТ с Chromium, а `FlexBox` (правило B) ошибается:**
   - `#38 display-variants` (**Δ = 40.00 dp**): `display: inline-flex` ребёнок с `Row` даёт `40 dp` (0.00 dp), а с `FlexBox` схлопывается до `0 dp`.
   - `#42 phone-360` (**Δ = 249.00 dp**) и `#43 phone-411` (**Δ = 287.00 dp**): `Column` вокруг `FlexBox(wrap)` передаёт свободные ограничения по высоте (0.00 / 0.50 dp), тогда как внешний `FlexBox(Column)` запрашивает `maxIntrinsicHeight` у `FlexBox(wrap)` и обрезает 2-ю строку карточек.
   - `real-text-flex1-max-width` (**Δ = 124.00 dp**): `Row` с `weight(1f, fill = false).widthIn(max = 240.dp)` даёт **0.00 dp**, тогда как `FlexBox` оставляет пустой слот 124 dp.
3. **23 остальных кейса из 26, где сработало правило A:** расхождение A vs B равно **0.00 dp**.
4. **Пограничные случаи, сознательно исключённые из правила A условиями 1–7** (при ослаблении условий A разошлось бы с B): `Σ(flex-grow) < 1` (`#2`), `flex-grow > 0` с ненулевым `basis` (`#1`), `justify-content: center/end` при переполнении (`#20`), `gap > 0` + `space-*` (`#19`), cross-`stretch` при неопределённом cross-размере.

*(Утверждено решением владельца от 2026-12-22: **stock-only правило A/B/C на Compose 1.13.1**; `KilnFlex` удалён.)*

#### Символьное правило компилятора (без знания размеров в dp на этапе сборки)

В реальном компиляторе (`targets/compose/emit/styles/layout.ts` + `ui-compose.ts`) многие размеры неизвестны статически (зависят от экрана, родителя, пропов, сигналов, переводов, масштаба шрифта). Поэтому правило пробы переведено в **символьную** форму:

1. **Разделение «неизвестно компилятору» и «CSS-indefinite (не ограничено)»:**
   - **`FixedPx(M)`** — главный размер задан константой `px` во всех ветках варианта (без `%`/`calc`).
   - **`UnboundedCssIndefinite`** — главный размер `auto` **и** главная ось гарантированно не ограничена родителем (например, `Column` с `height: auto` без `max-height`, не растянутый родителем и не зажатый `top+bottom`; либо `Row` внутри горизонтального `LazyRow`). В этом случае сжатие невозможно по правилам CSS.
   - **`BoundedUnknown`** — размер зависит от родителя/экрана/`%`/`calc`/пропов/`@media`, **либо это `Row` с `width: auto` внутри ограниченного родителя** (доступная ширина ограничена → дети с `flex-shrink > 0` могут сжиматься!). `BoundedUnknown` выбирает **`FlexBox`**, если не доказана эквивалентность (например, `Row` с `flex: 1` `basis: 0` и `flex-shrink: 0` на остальных детях при отсутствии переполнения).
2. **Варианты и `@media`:** предикат правила A проверяется по **всем** достижимым комбинациям `@media` и условных классов; если варианты не согласуются (например, `flex-direction: column` на телефоне и `row` на ТВ), компилятор эмитирует выбор контейнера **по статической ветке** (`if (...) { Row(...) } else { Column(...) }`) либо `FlexBox`.
3. **Границы компонентов (`RowScope` / `ColumnScope` / `FlexBoxScope` / `BoxScope`):**
   - Каждый сгенерированный `Ui_<Name>` принимает `modifier: Modifier = Modifier` и применяет его первым на своём корневом composable (идиоматичный Compose). Внутри тела `Ui_<Name>` ссылки на scope родителя отсутствуют, поэтому один и тот же компонент свободно вызывается и в `Row`, и в `Column`, и в `FlexBox`, и в `Box`.
   - Компилятор извлекает метаданные корневого элемента компонента (`ComponentRootMeta`: `grow`, `shrink`, `basis`, `alignSelf`, `width`/`height`/`min`/`max`, `margin`, `position`, `inset`, `zIndex`) и в **месте вызова** навешивает scope-зависимые модификаторы (`RowScope.weight`/`align`/`alignByBaseline`, `ColumnScope.weight`/`align`, `FlexBoxScope.flex { ... }`, `BoxScope.align`/`matchParentSize`) на передаваемый `modifier`.
   - `KilnScope`, `KilnFor`, `KilnShowPresence`, `KilnLoading`, `KilnErrored` не создают обёрточных `Layout`-узлов и сохраняют receiver-scope родительского контейнера внутри своих лямбд.
   - Для слота `props.children`: если родительский контейнер слота содержит неизвестных детей, он выбирает `FlexBox` (или `Column` при `UnboundedCssIndefinite` / `Box` при `absolute`), а сам слот передаётся как `@Composable () -> Unit = {}`.
4. **Аудит TV Home (`bench/ui-proto/kiln-home/web/src/screens/Home.tsx`) по строгому символьному правилу:**
   - `root` (`#home-root`, `960×540`, все дети `absolute`/`display: none`) → **`Box`** (depth 0, 0 intrinsics).
   - `heroBackdrop` (все дети `absolute`) → **`Box`** (depth 0, 0 intrinsics).
   - `heroText` (`Column`, `height: auto`, `UnboundedCssIndefinite`) → **`Column`** (depth 0, 0 intrinsics).
   - `rowsList` → **`LazyColumn`**; `rowBlock` (`Column`, `height: auto` внутри `LazyColumn`) → **`Column`** (depth 0, 0 intrinsics); `rowItems` → **`LazyRow`**.
   - `PosterCard` (`.card`, все дети `absolute`) → **`Box`** (depth 0, 0 intrinsics).
   - **`.rail`** (`height: 540px` фиксировано, дети через `<For each={RAIL_ITEMS}>` с неизвестным компилятору числом элементов, у `.railItem` CSS-дефолт `flex-shrink: 1`): строгое символьное правило **консервативно выбирает `FlexBox` (depth 1)**, а `.railItem` внутри него (`40×40`, 1 ребёнок `18×18 ≤ 40`) получает **`Row` (правило A)**.
   - **Итог для TV Home:** вложенных `FlexBox` внутри `FlexBox` — **0** (на всём горячем пути Hero / ряды / `PosterCard` — **0 `FlexBox` и 0 intrinsics**; единственный `FlexBox` depth 1 — `.rail` из-за динамического `<For>` + `height: 540px` + дефолтного `flex-shrink: 1` у `.railItem`, правило не ослаблялось).

#### Предложение диагностик для невыразимых в штатном Compose паттернов (коды с `KCSS0014`; на утверждение владельца, в код пока НЕ добавлены)

**1. Проверка `#13` (`automatic-min-hidden`) — байткод `1.13.1` + замеры против Chromium `145.0.7632.6`:**
- В `foundation-layout-android:1.13.1` `FlexBoxMeasurePolicy` безусловно ограничивает сжатие через `ResolvedFlexItemInfo.getMinMainAxisSize()` → `measurable.minIntrinsicWidth(flexBoxCrossAxisMaxPx)` (или `minIntrinsicHeight`). `FlexConfigScope` не имеет переопределения минимального размера, и ни один штатный модификатор (`widthIn`, `defaultMinSize`, `wrapContentWidth`, `IntrinsicSize`, `horizontalScroll`, `clipToBounds`) не понижает `minIntrinsicWidth` ниже собственной минимальной ширины ребёнка.
- **Видимый результат в Compose `FlexBox` против Chromium** (строка `width: 240px; column-gap: 12px`, ребёнок `chip` с `overflow: hidden`, дефолтные `flex-shrink: 1; flex-basis: auto`, без `flex: 1`, рядом `badge` `64×24` `flex-shrink: 0`; доступно `chip` = `164 px`):
  - **Одно длинное слово** (`"SupercalifragilisticexpialidociousTitle"`, 283 px), `white-space: nowrap; ellipsis`:
    - Chromium: `chip=[0, 1, 164, 22]`, `badge=[176, 0, 64, 24]` (обрезано с `…`, бейдж на месте).
    - Compose `FlexBox`: `chip=[0, 1, 283, 22]`, `badge=[295, 0, 64, 24]` (**Δ = 119 dp** — `minIntrinsicWidth` равен длине неразрывного слова `283 dp`, `chip` не сжимается и выталкивает `badge` за границу строки).
  - **То же одно длинное слово**, `white-space: normal`:
    - Chromium: `chip=[0, 0, 164, 22]`, `badge=[176, 0, 64, 24]`.
    - Compose `FlexBox`: `chip=[0, 0, 283, 22]`, `badge=[295, 0, 64, 24]` (**Δ = 119 dp**, то же переполнение).
  - **Несколько слов** (`"The Lord of the Rings Fellowship"`, самое длинное слово `"Fellowship"` = 82 px ≤ 164 px), `white-space: normal`:
    - Chromium: `chip=[0, 0, 164, 44]`, `badge=[176, 0, 64, 24]`.
    - Compose `FlexBox`: `chip=[0, 0, 164, 44]`, `badge=[176, 0, 64, 24]` (**Δ = 0.00 dp PASS** — `BasicText.minIntrinsicWidth` равен длине самого длинного слова `82 dp < 164 dp`, перенос на 2 строки точный).
  - **Те же несколько слов**, `white-space: nowrap; ellipsis`:
    - Chromium: `chip=[0, 1, 164, 22]`, `badge=[176, 0, 64, 24]`.
    - Compose `FlexBox`: `chip=[0, 1, 164, 22]`, `badge=[176, 0, 64, 24]` (**Δ = 0.00 dp PASS** — даже при `softWrap = false` `BasicText.minIntrinsicWidth` остаётся длиной одного слова `82 dp`, поэтому многословный заголовок сжимается и обрезается `…`, пока самое длинное слово помещается в доступную ширину).
- Поскольку под паттерн (`overflow: hidden` + дефолтные `flex-shrink: 1; flex-basis: auto`) попадают обычные чипы/карточки/теги, и многословный текст в них работает точно, **`KCSS0015` предлагается как `warning`**, а не `error`.

**2. Проверка `#24` (`align-items: baseline` с не-текстовым ребёнком) — замеры против Chromium `145.0.7632.6`:**
- **Иконка `18×18` без `margin-bottom` + `<Text>` (`24px`, `line-height: 30px`):**
  - Chromium: `icon=[0, 5, 18, 18]`, `label=[26, 0, 126, 30]`.
  - Compose `FlexBox`: `icon=[0, 5, 18, 18]`, `label=[26, 0, 126, 30]` (**Δ = 0.00 dp PASS** — `FlexBox` синтезирует baseline по нижнему краю `placeable.height`, что совпадает с border-box bottom в CSS).
- **Два пустых блока `40×20` и `40×40` без `margin-bottom`:**
  - Chromium: `a=[0, 20, 40, 20]`, `b=[48, 0, 40, 40]`.
  - Compose `FlexBox`: `a=[0, 20, 40, 20]`, `b=[48, 0, 40, 40]` (**Δ = 0.00 dp PASS**).
- **Иконка `12×12` с `margin-bottom: 6px` + `<Text>` (`24px`, `line-height: 30px`):**
  - Chromium: `icon=[0, 11, 12, 12]`, `label=[20, 0, 126, 30]` (baseline = border-box bottom = `23`, `margin-bottom` уходит ниже).
  - Compose `FlexBox` (с простым `FirstBaseline`): `icon=[0, 5, 12, 12]`, `label=[20, 0, 126, 30]` (**Δ = 6.00 dp**, т. к. `absolutePadding(bottom = 6.dp)` вошло в `placeable.height`).
  - **Важно:** штатный `FlexConfigScope.alignSelf { measured -> measured.measuredHeight - marginBottomPx }` в `FlexBox 1.13.1` позволяет вычесть `margin-bottom` прямо в `FlexBox` без кастомного `Layout` и закрыть `#24` в **0.00 dp**! Если владелец предпочтёт не усложнять эмиттер, ошибкой ограничивается только не-текстовый лист с `margin-bottom > 0`; иконки/картинки без `margin-bottom` **никогда не запрещаются**.
- Единственный действительно невыразимый случай baseline — **`#46 nested-baseline`**: вложенный контейнер с собственными flow-детьми внутри `align-items: baseline` (Compose не пробрасывает baseline внутреннего ребёнка из `Row`/`FlexBox` наружу).

| Код | Уровень | Кейс | Точный статически детектируемый CSS-паттерн | Текст подсказки | Затрагивает TV Home / телефон / обычный UI? |
| --- | --- | --- | --- | --- | --- |
| `KCSS0014` | `error` | `#5 grow-refreeze-at-max` | В одном контейнере `≥ 2` flow-детей с `flex-grow > 0`, и хотя бы у одного из них задан `max-width` (row) / `max-height` (column) (или `min-main > 0` при ненулевом `basis`). | «Несколько растущих flex-элементов с `max-width`/`max-height` не поддерживаются штатным `FlexBox` (нет перераспределения остатка после упора в предел). Задайте фиксированный размер ограниченному элементу или оставьте `flex-grow` на одном элементе.» | Нет (одиночный `flex: 1; max-width` идёт по правилу A `weight(fill=false) + widthIn`). |
| `KCSS0015` | `warning` | `#13 automatic-min-hidden` | Flow-ребёнок внутри контейнера правила B (`FlexBox`) имеет `overflow: hidden`, `flex-shrink > 0` и `flex-basis` не `0`/`0%` (без явного `flex: 1`). | «Штатный `FlexBox` не сжимает элемент с `overflow: hidden` ниже ширины самого длинного неразрывного слова или минимальной ширины его содержимого. Если элемент должен обрезаться до доступного места (включая длинные слова), добавьте `flex: 1` (`flex-basis: 0`).» | Многословный текст работает точно (`0.00 dp`); предупреждение сработает на чипах/карточках с `overflow: hidden` внутри `FlexBox` без `flex: 1`. TV Home и `phone-360`/`411` не затронуты. |
| `KCSS0016` | `error` | `#46 nested-baseline` (и опционально `#24` с `margin-bottom > 0`, если не применять `alignSelf { measuredHeight - marginBottomPx }`) | Контейнер с `align-items: baseline` (или ребёнок с `align-self: baseline`), у которого выравниваемый ребёнок — вложенный контейнер с flow-детьми (не `<Text>` и не пустой лист/иконка/`Image`). | «`align-items: baseline` не пробрасывает базовую линию из вложенного контейнера в Compose. Выравнивайте по `baseline` текстовые элементы и листья (`Image`/иконки) либо используйте `align-items: center` / `flex-end`.» | Нет: иконка/картинка без `margin-bottom` рядом с `<Text>` (`0.00 dp`) и два `<Text>` (`1.00 dp`) полностью разрешены; TV Home и телефон не затронуты. |
| `KCSS0017` | `error` | `#58 negative-stack-behind-root` | Элемент с `z-index < 0` внутри родителя с собственным фоном (`background-color`/`background-image`), без промежуточного stacking context. | «Отрицательный `z-index` не рисует элемент позади фона родителя в Compose. Используйте неотрицательный `z-index` и порядок дочерних элементов (фон отдельным слоем под контентом).» | Нет. |
| `KCSS0018` | `error` | KILN-10b, переход `rotate` → `translate` | `transition` на `transform`, а в достижимых вариантах списки функций несовместимы. Добавлена KILN-10c, [расхождения, раздел 1](compose-differences.md#1-ограничения-утверждённые-владельцем-2026-12-22). | «transition не может плавно переключить transform: списки функций несовместимы. Запишите в обоих состояниях один набор функций в одном порядке.» | Нет. |

#### Аудит `KilnFocus` относительно Compose 2D focus search

`KilnFocus` уже использует штатные `focusGroup()`, `focusRestorer()`, `focusProperties { canFocus = ... }`, `FocusRequester`, `onFocusChanged` и `BringIntoViewSpec`. Места, где `KilnFocus` дублирует встроенный 2D-поиск Compose (`focusProperties { up / down / left / right }`):
1. `Modifier.kilnFocusKeys` перехватывает все стрелки в `onPreviewKeyEvent` и запускает `KilnFocus.navigateFrom` (линейный обход индексов для `Shelf`/`Grid`/`Rail` и переходы по `group.edges`), вместо делегирования 2D-перемещения между смонтированными узлами Compose `FocusOwner` + `focusProperties { up/down/left/right }`.
2. Режим `FocusKind.Spatial` в `KilnFocus.navigateFrom` сам выбирает цель по `FocusTarget.rect` (правило `FocusFinder`, KILN-72), что дублирует встроенный геометрический 2D-поиск Compose.
3. `KilnFocus.memory[zone]` для `Shelf` частично пересекается со штатным `focusRestorer()`.

Причина сохранения `KilnFocus`: штатные `focusRestorer()` и 2D-поиск работают только по смонтированным composable-узлам и не покрывают виртуализированные off-screen карточки (`LazyRow`/`LazyColumn` с отложенной материализацией и отменой по `epoch`/`revision`/`generation`), сохранение индекса колонки `Grid` при переходе между строками, возврат `Rail → content`, стек модальных `layers` и детерминированные headless-сценарии `spec/focus/scenarios` (общие с DOM).

#### Примечание о `Grid`

В `foundation-layout:1.12.1` присутствует экспериментальный `androidx.compose.foundation.layout.Grid` (`@ExperimentalGridApi`). CSS Grid остаётся вне области Kiln по решению владельца; наличие API зафиксировано для будущей переоценки.

## 4. Стратегия стилей, вариантов, `@media` и токенов

Вся работа каскада переносится из рантайма в компилятор. Единственный каскад — `cascade` из `core/style`; один механизм вариантов — `targets/compose/emit/styles/variants.ts`.

1. **Оси и миры.** Ось — булево условие времени выполнения: условный класс, условие `@media`, состояние (`leaving`, `disabled`, `focus-visible`, `active`, `hover`, `focus`). Мир — одно достижимое сочетание осей: `focus-visible` только вместе с `focus`; точки ширины и высоты — каждый порог, середины между соседними и по единице за краями, поэтому дробные ширины учтены, а невозможные сочетания отброшены. Больше 12 осей на элементе — внутренняя ошибка компилятора с файлом и строкой.
2. **Выражение.** `StyleVariants.expr(project)` строит по значениям во всех мирах минимальное Kotlin-выражение: константа, если значение не меняется, иначе дерево `if` только по значимым осям. Элемент без вариантов даёт тот же Kotlin, что и раньше: константы уровня файла.
3. **Модификаторы.** Цепочка собирается группами в порядке CSS: parent-scope, размеры, `graphicsLayer`, внешние тени, фон, внутренние тени, clip, рамка, эффекты, интерактивность, padding. Группа вычисляется для варианта целиком и подключается через `.then(if …)`. `kilnButton`, `testTag`, `semantics` от вариантов не зависят.
4. **Родитель и ребёнок.** Если от условий контейнера зависит контекст ребёнка (`align-items`, `flex-direction`, `padding`, рамка…), его оси наследует ребёнок. Вид контейнера один на все варианты: при расхождении берётся `FlexBox`, дети не пересоздаются.
5. **`@media`.** `rememberKilnViewport()` читает размер окна из `LocalWindowInfo` в dp; каждое условие — `derivedStateOf` в начале `Ui_*`, поэтому смена ширины без перехода порога не перекомпоновывает. `prefers-reduced-motion` — `LocalKilnReducedMotion`.
6. **`display` и `position`.** Скрытый вариант — `if (!hidden)`. Ребёнок, который бывает и в потоке, и `absolute`, объявляется через `movableContentOf` и вызывается в одном из двух мест.
7. **Корень компонента.** Оси `@media` вызывающий вычисляет сам. Если parent-scope корня (`flex-*`, `align-self`, `margin`, `position`, `inset`, размеры) зависит от класса или состояния, у `Ui_*` есть параметр `__kilnParent: ((Int) -> Modifier)?`: компонент передаёт номер варианта. Такой `z-index` компонент ставит сам.
8. **Движение** (`compose-motion.ts`). Анимируемое значение подменяется в стиле выражением, читающим текущее значение, поэтому обычные генераторы модификаторов работают без изменений. Переходы — `rememberKiln{Float,Color}Transition` с длительностью, задержкой и кривой нового состояния; `@keyframes` — `rememberKilnAnimationClock`. Интерполируется всё, что каталог помечает `numeric`, `color`, `transform`. Opacity и transform читаются в `graphicsLayer {}`, фон — в `drawBehind {}`, относительный `inset` — в `offset {}`; размеры — в композиции.
9. **Токены (`var(--...)`).** В v1 разрешаются `core/style` на этапе сборки в Kotlin-константы; при добавлении второй темы заменяются ссылками на `LocalKilnTheme.current`.

Проверки: `compose-catalog-coverage.test.ts` (каждое свойство каталога из четырёх мест), `CompiledVariantsParityTest` (кейсы `conformance/variants.cases.mjs` против Chromium), `CompiledVariantsStateTest`.

### 4.1 Ограниченный родитель, корень компонента, отрицательный margin (KILN-10c)

Только штатные модификаторы; геометрия сверяется с Chromium (`CompiledVariantsParityTest`).

- **Переполнение.** `Row` и `Column` с авто-высотой сжимают содержимое до границы родителя. Где CSS даёт переполнение, контейнер с размером по содержимому получает `wrapContentHeight/Width(<как выравнивает родитель>, unbounded = true)` перед краской. Модификатор не добавляется, когда у родителя нет верхней границы или содержимое статически помещается, и никогда не ставится над `Scroll` и `VirtualList` без своего размера (бесконечные ограничения для них — падение). Сжимаемый элемент с `overflow: hidden` внутри `KilnFlex` держит размер от родителя, а дети сохраняют свои (KILN-27). «Ось CSS неопределённа» (`basis*Expr == null`) и «Compose не даёт границы» (`openW`/`openH`) — разные признаки. Корень компонента снимает границу сам, вызывающий передаёт выравнивание и признак заданного размера `__kilnForcedV|H`.
- **Корень компонента как flex-элемент.** Вызывающий строит для вызова те же модификаторы, что для обычного элемента (`componentLayout`): `flex-basis`, растяжение, проценты, `margin`. Внутри компонента `flex-basis` не становится `width`/`height`. Растущий элемент с максимумом в `Row`/`Column` занимает свою долю целиком: `weight(fill = false).widthIn(max).fillMaxWidth()`.
- **Отрицательный `margin` при известном размере.** Элемент занимает `размер + margin`, содержимое сохраняет размер: `width(80).wrapContentWidth(AbsoluteAlignment.Right, unbounded = true).width(100)`; с двух сторон — две вложенные пары.
- **Размер неизвестен.** По главной оси отрицательный `margin` вычитается из расстояния до соседа, пока оно не меньше нуля (вместо `spacedBy` отступ получает каждый ребёнок); по поперечной при `stretch` размер равен внутреннему размеру родителя минус `margin`; у `position: absolute` `margin` сдвигает элемент, а у растянутого между `inset` прибавляется к ним. Что не покрыто — [расхождения, раздел 5](compose-differences.md#5-записано-kiln-10b-ждёт-решения-владельца).
- **`overflow-wrap`.** Штатного `normal` нет, поведение всегда `anywhere` (там же).

## 5. Реактивность, стабильность и skip

1. **Restartable + Skippable.** Все `Screen_*` и `Ui_*` возвращают `Unit`.
2. **Прямые стабильные параметры.** Пользовательский компонент принимает прямые значения (`baseUrl: String`, `item: FixtureItem`, `rowIndex: Double`, `onFocusCard: (String) -> Unit`). Если проп читается внутри `createMemo` или `createEffect` в теле компонента, оборачивается в `rememberUpdatedState(prop)` (сохраняет `r4_effectRerunsOnPropChangeAtRecomposition`).
3. **Изоляция чтений сигналов (`KilnScope`).** Динамические ветки (`Show`, `Switch`, `For`, узлы с условными классами) оборачиваются в не-`inline` `@Composable fun KilnScope(content: @Composable () -> Unit) = content()`. При перемещении фокуса `r0i0 → r0i1` перекомпоновываются только `Ui_PosterCard("r0i0")`, `Ui_PosterCard("r0i1")` и `KilnScope`-ветки Hero (**≤ 2 карточки + hero**), а `Ui_Home`, `VirtualList` и `Rail` не перекомпоновываются.
4. **Контракт `flush` (решение 2026-12-22, вариант A).** `KilnUiReactive.kt` сохраняется без изменения семантики.

## 6. Единый импорт `@plasma-media/kiln`

- `cli/package.json` (`@plasma-media/kiln`) экспортирует единые типы `"."` (`./types/index.d.ts`), `"./prelude"` (`./types/prelude.d.ts`) и внутренний `"./cli"` (`./src/index.ts` для `vite-plugin`).
- Импорты из `@plasma-media/kiln-primitives`, `@kiln/logic`, `@plasma-media/kiln-runtime-web*` в пользовательском коде диагностируются ошибкой `KFR0006` с подсказкой заменить на `@plasma-media/kiln`.
- Все экраны, фикстуры, `bench/ui-proto/kiln-home`, тесты и `docs/dev/*.md` переведены на `@plasma-media/kiln`.

## 7. Судьба `FlexLayout` / `KilnLayout` / каскада и план миграции тестов

- **Из production-рантайма (`targets/compose/runtime/ui/src/main`) убираются:** `KilnLayout.kt` (`LayoutNode`, `SubcomposeLayout`, дерево `KilnLayout`), `FlexLayout.kt` (дерево `LayoutNode`), `KilnUiStyle.kt` (рантайм-парсер CSS и `KilnUiRule`), `KilnText.kt` (`KilnTextEnvironment`/`TextMeasurer`/`Paragraph`), `KilnMotion.kt` / `KilnAnimatedStyle.kt` (ручной таймлайн `KilnTransition`/`KilnAnimation`/`interpolate*`), `KilnShadowCache` в `KilnPaint.kt`, `kilnUiNode` / `kilnUiMount`.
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
4. **Стабильность параметров в отчётах Compose.** Списки из `core/logic` имеют тип `MutableList<T>`. На `Screen_Home` и `Ui_PosterCard` все параметры стабильны (`String`, `FixtureItem`, `Double`, функции); для всех сгенерированных экранов проверяем отчёты компилятора на шаге 4.

## 10. KILN-17: ускорение сгенерированных экранов (2026-12-23)

Основание — замеры на ТВ ([доказательства](../evidence/tv-kiln-plasma-2026-12-23.md)). Четыре правила только на стороне Compose-выхода: TSX/CSS не меняются, DOM-выход побайтово идентичен (снапшот `.orchestration/snapshot.mjs`: 446 записей, 0 расхождений в 59 DOM-ключах).

1. **Свойства компонентов — функции чтения `() -> T`** (коммит `3e9722b`). Вызов `Ui_X` получает выражения пропа внутри лямбд, поэтому скоуп вызывающего не подписывается на сигнал: смена сигнала перекомпоновывает только компоненты-читатели. Исключения: проп-функции (хендлеры) передаются значениями, выражения с composable-only вызовами (`COMPOSABLE_ONLY_CALLS`) и локациями композиции вычисляются до вызова. Внутри `Ui_X` каждый проп оборачивается в `rememberUpdatedState` + стабильный геттер `__kiln_prop_*`, так что memo/effect/handler видят свежее значение, а не зафиксированное. Итог на фикстуре [prop-lazy](../../fixtures/prop-lazy/src/screens/Cards.tsx) (20 карточек, сигнал читает только фокусированная): старый эмиттер перекомпоновывал все 20, новый — только `[btn:c7]` (мутация проверена: тест на старом эмиттере падает). Тесты: `LazyPropsTest` (runtime/ui), ассерты в `compose-layout.test.ts`, обновлённые golden.
2. **`CompositingStrategy.ModulateAlpha` для чистых `Image`** (коммит `1c4862d`). Если у `Image` в `graphicsLayer` только альфа (нет других групп покраски, нет `visibility: hidden`), к `.graphicsLayer {` добавляется `compositingStrategy = CompositingStrategy.ModulateAlpha` — альфа-модуляция на GPU-слое без перерисовки содержимого при фокусе и переходах.
3. **Аксиальный градиент полосой битмапа** (коммит `8ae6699`). Одиночный осевой градиент (0/90/180/270 deg, процентные позиции, без скруглений и дублей позиций) рисуется `Modifier.kilnAxialGradient(listOf(...), horizontal, reverse)`: `drawWithCache` рендерит полос 1×H (или W×1) один раз в точном размере элемента, `drawImage` растягивает её строки один-в-один — совпадение с шейдером попиксельное, на кадр остаётся выборка кэшированного битмапа. Скругления и дубли позиций остаются на штатном `Brush`.
4. **`-webkit-line-clamp` → `TextOverflow.Ellipsis`** (коммит `ad0c0f4`). Текст с клампом (трёпка `display: -webkit-box` + `box-orient` + `line-clamp`) эмиттируется с `maxLines` и `TextOverflow.Ellipsis`, как в браузере. Голый `overflow: hidden` остаётся `TextOverflow.Clip` без многоточия, явный `text-overflow: ellipsis` не меняется.

**KILN-17-FIX (доделки, 2026-12-23).** (1) Общий `LruCache` на 32 записи для полосок в `KilnAxialGradient.kt`, ключ — `AxialStripKey(stops, horizontal, reverse, longEdge)`: эмиттер передаёт `listOf(...)` на каждый элемент, поэтому пересборка раньше сбрасывала `drawWithCache`-кэш и перерисовывала одинаковые градиенты; общий LRU держит битмап и его GPU-загрузку между пересборками и элементами. `Bitmap.Config.HARDWARE` не используется: полоска рисуется `LinearGradient`-шейдером на программном `Canvas`, который hardware-битмапы не поддерживают; ARGB_8888-полоски крошечные (1×H ≈ несколько КБ), ограничены 32 записями. (2) Попиксельный паритет с штатным `Brush` подтверждён без физического ТВ: Robolectric NATIVE на голом `Canvas` (без `ComposeView` — он заводит кадр в процессный `AndroidUiDispatcher` и ломает следующий тест), 24 комбинаций, максимум канала Δ=0 ≤ 2/255. (3) Исправлен парсер `0deg` в `styles.ts` (`Number.parseFloat(...) || 180` → `Number.isFinite(parsed) ? parsed : 180`): `0deg` остаётся 0, неразобранное значение по-прежнему падает в 180; фикс покрывает `background-image`, `mask-image` и слои через `kilnBackgroundLayers` (общий парсер + вектор угла в `KilnBackground.brush()`), цель `web` выводит CSS как есть.

## 11. KILN-22: не рисовать закрытое, впекать затемнения в картинку (2026-12-23)

Только цель Compose, TSX/CSS экрана не меняются. Эмиттер: [paint-cover.ts](../../targets/compose/emit/paint-cover.ts) (чистый разбор), рантайм: [KilnPaintCover.kt](../../targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnPaintCover.kt).

**Что распознаётся** (среди детей одного элемента): «картинка» — один `absolute`-`Box` только с покрывающими картинками его размера, или идущие подряд покрывающие картинки одного прямоугольника (`Image`, `<Show>` одного `Image`, непрозрачный сплошной `Box`); «затемнения» — сразу следующие за ней `Box`, лежащие внутри неё.

**Условия при сборке.** У всех участников: `position: absolute`, числовые `left`/`top`/`width`/`height`; нет скруглений, `transform`, фильтра, маски, `clip-path`, тени, рамки, отступов, `z-index`, min/max; стили зависят только от `@media` (не от сигнала, класса по условию или состояния); у контейнера нет скруглений. Картинка — `object-fit: cover`, из переходов допустим только `opacity`. Затемнение — `Box` без детей, без атрибутов кроме `class`/`id`, не в `Show`, без переходов и анимаций, `opacity: 1`, только цвет и/или один осевой градиент. Первый неподходящий сосед обрывает цепочку. `mix-blend-mode` в диалекте нет. Значения по `@media` выбираются при выполнении.

**Условия при выполнении** (читаются в фазе рисования). Картинка закрывает нижние, когда загружена, без альфы, её проявление (150 мс после сети или диска) и `opacity` дошли до 1. Тогда не рисуются слои под ней и сплошной фон обёртки. Впечённые копии показываются, а затемнения не рисуются, только если есть закрывающая картинка с впечённой копией и всё над ней тоже впечено; иначе — исходные картинки и обычные затемнения. Это точно, потому что наложение «source-over» линейно по нижнему цвету. Если элементу дали не тот размер, что в CSS (узкое окно), впекания нет.

**Картинки.** Загрузка — Coil без кэша в памяти; впекание и `Bitmap.copy(HARDWARE)` — на `Dispatchers.Default`. Загрузку в GPU HWUI выполняет на своём `GrallocUploadThread`, ждёт вызывающий поток (AOSP `libs/hwui/HardwareBitmapUploader.cpp`, ветка `android14-release`), задач для RenderThread и главного потока нет. Кэш — LRU по «источник, размер, затемнения», 48 МиБ (четыре пары 1920×720).

**Маска ряда (`kilnMaskImage`) не менялась.** Слой ряда 960×192 dp — 1920×384 px (737 тыс. px). Полоса 100 dp, где маска не равна 1, — 200×384 (77 тыс.), то есть выиграть можно не больше одной композиции около 660 тыс. px на ряд ценой двойной записи содержимого. Проба «маска полосой» на ТВ разницы не дала ([замер](../evidence/tv-kiln-plasma-2026-12-23.md)), новой причины ждать другого нет.

## Открытые вопросы

Нет (все вопросы Q1–Q4 закрыты решениями владельца и координатора от 2026-12-22).
