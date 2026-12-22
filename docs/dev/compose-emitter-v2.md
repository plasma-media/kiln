# Статический эмиттер Compose v2 и единый импорт `@plasma-media/kiln`

> **Цель:** спроектировать статический эмиттер Compose на штатных примитивах Compose без `LayoutNode` и своего flex-солвера, а также перевод пользовательского кода на единый импорт `@plasma-media/kiln`.
> **Статус:** черновик
> **Обновлено:** 2026-12-22 · **Решения:** 2026-12-19, 2026-12-20, 2026-12-21, 2026-12-22
> **Связанные:** [решения](../decisions.md), [интерфейс](ui.md), [CSS](css.md), [раскладка](layout.md), [отрисовка](paint.md), [фокус](focus.md), [разбор KILN-09c](../reviews/KILN-09c.md)

## 1. Причина переработки и границы

В замере на ТВ ([KILN-09c](../reviews/KILN-09c.md)) сгенерированная Главная (`bench/ui-proto/kiln-home`) отставала от ручного Compose (`bench/ui-proto/reference-compose`) в 4–5 раз по прокрутке (gfxinfo p95 550 против 113 мс) и на +1,1 с по холодному READY. Причина архитектурная:

1. `packages/cli/src/ui-compose.ts` эмитировал интерпретатор дерева `LayoutNode`: каждая рекомпозиция заново строила списки `LayoutNode`, прогоняла строковый каскад (`KilnUiStyle.kt`), пересчитывала собственный flex (`FlexLayout.kt`, `KilnLayout.kt`) и пересоздавала `SubcomposeLayout`.
2. Все функции `Ui_*` возвращали `List<LayoutNode>`, из-за чего компилятор Compose не генерировал для них restart/skip-группы.

По решению владельца от 2026-12-22 («Compose без своей раскладки», [docs/decisions.md](../decisions.md)):
- В сгенерированном Compose и UI-рантайме **нет `LayoutNode`, нет своего `Layout {}` и нет собственного flex-солвера ни для каких случаев**.
- Каждый элемент TSX компилируется напрямую в штатные composable и модификаторы Compose (`Box`, `Row`, `Column`, `FlowRow`, `FlowColumn`, `LazyRow`, `LazyColumn`, `BasicText`, `BasicTextField`, `AsyncImage`/`Image`, `Arrangement`, `Alignment`, `weight`, `padding`, `offset`, `size*`, `wrapContent*`, `aspectRatio`, `graphicsLayer`, `drawWithCache`/`drawBehind`, `animate*AsState`).
- Допустимое расхождение с Chromium: прямоугольники элементов ±4 dp; текст использует тот же шрифт (Inter 4.1) и размер, перенос строк может отличаться на одно слово из-за шейпинга.
- CSS-свойство или комбинация, не укладывающаяся в ±4 dp на штатном Compose, удаляется из [каталога CSS](../../spec/css/catalog.json) / [диалекта](../../spec/css/dialect.json) и становится ошибкой компиляции с подсказкой.
- По второму решению 2026-12-22 («единый импорт»): весь пользовательский код экранов, маршрутов и логики импортирует API только из `@plasma-media/kiln`.

DOM/Solid-эмиттер функционально не меняется — обновляется только разрешение единого импорта `@plasma-media/kiln`.

## 2. Соответствие элементов TSX → штатный Compose

| Элемент / конструкция TSX | Штатный Compose v2 | Примечания |
| --- | --- | --- |
| `Box` (без детей / 1 ребёнок / все дети `absolute` / `display: block\|inline-block`) | `Box(modifier)` | Нулевой лишний контейнер |
| `Box` (`flex-direction: row`, `nowrap`, только in-flow дети) | `Row(modifier, horizontalArrangement, verticalAlignment)` | По умолчанию в CSS `flex-direction: row` |
| `Box` (`flex-direction: column`, `nowrap`, только in-flow дети) | `Column(modifier, verticalArrangement, horizontalAlignment)` | Прямое соответствие |
| `Box` (`flex-wrap: wrap`, `row` / `column`) | `FlowRow(modifier, horizontalArrangement, verticalArrangement)` / `FlowColumn(...)` | Штатный `androidx.compose.foundation.layout` |
| `Box` (смешанные in-flow + `position: absolute` дети) | Внешний `Box(outerModifier)` → внутренний `Row`/`Column`(`Modifier.matchParentSize().padding(...)`) для in-flow детей + `absolute`-дети напрямую в `Box` с `Modifier.align(...)` | Сохраняет CSS padding-box для `absolute` и content-box для in-flow (как `plasma-tv-home`) |
| `Box` с `display: none` | Не эмитировать (или `if (!isHidden) { ... }` при динамическом классе/media) | Регистрация эффектов/зон `FocusGroup` с `display: none` сохраняется без визуального узла |
| `Text` | `BasicText(text, modifier, style, softWrap, overflow, maxLines)` | Шрифт Inter 4.1 из `LocalKilnFontFamily`; `heading` добавляет `Modifier.semantics { heading() }` |
| `Image` | `KilnImageContent(src, alt, contentScale, modifier, onLoad, onError)` → `AsyncImage` / `LocalKilnImage` | `object-fit: cover` → `ContentScale.Crop`, `contain` → `ContentScale.Fit` |
| `Button` | `Box`/`Row`/`Column` (по его CSS) + `Modifier.kilnButton(...)` (`onFocusChanged`, `focusRequester`, `kilnFocusTarget` или `focusable`+`clickable`+`onKeyEvent`, `semantics { role = Role.Button }`) | Если `children` пустой и задан `title` — внутри `BasicText(title, ...)` |
| `Input` | `BasicTextField(value, onValueChange, modifier, enabled, singleLine = true, ...)` | `placeholder` внутри `decorationBox` |
| `Scroll` | `Row(Modifier.horizontalScroll(rememberScrollState()))` / `Column(Modifier.verticalScroll(rememberScrollState()))` | Без промежуточного `kilnUiMount` |
| `VirtualList` | `KilnVirtualList(...)` → напрямую `LazyRow` / `LazyColumn` с `contentPadding`, `Arrangement.spacedBy`, `itemsIndexed(key, contentType)` | Возвращает `Unit`; элементы рендерят composable напрямую, без `LayoutNode` и `kilnUiMount` |
| `Overlay` | `Box(Modifier.matchParentSize()...)` (+ `DisposableEffect` открытия `modal` scope в `KilnFocus` и блокирующий `clickable` при `modal = true`) | Внутри родительского `Box` |
| `FocusGroup` | `KilnFocusGroupHost(id, kind, targets, edges, initialFocus, listId, outerListId, outerKey)` + контейнер (`Box`/`Row`/`Column`, если не `display: none`) с `Modifier.kilnFocusGroup()` | Для `display: none` (как зоны рядов в `Home.tsx`) регистрирует группу без layout-узла |
| `Show` | `KilnScope { if (kilnUiTruthy(cond)) { ... } else { ... } }` (при `keyed`: `key(kilnUiIdentity(cond))`; при `:leaving`: `KilnShowPresence(...)`) | `KilnScope` изолирует чтение сигнала от родительского компонента |
| `Switch` / `Match` | `KilnScope { when { ... } }` с `key(index)` | То же изолированное чтение |
| `For` | `KilnFor(items, selector, fallback) { item, index -> ... }` (возвращает `Unit`) | Проверяет дубли ключей `K201`, использует `key(k)` |
| `Loading` / `Errored` | `KilnLoading(...)` / `KilnErrored(...)` (возвращают `Unit`) | Семантика `keepPrevious`, перехват ошибок и `resetEpoch` сохраняются |
| Компонент TSX `Foo(props)` | `@Composable internal fun Ui_Foo(prop1: T1, ...)` (и `@Composable fun Screen_Foo(...)` для экспортируемых) | Возвращает `Unit` → restartable + skippable! |

## 3. Соответствие CSS → штатный Compose и расхождения на эталонах Chromium

Ниже приведено сопоставление всех групп CSS-свойств из [spec/css/catalog.json](../../spec/css/catalog.json) со штатным Compose и **аналитический расчёт расхождения** против 94 кейсов [fixtures.json](../../packages/test-harness/fixtures.json) / [chromium.golden.json](../../packages/test-harness/chromium.golden.json). Точные измерения на Robolectric будут выполнены и задокументированы на шагах 2–3.

### 3.1 Раскладка, размеры и позиционирование

| CSS-фича / свойство | Штатное выражение Compose | Расхождение на эталонах Chromium (расчёт до прогона шага 2–3) | Вердикт |
| --- | --- | --- | --- |
| `display: flex \| inline-flex \| block \| inline-block \| none` | `Row`/`Column`/`Box` или пропуск ветки (`none`) | `display-variants`: 0 dp | **Оставить** |
| `flex-direction: row \| column` | `Row` / `Column` (`FlowRow` / `FlowColumn` при `wrap`) | `plasma-tv-home`, `phone-360`: 0 dp | **Оставить** |
| `gap`, `row-gap`, `column-gap` | `Arrangement.spacedBy(gap.dp)` (в `Row`/`Column`/`FlowRow`/`FlowColumn`/`Lazy*`) | `plasma-tv-home`, `column-wrap-gap`: 0 dp | **Оставить** (кроме комбинации со `space-*`, см. §4) |
| `flex: none` / `flex-shrink: 0` | Естественный/явный размер (`width`/`height` или `requiredWidth`/`requiredHeight` при переполнении) | `plasma-tv-home`, `plasma-tv-poster-expanded`, `overflow-clip`: 0 dp | **Оставить** |
| `flex: <N>` (`N >= 1`, эквивалент `N 1 0%`) | `Modifier.weight(N.toFloat(), fill = true)` | Деление свободного места при `basis = 0`: 0 dp | **Оставить** |
| `flex-grow > 0` с явным `width`/`height`/`flex-basis != 0` | `Modifier.weight` игнорирует базу | `grow-weighted`: a=80 vs 93,33, b=160 vs 146,67 (**Δ = 13,33 dp**) | **Убрать комбинацию** (§4.2) |
| `0 < flex-grow < 1` | `Modifier.weight` всегда делит 100% остатка | `grow-factors-under-one`: 120 vs 80 (**Δ = 40 dp**) | **Убрать** (§4.2) |
| `flex-grow > 0` + `max-width`/`max-height` по главной оси | `weight` не перераспределяет отсечённый излишек соседям | `grow-refreeze-at-max`: b=80 vs 90, c=80 vs 90 (**Δ = 10 dp**) | **Убрать комбинацию** (§4.2) |
| `flex-shrink` (пропорциональное сжатие > 0, auto-min) | В `Row`/`Column` первый ребёнок забирает всё, последующие обрезаются | `shrink-scaled-by-base` (**Δ = 40 dp**), `shrink-factors-under-one` (**Δ = 50 dp**), `shrink-refreeze-at-min` (**Δ = 30 dp**), `automatic-min-hidden` (**Δ = 60 dp**) | **Убрать** (§4.1) |
| `flex-basis` (самостоятельное свойство) | Нет прямого аналога в `Row`/`Column`; конфликтует с `width`/`height` и indefinite-осью | `basis-overrides-width`, `zero-percent-indefinite`, `indefinite-basis-falls-back-to-content` | **Убрать** (§4.2) |
| `flex-wrap: wrap` (при `height: auto` / `align-content: start\|center\|end`) | `FlowRow` / `FlowColumn` | `phone-360` (0 dp), `phone-411` (≤ 0,5 dp), `column-wrap-gap` (0 dp), `wrap-column-intrinsic-width` (0 dp), `wrap-single-line-align-content` (0 dp) | **Оставить** |
| `align-content: stretch \| space-between \| space-around \| space-evenly` | `FlowRow`/`FlowColumn` не растягивают линии и не суммируют `gap` с `space-around` | `row-wrap-stretch`: y=36 vs 58 (**Δ = 22 dp**); `row-wrap-space-around` с большим `gap` > 4 dp | **Убрать** (§4.3) |
| `justify-content: start \| end \| center \| space-between \| space-around \| space-evenly` (при `gap == 0` для `space-*`) | `Arrangement.Start/End/Center/SpaceBetween/SpaceAround/SpaceEvenly` (+ `Arrangement.spacedBy(gap.dp, align)` для `start`/`end`/`center`) | `justify-center-overflow` с `requiredWidth`: 0 dp; `rtl-axes`: 0 dp; `plasma-tv-home`: 0 dp | **Оставить** |
| `justify-content: space-*` + ненулевой `gap` | `Arrangement.SpaceEvenly` не прибавляет `gap` отдельно | `justify-space-evenly`: a.x=22,5 vs 18 (**Δ = 4,5 dp**) | **Убрать комбинацию** (§4.4) |
| `align-items` / `align-self`: `start \| end \| center \| stretch` | `Alignment.Top/Bottom/CenterVertically` (`Start/End/CenterHorizontally`), `Modifier.align(...)`; для `stretch` — `Modifier.fillMaxHeight()` / `fillMaxWidth()` на детях без явного поперечного размера | `cross-align-self-and-stretch`: 0 dp; `plasma-tv-home`: 0 dp | **Оставить** |
| `align-items` / `align-self: baseline` | `Modifier.alignByBaseline()` в `Row` | Для `<Text>`: ≤ 2 dp; для пустых `Box` и вложенных контейнеров (`baseline`, `nested-baseline`): **Δ = 20–34 dp** | **Сузить до `<Text>` в `Row`** (§4.9) |
| `width`, `height` (`px`, чистый `%`), `min-*`, `max-*` (`px`) | `Modifier.width/height/size`, `fillMaxWidth(f)/fillMaxHeight(f)`, `widthIn/heightIn/sizeIn` (компилятор схлопывает `max < min` в `min`) | `conflicting-min-and-max`: 0 dp; `border-padding-floor`: 0 dp; `column-percent-after-stretch`: 0 dp; `indefinite-percent-cross` (компилятор опускает `%` при `height: auto` родителя): 0 dp | **Оставить** |
| `calc(A% ± Bpx)` на `width`/`height`, `%` на `min-*/max-*`/`inset` | Штатный `BoxWithConstraints` на родительском контейнере → `width(maxWidth * f ± b.dp)` | `phone-360`: 0 dp, `phone-411`: ≤ 0,5 dp, `percent-calc`: 0 dp, `absolute-inset-stretches`: ≤ 0,5 dp | **Вариант A: оставить через `BoxWithConstraints`; Вариант B: убрать** (см. Q1) |
| `aspect-ratio` (одна ось явная или обе явные) | `Modifier.aspectRatio(ratio, matchHeightConstraintsFirst = heightExplicit && !widthExplicit)`; при обеих явных осях опускается | `aspect-width-and-height`: 0 dp; `aspect-both-explicit`: 0 dp; `phone-360`/`phone-411`: ≤ 0,5 dp | **Оставить** (кроме `absolute` с 4 inset, §4.10) |
| `margin` ≥ 0 (`px`), `margin-block`, `margin: auto` (in-flow и непереполняющий `absolute`) | Внешний `Modifier.absolutePadding(...)` до `size`/`background`; `auto` на главной оси → `Spacer(Modifier.weight(1f))`, на поперечной → `Modifier.align(...)` | `main-auto-margins`: 0 dp; `cross-auto-margins`: 0 dp; `root-auto-inline-margins`: 0 dp; `absolute-auto-margins`: 0 dp | **Оставить** |
| `margin` < 0; `margin: auto` на переполняющем `absolute` | `Modifier.padding` не принимает `< 0`; `Alignment.Center` центрирует обе оси | `absolute-negative-auto-margins`: x=-50 vs 0 (**Δ = 50 dp**) | **Убрать** (§4.5) |
| `padding` (`px`) | Внутренний `Modifier.absolutePadding(...)` после `background`/`border` (+ ширина рамки `border-box`) | `plasma-tv-home`, `Catalog`, `Home`: 0 dp | **Оставить** |
| `padding` в `%` | `Modifier.padding` принимает только `Dp`; в CSS `padding-top: %` считается от **ширины** | `percentage-padding-uses-width`: **Δ = 24 dp** без `BoxWithConstraints` | **Убрать `%` у `padding`** (§4.5) |
| `box-sizing: border-box` / `content-box` | В Compose `size`+`padding`+`border` естественно ведут себя как `border-box` | `content-and-border-box` при `content-box` требует пересчёта на каждой динамической оси | **Убрать `content-box`** (оставить только `border-box`, §4.6) |
| `position: relative` + `top`/`right`/`bottom`/`left` (`px`) | `Modifier.absoluteOffset(x, y)` | `relative-offset`: 0 dp | **Оставить** |
| `position: absolute` внутри прямого `relative`/`absolute` родителя | Дочерний элемент `Box`: `Modifier.matchParentSize().absolutePadding(...)` (2 противоположных inset) или `Modifier.align(corner).absoluteOffset(...)` (якорь) или `fillMaxWidth/Height` (1 ось растянута) | `absolute-end-and-explicit-size`: 0 dp; `absolute-static-position`: 0 dp; `absolute-intrinsic-inset`: 0 dp; `absolute-clipped-by-containing-box`: 0 dp; `Home.module.css` (все 18 absolute-слоёв): 0 dp | **Оставить** |
| `position: absolute`, пропускающий промежуточного `position: static` родителя / его `overflow: hidden` | В штатном Compose ребёнок всегда принадлежит прямому родителю | `absolute-skips-static-ancestor`: **Δ = 98 dp**; `absolute-escapes-intervening-clip`: клип не пропускается | **Запретить** (§4.7) |
| `z-index >= 0` / `auto` | `Modifier.zIndex(z.toFloat())` | `positioned-stacking`: 0 dp, hit совпадает; `nested-stacking-context`: hit совпадает | **Оставить** |
| `z-index < 0` | `Modifier.zIndex(-1f)` не уходит под фон собственного родителя | `negative-stack-behind-root`: hit `under` вместо `root` | **Убрать** (§4.8) |
| `overflow: hidden \| visible` | `Modifier.clip(shape)` / `Modifier.clipToBounds()` | `overflow-clip`, `absolute-clipped-by-containing-box`, `paint-poster-rounded-clip`: 0 dp | **Оставить** |
| `direction: ltr \| rtl` | `CompositionLocalProvider(LocalLayoutDirection provides ...)` | `rtl-axes`: 0 dp | **Оставить** |

### 3.2 Текст, отрисовка, эффекты и движение

| CSS-фича / свойство | Штатное выражение Compose | Расхождение на эталонах Chromium (расчёт до прогона шага 2–3) | Вердикт |
| --- | --- | --- | --- |
| `font-family`, `font-size`, `font-weight`, `font-style`, `font-variant-numeric`, `line-height`, `letter-spacing`, `color`, `text-align`, `text-decoration`, `text-transform`, `white-space`, `text-overflow`, `-webkit-line-clamp` (`maxLines`), `word-break`, `overflow-wrap` | Штатный `BasicText` с Inter 4.1 (`LocalKilnFontFamily`), `TextStyle(platformStyle = PlatformTextStyle(includeFontPadding = false), lineHeightStyle = LineHeightStyle(Center, None))`, `maxLines`, `softWrap`, `TextOverflow.Ellipsis/Clip/Visible`, `LineBreak.WordBreak.Phrase` (`keep-all`). Наследование типографики/цвета — через `LocalKilnTextStyle` только на контейнерах, явно задающих наследуемое свойство | Кейсы 60–71 (`text-hero-title` .. `text-whitespace-collapse`): высоты в пределах ≤ 1–2 dp (порог ±4 dp), перенос в пределах допуска 1 слова; `word-break: break-all` не рвёт короткие слова принудительно (см. §4.11) | **Оставить** (сузить `word-break: break-all` или принять допуск) |
| `background-color` | Статический: `Modifier.background(Color(...), shape)`. Анимированный: `Modifier.drawBehind { drawRoundRect(colorState.value, ...) }` | `paint-poster-surface`: Δ ≤ 1/255 | **Оставить** |
| `background-image` (`linear-gradient`, `radial-gradient`), `background-position/size/repeat` | Одиночный осевой `linear-gradient` (0/90/180/270°, `%`-стопы) → константный `Modifier.background(Brush.horizontalGradient/verticalGradient(...), shape)`. Сложные/многослойные/радиальные/тайловые → `Modifier.drawWithCache` с `KilnBackground.brush` | Кейсы 78–82 (`paint-hero-scrim` .. `paint-hero-gradient-no-repeat`): Δ ≤ 3/255 | **Оставить** |
| `border`, `border-*`, `border-radius` | Равномерная `solid` рамка → `Modifier.border(w.dp, color, shape)` (только при `w > 0 && alpha > 0`). Однородный `50%` → `CircleShape`, прочие радиусы → `RoundedCornerShape(...)`. Раздельные стороны / `dashed` → `Modifier.drawWithCache` (`Modifier.kilnBorder`) | Кейсы 73–77 (`paint-poster-radius` .. `paint-rail-dashed-border`): Δ ≤ 3/255 | **Оставить** |
| `box-shadow` (внешний и `inset`) | `Modifier.drawWithCache` (`Modifier.kilnBoxShadow`, переиспользующий `KilnShadowCache` с `remember` и `DisposableEffect` очистки) | Кейсы 90, 91, 94 (`paint-poster-inset-rim`, `paint-poster-shadow`, `paint-poster-shadow-soft`): Δ ≤ 3/255 | **Оставить** |
| `opacity`, `transform`, `transform-origin` | `Modifier.graphicsLayer { alpha = ...; scaleX = ...; scaleY = ...; translationX = ...; translationY = ...; rotationZ = ...; transformOrigin = ... }` (для анимируемых — чтение `State.value` внутри лямбды `graphicsLayer {}`) | Кейсы 83, 87–89, 93: Δ ≤ 3/255 | **Оставить** |
| `mask-image: linear-gradient(...)` | `Modifier.graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen).drawWithCache { ... drawRect(brush, blendMode = BlendMode.DstIn) }` | `MaskImageTest`: точное совпадение | **Оставить** |
| `filter` (`brightness`, `saturate`), `clip-path: polygon(...)` | `Modifier.drawWithCache` (`ColorMatrixColorFilter`) / `Modifier.clip(GenericShape { ... })` | Кейсы 84–86 (`paint-hero-brightness`, `saturate`, `polygon`): Δ ≤ 3/255 | **Оставить** |
| `object-fit: cover \| contain` | `ContentScale.Crop` / `ContentScale.Fit` в `AsyncImage` / `Image` | 0 dp | **Оставить** |
| `pointer-events: none`, `visibility: hidden`, `outline: none\|0` | Не вешать pointer/focus модификаторы (`pointer-events: none`); `graphicsLayer { alpha = 0f }` без интерактивности (`visibility: hidden`); `outline` — без рисования | 0 dp | **Оставить** |
| `transition`, `@starting-style`, `@keyframes`, `:leaving` | `animateFloatAsState` / `animateColorAsState` / `animateDpAsState` с `tween(dur, delay, CubicBezierEasing(...))`, `rememberInfiniteTransition()` / `Animatable` для `@keyframes`, `LaunchedEffect(Unit)` для `@starting-style`, `KilnShowPresence` для `:leaving`. При `LocalKilnReducedMotion.current` длительность/задержка = 0, бесконечные анимации отключаются | `MotionParityTest`, `RoborazziVisualGoldenTest`, `Kiln08bParityTest` | **Оставить** |

## 4. Предлагаемые удаления и сужения каталога CSS

Ниже перечислены свойства и комбинации, которые **нельзя** уложить в порог ±4 dp штатным Compose без собственного flex-солвера. Для каждого указана причина, частота в макетах Plasma ([инвентарь](../research/css-catalog-2026-12.md)) и диагностика компилятора с подсказкой:

1. **Пропорциональный `flex-shrink` (`flex-shrink` со значением > 0 как самостоятельное свойство)**
   - **Причина:** `Row`/`Column` не сжимают переполняющих соседей пропорционально их базе (`shrink-scaled-by-base` Δ = 40 dp, `shrink-factors-under-one` Δ = 50 dp, `shrink-refreeze-at-min` Δ = 30 dp, `automatic-min-hidden` Δ = 60 dp).
   - **В макетах Plasma:** 0 явных `flex-shrink`; используется `flex: none` (3 775) и `flex: 1` (1 035).
   - **Правило каталога:** `flex-shrink` допускает только `0` (для фиксации размера, эквивалент `flex: none`); `flex` допускает `none` и `<number >= 1>` (раскрывается в `weight(N)`). Ошибка `KCSS0002`: «Пропорциональное сжатие `flex-shrink` не поддерживается в Compose; используйте `flex: 1` для гибкого элемента или `flex: none` для фиксированного».
2. **Самостоятельный `flex-basis` и несовместимые комбинации `flex-grow`**
   - **Причина:** `Modifier.weight(w)` игнорирует ненулевую базу (`grow-weighted` Δ = 13,33 dp), всегда делит 100% остатка (`grow-factors-under-one` Δ = 40 dp) и не перераспределяет отсечённый `max-*` (`grow-refreeze-at-max` Δ = 10 dp); `flex-basis: 0%` на indefinite-оси расходится с `weight`.
   - **В макетах Plasma:** 0 вхождений `flex-basis` и `flex-grow`.
   - **Правило каталога:** убрать `flex-basis` из `catalog.json`; в `flex-grow` запретить значения `0 < x < 1`, а также комбинацию `flex-grow > 0` с явным `width`/`height` или `max-width`/`max-height` по главной оси. Ошибка `KCSS0001`/`KCSS0002` с подсказкой: «Используйте `flex: 1` (или `flex: <N>`, N ≥ 1) без явного `width`/`max-width` по главной оси».
3. **`align-content: stretch | space-between | space-around | space-evenly` (и `flex-wrap: wrap` с фиксированным поперечным размером без `align-content: start|center|end`)**
   - **Причина:** `FlowRow`/`FlowColumn` не растягивают обёрнутые строки до высоты контейнера (`row-wrap-stretch` Δ = 22 dp) и не складывают `row-gap` поверх `space-around`/`space-evenly`.
   - **В макетах Plasma:** 1 вхождение `align-content`.
   - **Правило каталога:** оставить `align-content: start | center | end` (либо убрать `align-content` целиком, см. Q2); если на контейнере задано `flex-wrap: wrap` и фиксированный поперечный размер (`height` для `row`, `width` для `column`) без `align-content: start|center|end` — ошибка `KCSS0002` с подсказкой: «Уберите фиксированный размер по поперечной оси или задайте `align-content: start`».
4. **`justify-content: space-between | space-around | space-evenly` вместе с ненулевым `gap` по главной оси**
   - **Причина:** в Compose `Arrangement` либо `spacedBy(gap)`, либо `SpaceBetween`/`SpaceAround`/`SpaceEvenly`, но не их сумма (`justify-space-evenly` Δ = 4,5 dp при `gap: 9px`).
   - **В макетах Plasma:** не встречается.
   - **Правило каталога:** ошибка `KCSS0002` на правиле с обеими декларациями: «`justify-content: space-*` нельзя совмещать с ненулевым `gap` по главной оси; уберите `gap`».
5. **`padding` в `%` и отрицательный `margin` (и `margin: auto` на переполняющем `absolute`)**
   - **Причина:** `Modifier.padding` принимает только неотрицательные `Dp`, а CSS `padding-top: %` считается от ширины (`percentage-padding-uses-width` Δ = 24 dp); отрицательный `margin` бросает `IllegalArgumentException` в Compose; `absolute-negative-auto-margins` даёт Δ = 50 dp.
   - **В макетах Plasma:** `padding` всегда в `px` (0 `%`); отрицательный `margin` — редкие декоративные правки (131 `margin-block`, заменяемые `offset`/`transform` или `padding`).
   - **Правило каталога:** убрать `%` из `units` для `padding*` (`KCSS0003`: «Для `padding` допустимы только `px`»); ограничить `margin*` неотрицательными длинами и `auto` (`KCSS0002`: «Отрицательный `margin` не поддерживается; используйте `position: relative` с `top`/`left` или `transform: translate(...)`»).
6. **`box-sizing: content-box`**
   - **Причина:** Compose работает в модели `border-box`; `content-box` в паре с `%`/динамическим размером требует отдельного пересчёта.
   - **В макетах Plasma:** все 731 декларации задают `border-box`.
   - **Правило каталога:** оставить только `border-box`, отклонять `content-box` (`KCSS0002`: «Поддерживается только `box-sizing: border-box`; включите `padding` и `border` в `width`/`height`»).
7. **`position: absolute` без непосредственного позиционированного родителя (`position: relative | absolute`)**
   - **Причина:** штатный Compose всегда размещает и обрезает элемент внутри его прямого родителя (`absolute-skips-static-ancestor` Δ = 98 dp, `absolute-escapes-intervening-clip` несовместим).
   - **В макетах Plasma и `Home.tsx`/`Catalog.tsx`:** все `absolute`-элементы уже лежат прямо внутри `relative`-контейнера.
   - **Правило фронтенда/компилятора:** ошибка `KCSS0002` при наличии `position: absolute` у ребёнка, чей прямой родитель не имеет `position: relative | absolute` (и не является `Overlay`/корнем экрана), с подсказкой: «Задайте `position: relative` родительскому элементу или переместите `position: absolute` в позиционированный контейнер».
8. **Отрицательный `z-index` (`z-index < 0`)**
   - **Причина:** `Modifier.zIndex(-1f)` рисует ребёнка поверх фона родителя (`negative-stack-behind-root`).
   - **В макетах Plasma:** не требуется (фоны идут первыми соседями).
   - **Правило каталога:** разрешить `auto` и целые `>= 0`; отрицательные отклонять `KCSS0002` с подсказкой: «Отрицательный `z-index` не поддерживается; разместите фоновый слой первым дочерним элементом».
9. **`align-items: baseline` / `align-self: baseline` вне `Row` с `<Text>`**
   - **Причина:** у пустых `Box` и контейнеров в Compose нет синтетического `FirstBaseline` (`baseline` Δ = 20 dp, `nested-baseline` Δ = 34 dp).
   - **В макетах Plasma:** 0 вхождений `baseline` в `Home.module.css`/`Catalog.module.css`.
   - **Правило:** разрешить `baseline` только в `Row` на `<Text>`-детях (либо убрать `baseline` целиком — см. Q2).
10. **`position: absolute` с четырьмя inset и `aspect-ratio` (`absolute-insets-with-ratio`) и `absolute-dual-inset-alignment`**
    - **Причина:** специфический конфликт переопределённых сторон с `align-self` и `aspect-ratio` в CSS.
    - **Правило:** запретить `aspect-ratio` вместе с одновременным заданием обеих противоположных сторон (`left`+`right` и `top`+`bottom`) — подсказка: задайте одну ось и `aspect-ratio`.
11. **`word-break: break-all` (опционально)**
    - **Причина:** `BasicText` (Android `StaticLayout`) не рвёт короткие латинские/кириллические слова посредине, если слово помещается на следующей строке; переносит длинные слова автоматически.
    - **Правило:** либо принять в рамках допуска «перенос может отличаться на 1 слово», либо убрать `break-all` из каталога (оставить `normal`, `keep-all`, `overflow-wrap: anywhere`).

*(Кандидат на обсуждение в Q1: `calc(A% ± Bpx)` на `width`/`height` и `%` на `min-*`/`max-*`/`inset` — оставить через штатный `BoxWithConstraints` только на контейнерах с такими детьми [0 dp на `phone-360`/`phone-411`, 0 `BoxWithConstraints` на TV `Home`], либо убрать из каталога.)*

## 5. Стратегия стилей, вариантов, `@media`, токенов и анимаций

Вся работа каскада переносится из рантайма в `packages/cli/src/ui-compose.ts`:

1. **Анализ элемента в компиляторе.** Для каждого JSX-элемента компилятор знает:
   - статические классы (`styles.card`);
   - условные классы (`{ [styles.railExpanded]: railOpen() }`);
   - какие псевдосостояния (`:focus-visible`, `:focus`, `:hover`, `:active`, `:disabled`, `:leaving`) реально объявлены в CSS IR для этого набора классов;
   - какие `@media`-условия (`min-width`, `max-width`, `min-height`, `max-height`, `prefers-reduced-motion`) и `@starting-style` / `@keyframes` / `transition` реально применимы к этому элементу.
2. **Нулевая стоимость статических элементов (~85% узлов экрана).** Если у элемента нет условных классов, псевдосостояний, `@media` и анимаций, компилятор вычисляет каскад один раз при сборке и генерирует константу верхнего уровня:
   ```kotlin
   private val __kilnStyle_captionScrim_Mod: Modifier = Modifier
       .height(124.dp)
       .background(Brush.verticalGradient(0f to Color.Transparent, 1f to Color(0xE60A0A0F)))
   ```
   При рекомпозиции нет ни `MutableInteractionSource`, ни `resolveUiStyles`, ни парсинга строк, ни аллокаций `Map`/`List`.
3. **Предвычисленные варианты динамических состояний.**
   - Для элемента с `:focus-visible` (например `.card`) компилятор генерирует ровно два набора статических значений (`base` и `focusVisible`) и булеву подписку `isFocused` + `focusVisible` (причём `focusHost.controller.focusVisible` читается только при `isFocused == true`, чтобы соседи не инвалидировались).
   - Для элемента с условными классами (`[s.a, { [s.b]: cond }]`) компилятор предвычисляет варианты (для 1–2 булевых флагов — 2–4 константы; при ≥ 3 независимых условных классах — поэтапная композиция модификаторов по флагам без комбинаторного взрыва).
   - Для `@media` (только на элементах, где есть `@media`-правила) компилятор эмитирует проверку `LocalConfiguration.current.screenWidthDp >= 600` / `LocalKilnReducedMotion.current` и выбирает готовый вариант константы.
4. **Анимации без рекомпозиций.**
   - `transition: transform` / `opacity` / `background-color` → `animateFloatAsState` / `animateColorAsState` с `tween(durationMs, delayMs, CubicBezierEasing(...))`; чтение `.value` происходит **внутри** `Modifier.graphicsLayer { ... }` или `Modifier.drawBehind { ... }`, т. е. на фазе отрисовки без рекомпозиции.
   - `transition: width` / `height` (как `.rail` 80 → 260 dp или `.poster` 112 → 299 dp) → `animateDpAsState(...)` + `Modifier.width(w.value)` (аналогично ручному `HomeScreen.kt`).
   - `@keyframes` (например `shimmer` на `background-color`, `pulse` на `opacity`) → `rememberInfiniteTransition()` (или `Animatable` для конечных) с чтением в `drawBehind {}` / `graphicsLayer {}`.
   - `@starting-style` (например `.heroImage` `opacity: 0 → 1` с `delay = 250ms`) → `var entered by remember { mutableStateOf(false) }; LaunchedEffect(Unit) { entered = true }` + `animateFloatAsState` + `graphicsLayer { alpha = ... }`.
   - `:leaving` → `KilnShowPresence(visible, exitDurationMs)` ставит `LocalKilnLeaving provides true` на время выхода, отключая фокус/ввод и переключая целевые значения анимации на вариант `:leaving`.
   - `prefers-reduced-motion: reduce` (через `LocalKilnReducedMotion`, по умолчанию `!ValueAnimator.areAnimatorsEnabled()`) обнуляет длительности и задержки, отключает бесконечные `@keyframes` и сразу завершает `:leaving`.
5. **CSS-переменные / токены.** В v1 (одна активная тема, [css.md](css.md)) `css-compiler` уже разрешает `var(--token)` в конкретные значения, и эмиттер кладёт их как Kotlin-константы (`Color(0xFF0A0A0F)`, `150.dp`, `200`). Для будущей смены темы (светлая/тёмная) структура совместима с выносом токенов в `CompositionLocal` (`LocalKilnTheme`) без изменения модели стилей.

## 6. Реактивность, стабильность и skip

1. **Restartable + Skippable на каждом компоненте.** Все `Screen_*` и `Ui_*` возвращают `Unit`.
2. **Прямые стабильные параметры.** Пользовательский компонент получает прямые значения (`baseUrl: String`, `item: FixtureItem`, `rowIndex: Double`, `onFocusCard: (String) -> Unit`) вместо обёрток `() -> T`.
   - Если проп читается внутри `createMemo` или `createEffect` в теле компонента, компилятор создаёт `val __prop_x = rememberUpdatedState(x)` и читает `__prop_x.value` внутри `createMemo`/`createEffect` — так смена пропа автоматически инвалидирует `derivedStateOf` и `EffectNode` (сохраняя контракт `r4_effectRerunsOnPropChangeAtRecomposition`).
   - В `Home.tsx` все 5 параметров `Ui_PosterCard` (`String`, `FixtureItem`, `Double`, `(String) -> Unit`, `(String) -> Unit`) и `Screen_Home(baseUrl: String?)` являются **стабильными** по отчёту компилятора Compose (StrongSkipping дополнительно мемоизирует лямбды, захватывающие стабильные сеттеры сигналов).
3. **Изоляция чтений сигналов (`KilnScope`).** В `Home.tsx` сигналы `focusedId()`, `focusedItem()`, `prevBackdrop()`, `heroLoaded()`, `railOpen()` читаются внутри веток `<Show>` и условного класса `rail`. Оборачивая `<Show>`, `<Switch>`, `<For>` и динамически-классифицированный узел в не-`inline` `@Composable private fun KilnScope(content: @Composable () -> Unit) = content()`, мы гарантируем, что при смене фокуса с `r0i0` на `r0i1`:
   - `Ui_Home` **не перекомпоновывается**;
   - `VirtualList("home-rows")` и `FocusGroup("rail")` **не перекомпоновываются**;
   - перекомпоновываются только: `Ui_PosterCard("r0i0")` (снятие фокуса), `Ui_PosterCard("r0i1")` (получение фокуса) и два `KilnScope` блока Hero (`hero-backdrop` + `hero-text`) — строго **≤ 2 карточки + hero**.
4. **Контракт `flush` (решение 2026-12-22, вариант A).** `KilnUiReactive.kt` сохраняется без изменения поведения: `kilnUi_createSignal` ставит записи в очередь `UiWrites` и применяет их в `Snapshot.withMutableSnapshot` синхронно на `kilnUi_flush()` вместе с зависимыми `createEffect` (`compute`/`apply` и LIFO `onCleanup`); монтирование веток `Show`/`Switch`/`For` происходит на ближайшем commit композиции.

## 7. Единый импорт `@plasma-media/kiln`

1. **Публичный пакет и типы.** `packages/cli/package.json` уже имеет имя `"@plasma-media/kiln"`. Добавляем в него единый набор деклараций (`packages/cli/types/index.d.ts`, `prelude.d.ts`, `css.d.ts`):
   - `"."`: `{ "types": "./types/index.d.ts", "default": "./src/index.ts" }` — полный пользовательский API: примитивы (`Box`, `Text`, `Image`, `Button`, `Input`, `Scroll`, `VirtualList`, `Overlay`, `FocusGroup`), управление (`Show`, `Switch`, `Match`, `For`, `Loading`, `Errored`), реактивность (`createSignal`, `createMemo`, `createEffect`, `onCleanup`, `flush`, `untrack`, `omit`, `merge`), хуки (`useQuery`, `useInfiniteQuery`, `useTranslation`, `useNavigate`, `useGoBack`, `useBackHandler`, `useRouteParams`, `useRouteContext`, `logFrame`), маршруты (`createFileRoute`), логика (`Int`, `int*`, `now`, `monotonicNow`, `delay`, `withAbort`, `withScopeAbort`, `errorMessage`, `jsonDecode`, `jsonEncode`, `invoke`, `fetch`, `QueryClient`, `queryOptions`, `infiniteQueryOptions`, `mutationOptions`), глобальные типы `JSX` и `*.module.css`.
   - `"./prelude"`: `{ "types": "./types/prelude.d.ts" }` — опциональный prelude.
   - `"./cli"`: `"./src/index.ts"` — внутренний экспорт для `packages/vite-plugin` (`import type { Manifest } from "@plasma-media/kiln/cli"`), чтобы пользовательский импорт `@plasma-media/kiln` не смешивался с внутренностями CLI.
2. **Диагностика старых импортов.** В [spec/diagnostics.json](../../spec/diagnostics.json) добавляется ошибка `KFR0006` (уровень `error`):
   - При импорте из `@plasma-media/kiln-primitives`, `@kiln/logic`, `@plasma-media/kiln-runtime-web` или `@plasma-media/kiln-runtime-web/logic` в пользовательском коде (`frontend` и `logic/analyzer.ts`) выдаётся `KFR0006` с подсказкой: `Import from "@plasma-media/kiln" instead of "<old>"`.
3. **Миграция кода и документации.**
   - Обновить `fixtures/basic`, `fixtures/basic/scenario`, `fixtures/contracts`, `bench/ui-proto/kiln-home` (удалить локальные `logic.d.ts`, заменить зависимости и `tsconfig.json` на `@plasma-media/kiln`).
   - Обновить `packages/cli/src/ui-compose.ts`, `ui-dom.ts`, `packages/frontend/src/{index,ui}.ts`, `packages/logic/src/{analyzer,kiln-logic-dts}.ts`, тесты (`packages/cli/test`, `packages/frontend/test`, `packages/logic/test`) и документацию (`docs/dev/ui.md`, `logic.md`, `data.md`, `routes.md`, `build.md`).
   - Обновить `pnpm-lock.yaml` под замену зависимостей фикстур с `@plasma-media/kiln-primitives` на `@plasma-media/kiln`, проверить `pnpm install --frozen-lockfile`.

## 8. Судьба `FlexLayout` / `KilnLayout` / каскада и план миграции тестов

### 8.1 Изменения в `packages/runtime-compose/src/main`

| Файл | Судьба |
| --- | --- |
| `FlexLayout.kt`, `KilnLayout.kt`, `KilnUiStyle.kt`, `LayoutStyle.kt` | **Удалить из `src/main`.** В сгенерированном коде и production-рантайме их нет |
| `KilnUi.kt` | **Переписать под v2:** убрать `kilnUiNode`, `kilnUiMount`, `KilnUiRule`, `resolveUiStyles`. Оставить `KilnUiFocus`, `LocalKilnUiFocus`, `LocalKilnImage`, `LocalKilnReducedMotion`, `KilnElementRef`, `KilnScreenHost`, `KilnScope`, `KilnFocusGroupHost`, `Modifier.kilnButton(...)`, `KilnTextStyle`/`LocalKilnTextStyle` |
| `KilnText.kt` | Убрать `KilnText.prepare` и кастомный `Layout`; оставить `rememberKilnFontFamily()` + `LocalKilnFontFamily` (Inter 4.1, 1 инстанс на дерево) и утилиты форматирования текста (`kilnCollapseWhitespace`) |
| `KilnVirtualList.kt` | Перевести `KilnVirtualList` на возврат `Unit` и прямой вызов `LazyRow`/`LazyColumn` без `LayoutNode` и `kilnUiMount`; сохранить `KilnVirtualListRegistry`, `KilnVirtualAnchorTracker`, `LocalPinnableContainer`, `onReachEnd`, `onAnchorChange`, `onVisibleKeys`, `K201` |
| `KilnBoundaries.kt` | Перевести `KilnLoading`, `KilnErrored`, `KilnShowPresence` на возврат `Unit` |
| `KilnUiReactive.kt` | Сохранить весь синхронный планировщик `flush`; перевести `KilnFor` на возврат `Unit` |
| `KilnPaint.kt`, `KilnBackground.kt`, `KilnEffects.kt` | Оставить только чистые штатные draw/graphics модификаторы (`Modifier.kilnBoxShadow` + `KilnShadowCache`, `Modifier.kilnBorder`, `Modifier.kilnBackgroundLayers`, `Modifier.kilnMaskImage`, `Modifier.kilnFilter`, `Modifier.kilnClipPolygon`), отвязать от `LayoutStyle`/`LayoutEdges` |
| `KilnFocus*.kt`, `KilnImage.kt`, `KilnQueries.kt`, `KilnRouter.kt`, `KilnUiHooks.kt`, `KilnMotion.kt` | Сохранить; в `KilnImageContent` принимать `ContentScale` и `Modifier` напрямую |

### 8.2 План миграции тестов

| Набор тестов | Что меняется |
| --- | --- |
| `packages/cli/test/golden/ui/Screen_*.kt`, `ui.test.ts` | Обновить эталоны Kotlin под v2; добавить проверку, что в сгенерированном Kotlin нет `LayoutNode`, `KilnLayout`, `KilnUiRule`, `kilnUiNode`, `FlexLayout`, `Layout(`; обновить тесты на единый импорт `@plasma-media/kiln` + негативный тест на `KFR0006` |
| `packages/css-compiler/test/`, `spec/css/fixtures/` | Обновить каталог/диалект по §4, добавить негативные фикстуры `bad-*.css` на удалённые свойства/комбинации с проверкой кодов и позиций |
| `packages/test-harness/fixtures.json` & `chromium.golden.json` | Оставить все поддерживаемые кейсы (перегенерировать `chromium.golden.json`, если состав кейсов сократится по §4, см. Q3); `golden --check`, `focus`, `contracts`, `ui`, `scenario` зелёные |
| `LayoutParityTest.kt` | Переписать рендерер кейсов `fixtures.json` на **ту же штатную модель Compose** (`Box`/`Row`/`Column`/`FlowRow`/`FlowColumn`/`BasicText` + модификаторы), без `KilnLayout`/`FlexLayout`; проверить допуск ≤ 4 dp на всех поддерживаемых кейсах |
| `Kiln08bParityTest.kt` | Перевести вызовы `kilnUiLoading`/`Errored`/`VirtualList`/`For`/`ShowPresence` на `Unit`-API; геометрический тест прогнать через реальный путь компилятора (или штатный рендерер) с порогом ≤ 4 dp |
| `RoborazziVisualGoldenTest.kt` | Запустить на сгенерированных v2 `Screen_Catalog`, `Screen_Details`, `Screen_Home` с прежними порогами (≤ 3% pixel diff vs Chromium, ≤ 4 dp bounds, 2% Roborazzi) |
| `UiTraceTest.kt`, `ContractsTest.kt`, `KilnQueriesTest.kt`, `ProcessDeathRestoreTest.kt` | Без ослаблений; работают на сгенерированном v2 |
| `DeclarativeFocusGroupTest.kt`, `FocusScenarioTest.kt`, `FocusPaintTest.kt`, `KilnFocusModifierTest.kt`, `MaskImageTest.kt`, `ShadowAndTextCacheTest.kt`, `KilnImageTest.kt`, `MotionParityTest.kt` | Убрать `LayoutNode`/`KilnLayout`, перевести на штатные `Box`/`Row`/`Column`/`BasicText` и модификаторы v2 (`MotionParityTest` проверяет `KilnMotion` / `CubicBezierEasing` без `FlexLayout`) |
| **Новые регрессионные тесты (шаг 4)** | 1) Счётчик рекомпозиций на реальной сгенерированной `Screen_Home` при перемещении фокуса `r0i0 → r0i1` и `r0i1 → r1i0`: ≤ 2 карточки + hero, 0 рекомпозиций соседей и `Rail`. 2) Grep/golden-тест отсутствия `LayoutNode`/`KilnLayout`/`FlexLayout`/`Layout(` в сгенерированных экранах. 3) Compose compiler reports для `kiln-home` и тестовых экранов: все сгенерированные `@Composable` — `restartable skippable`, параметры `stable` |

## 9. Пример сгенерированного Kotlin: ДО и ПОСЛЕ

Исходник — [bench/ui-proto/kiln-home/web/src/screens/Home.tsx](../../bench/ui-proto/kiln-home/web/src/screens/Home.tsx) и [Home.module.css](../../bench/ui-proto/kiln-home/web/src/screens/Home.module.css).

### 9.1 `PosterCard` — ДО (фактический вывод текущего компилятора)

```kotlin
// На каждую рекомпозицию: строит List<LayoutNode>, ищет классы в 28 правилах __kilnStyles,
// парсит строки CSS в LayoutStyle/KilnPaint/KilnText, нет restart/skip-группы.
@Composable
internal fun Ui_PosterCard(
    __kiln_prop_baseUrl: () -> String,
    __kiln_prop_item: () -> FixtureItem,
    __kiln_prop_rowIndex: () -> Double,
    __kiln_prop_onFocusCard: () -> (String) -> Unit,
    __kiln_prop_onRow0PosterLoaded: () -> (String) -> Unit,
): List<LayoutNode> {
    val __kiln_destr_1 = kilnUi_createSignal(false)
    val loaded = __kiln_destr_1.first
    val setLoaded = __kiln_destr_1.second
    val posterUrl = kilnUi_createMemo({ resolveFixtureUrl(__kiln_prop_baseUrl(), __kiln_prop_item().poster) })
    val __kiln_value_5 = buildList<LayoutNode> {
        if (kilnUiTruthy(!loaded())) {
            addAll(listOf(kilnUiNode("Box", __kilnStyles, listOfNotNull("kiln_c_679719..."), keyframes = __kilnKeyframes, children = emptyList())))
        }
        addAll(listOf(kilnUiNode("Image", __kilnStyles, listOfNotNull("kiln_c_aedab9..."), src = posterUrl(), alt = __kiln_prop_item().title, onLoad = { ... }, keyframes = __kilnKeyframes, children = emptyList())))
        addAll(listOf(kilnUiNode("Box", __kilnStyles, listOfNotNull("kiln_c_98972d..."), keyframes = __kilnKeyframes, children = emptyList())))
        addAll(listOf(kilnUiNode("Text", __kilnStyles, listOfNotNull("kiln_c_bf79cb..."), keyframes = __kilnKeyframes, children = kilnUiTextNodes(__kiln_prop_item().title))))
    }
    return listOf(kilnUiNode("Button", __kilnStyles, listOfNotNull("kiln_c_f130f4..."), id = __kiln_prop_item().id, onFocus = { ... }, onClick = {}, keyframes = __kilnKeyframes, children = __kiln_value_5))
}
```

### 9.2 `PosterCard` — ПОСЛЕ (целевой вывод v2)

```kotlin
private val __kilnShape_card = RoundedCornerShape(8.dp)
private val __kilnShadow_card_focus = listOf(KilnShadow(0f, 16f, 48f, 0f, Color(0x99000000)))
private val __kilnBrush_captionScrim = Brush.verticalGradient(0f to Color.Transparent, 1f to Color(0xE60A0A0F))
private val __kilnMod_posterImage = Modifier.size(150.dp, 225.dp)
private val __kilnMod_captionScrim = Modifier.fillMaxWidth().height(124.dp).background(__kilnBrush_captionScrim)
private val __kilnMod_captionText = Modifier.fillMaxWidth().absolutePadding(left = 8.dp, right = 8.dp, bottom = 8.dp)
private val __kilnText_captionText = TextStyle(
    fontSize = 12.sp,
    fontWeight = FontWeight(700),
    color = Color(0xE6FFFFFF),
    textAlign = TextAlign.Center,
    platformStyle = PlatformTextStyle(includeFontPadding = false),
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
    val (__kiln_loaded_get, setLoaded) = kilnUi_createSignal(false)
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
    val shadowCache = rememberKilnShadowCache()

    Box(
        modifier = Modifier
            .zIndex(if (focusVisible) 2f else 0f)
            .size(150.dp, 225.dp)
            .kilnButton(
                id = item.id,
                onFocus = {
                    isFocused = true
                    onFocusCard(item.id)
                },
                onBlur = { isFocused = false },
                onClick = {},
            )
            .graphicsLayer {
                scaleX = scaleState.value
                scaleY = scaleState.value
            }
            .then(
                if (focusVisible) {
                    Modifier.kilnBoxShadow(__kilnShadow_card_focus, __kilnShape_card, shadowCache)
                } else Modifier
            )
            .clip(__kilnShape_card)
            .background(Color(0xFF1A1A23), __kilnShape_card)
            .then(
                if (focusVisible) Modifier.border(3.dp, Color(0xFFFFFFFF), __kilnShape_card) else Modifier
            ),
    ) {
        KilnScope {
            if (!__kiln_loaded_get()) {
                val shimmerColor = rememberKilnInfiniteColorKeyframes(
                    durationMs = 1200,
                    reduced = reduced,
                    fallback = Color(0xFF1A1A23),
                    0f to Color(0xFF1A1A23),
                    0.5f to Color(0xFF24242F),
                    1f to Color(0xFF1A1A23),
                )
                Box(Modifier.matchParentSize().drawBehind { drawRect(shimmerColor.value) })
            }
        }
        KilnImageContent(
            src = posterUrl(),
            alt = item.title,
            contentScale = ContentScale.Crop,
            modifier = __kilnMod_posterImage.align(Alignment.TopStart),
            onLoad = {
                setLoaded(true)
                if (rowIndex == 0.0) onRow0PosterLoaded(item.id)
            },
        )
        Box(__kilnMod_captionScrim.align(Alignment.BottomStart))
        BasicText(
            text = item.title,
            modifier = __kilnMod_captionText.align(Alignment.BottomStart),
            style = __kilnText_captionText.copy(fontFamily = LocalKilnFontFamily.current),
            maxLines = 3,
            overflow = TextOverflow.Clip,
        )
    }
}
```

### 9.3 Ряд Главной (`home-rows` → `rowBlock` → `rowItems` → `PosterCard`) — ДО и ПОСЛЕ

**ДО:** `kilnUiVirtualList(...)` возвращал `List<LayoutNode>` с `LayoutNode` для внешнего списка → внутри `itemsIndexed` вызывал `kilnUiMount(content(...))` (отдельный `KilnLayout` + `SubcomposeLayout` на **каждую строку**) → внутри строил `LayoutNode("Box", rowBlock)` → внутри `kilnUiVirtualList(rowItems)` → внутри `itemsIndexed` ещё раз `kilnUiMount(Ui_PosterCard(...))` (ещё один `KilnLayout` + `SubcomposeLayout` + `FlexLayout` на **каждую карточку**!).

**ПОСЛЕ:**

```kotlin
private val __kilnMod_rowsList = Modifier.size(960.dp, 270.dp).absoluteOffset(0.dp, 270.dp)
private val __kilnPad_rowsList = PaddingValues(bottom = 32.dp)
private val __kilnMod_rowBlock = Modifier.width(960.dp)
private val __kilnMod_rowTitle = Modifier.absolutePadding(left = 112.dp, bottom = 2.dp)
private val __kilnText_rowTitle = TextStyle(
    fontSize = 16.sp,
    fontWeight = FontWeight(400),
    color = Color(0xFFB9B7C6),
    platformStyle = PlatformTextStyle(includeFontPadding = false),
)
private val __kilnMod_rowItems = Modifier
    .size(960.dp, 248.dp)
    .kilnMaskImage(KilnGradient.Linear(90.0, listOf(
        KilnGradientStop(Color.Transparent, KilnLength.Px(72.0)),
        KilnGradientStop(Color(0xFF000000), KilnLength.Px(100.0)),
    )))
private val __kilnPad_rowItems = PaddingValues(start = 112.dp, top = 10.dp, end = 32.dp, bottom = 12.dp)

// Внутри Box(home-root):
KilnScope {
    KilnVirtualList(
        items = rows(),
        keyed = { row: FixtureRow -> row.id },
        direction = "vertical",
        estimatedItemSize = 284.0,
        overscan = 1.0,
        prefetch = 2.0,
        id = "home-rows",
        modifier = __kilnMod_rowsList.align(Alignment.TopStart),
        contentPadding = __kilnPad_rowsList,
        itemSpacing = 32.dp,
    ) { row, rowIdx ->
        Column(modifier = __kilnMod_rowBlock.testTag("row-block-" + row().id)) {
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

Разница: 0 `LayoutNode`, 0 `SubcomposeLayout` на карточку, 0 `FlexLayout`, 0 строкового каскада, прямая иерархия `LazyColumn → Column → LazyRow → Ui_PosterCard(Box)` — структурно совпадает с ручным [HomeScreen.kt](../../bench/ui-proto/reference-compose/src/main/kotlin/app/plasmatv/proto/compose/screens/HomeScreen.kt).

## 10. Риски

1. **Порядок `border` и `padding` в Compose vs CSS `border-box`.** В Compose `Modifier.border` не уменьшает область дочернего контента, поэтому компилятор обязан прибавлять ширину рамки к внутреннему `padding` (`innerPadding = padding + borderWidth`). При динамическом появлении рамки на `:focus-visible` (`.card:focus-visible { border: 3px solid ... }`) без `padding` дети `absolute` в `card` не должны сдвигаться — проверяем скриншотом и таблицей прямоугольников `kiln-home` vs `reference-compose`.
2. **Обрезка тени и масштабирования на `Card` в `LazyRow`.** У `.card` в `Home.module.css` одновременно `overflow: hidden` (для скругления постера) и `box-shadow` + `transform: scale(1.1)` на `:focus-visible`. Важно ставить `graphicsLayer { scaleX/scaleY }` и `kilnBoxShadow` **до** `clip(RoundedCornerShape(8.dp))`, иначе тень обрежется, а `padding-top: 10px; padding-bottom: 12px` на `LazyRow` (`contentPadding`) даёт место для `scale(1.1)` без клипа.
3. **Нестабильные коллекции в пользовательских компонентах (`MutableList`).** `packages/logic` генерирует массивы как `MutableList<T>`. Для `Home.tsx` (`Ui_PosterCard` получает `FixtureItem` с полями `String`/`Double`) все параметры стабильны; если другой экран передаёт `MutableList` в дочерний компонент, отчёт Compose отметит параметр как `unstable`. Проверим отчёты компилятора для всех сгенерированных экранов на шаге 4.
4. **Старый `box-shadow` с программным размытием (`KilnShadowCache`) на R8/эмуляторе.** В `Home.module.css` у фокусированной карточки тень `0 16px 48px rgba(0, 0, 0, 0.6)`. `KilnShadowCache` кэширует один bitmap на карточку (до 2048px); при быстром пролистывании нужно проследить по замерам шага 5, не добавляет ли первичная растеризация `BlurMaskFilter` задержку к KEY→FOCUS p95 (при необходимости можно вынести кэш на уровень `CompositionLocal` по ключу `(shadow, size, radius, density)`, чтобы 40 одинаковых карточек 150×225 делили **один** bitmap тени!).
5. **Обновление `fixtures.json` / `chromium.golden.json` при удалении фич из каталога.** Часть из 94 кейсов в `fixtures.json` тестирует фичи, предлагаемые к удалению в §4 (пропорциональный `flex-shrink`, `grow-weighted`, `row-wrap-stretch`, `absolute-skips-static-ancestor` и др.). Пороги не ослабляем — удаляемые фичи переносятся в негативные тесты компилятора CSS, а оставшиеся проходят ≤ 4 dp.

## Открытые вопросы

**Q1. `calc(A% ± Bpx)` на `width`/`height` и `%` на `min-*/max-*`/`inset`:**
Оставлять ли их через штатный `BoxWithConstraints` (генерируется только на редких контейнерах с такими детьми — 0 шт. на TV `Home`, 1 шт. на 2-колоночной мобильной сетке `phone-360`/`phone-411`, Δ = 0 dp) или убрать из каталога CSS вместе с остальными пунктами §4? Рекомендация: **оставить через `BoxWithConstraints`**, так как без Grid это основной способ адаптивных 2/3-колоночных сеток на телефоне и планшете.

**Q2. Общий объём удалений из каталога CSS (§4, пп. 1–11):**
Подтверждаете ли предложенный список удалений/сужений в `spec/css/catalog.json` и `spec/css/dialect.json` (пропорциональный `flex-shrink`, `flex-basis`, `flex-grow` с базой/`max-*`/`<1`, `align-content` кроме `start|center|end`, `space-*` + `gap`, `%` в `padding`, отрицательный `margin`, `box-sizing: content-box`, `absolute` со `static`-родителем, отрицательный `z-index`, `baseline` вне `Row` с `<Text>`, `absolute` с 4 inset + `aspect-ratio`)? И нужно ли убрать `word-break: break-all` или оставить в рамках допуска переноса на 1 слово?

**Q3. Состав `packages/test-harness/fixtures.json` и `chromium.golden.json`:**
Кейсы `fixtures.json`, проверяющие удаляемые из каталога фичи (около 20 из 94, например `shrink-scaled-by-base`, `grow-weighted`, `row-wrap-stretch`, `absolute-skips-static-ancestor`), убрать из `fixtures.json` и перегенерировать `chromium.golden.json` (перенеся проверку их отклонения в `spec/css/fixtures/bad-*.css`) или оставить `fixtures.json` без изменений, фильтруя удалённые фичи в тесте? Рекомендация: **перенести в `spec/css/fixtures/bad-*.css` и обновить `fixtures.json` + `chromium.golden.json`**, чтобы `fixtures.json` соответствовал актуальному каталогу CSS.

**Q4. Общий кэш теней `LocalKilnShadowCache`:**
Вынести ли `KilnShadowCache` в `CompositionLocal` на уровень экрана (по ключу `(shadow, size, radius, density)` с LRU-лимитом), чтобы все карточки постера 150×225 делили 1 bitmap тени фокуса вместо создания нового на каждую сфокусированную карточку? Рекомендация: **да**, это устранит создание bitmap на каждый `KEY_RIGHT`.
